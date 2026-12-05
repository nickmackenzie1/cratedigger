'use strict';
/* Is this a real artist? (user, 2026-12-05: "I'm afraid of obscure stuff getting missed"). Before a radio play is marked
   "not music" (by the rules or by the AI), its artist is looked for: KEXP's history, the station histories (other
   stations), then MusicBrainz and Deezer. Found anywhere: the play stays a play. Only a name found nowhere is dropped,
   and even then it shows on AI corrections to undo. Answers kept in data/matches.db (found: for good; not found: a
   month, then looked for again). */
const fs = require('fs');
const path = require('path');
const SK = require('./songkey');

const DATA = () => process.env.DATA_DIR || '/data';
const MB = () => (process.env.RADAR_MB_API || 'https://musicbrainz.org').replace(/\/$/, '');
const DEEZER = () => (process.env.DEEZER_API || 'https://api.deezer.com').replace(/\/$/, '');
const UA = 'Stereo/1 (self-hosted music app; https://github.com/nickmackenzie1/cratedigger)';
let db = null, lastMb = 0;
function open() {
  if (db) return db;
  const { DatabaseSync } = require('node:sqlite');
  fs.mkdirSync(DATA(), { recursive: true });
  db = new DatabaseSync(path.join(DATA(), 'matches.db'));
  try { db.exec('PRAGMA journal_mode=WAL'); db.exec('PRAGMA busy_timeout = 30000'); } catch {}
  db.exec('CREATE TABLE IF NOT EXISTS known_artist (ak TEXT PRIMARY KEY, known INTEGER NOT NULL, where_ TEXT, at INTEGER NOT NULL) WITHOUT ROWID');
  return db;
}
const norm = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/^the\s+/, '').replace(/[^a-z0-9]+/g, ' ').trim();
// a public address goes through safeFetch; a test's fake (env override) is fetched directly
async function getJson(u, overridden) {
  if (overridden) { const r = await fetch(u, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(10000) }); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }
  const r = await require('./net').safeFetch(u, { headers: { 'User-Agent': UA, Accept: 'application/json' }, timeout: 10000 });
  return JSON.parse(r.buf.toString('utf8'));
}
function local(name) {
  const { DatabaseSync } = require('node:sqlite'), ak = SK.artistKey(name);
  const tryDb = (file, sql, ...a) => { if (!fs.existsSync(file)) return false; try { const x = new DatabaseSync(file, { readOnly: true }); try { return !!x.prepare(sql).get(...a); } finally { x.close(); } } catch { return false; } };
  if (tryDb(path.join(DATA(), 'kexp.db'), 'SELECT 1 FROM kexp_artists WHERE key = ?', String(name).trim().toLowerCase())) return 'KEXP';
  if (ak && tryDb(path.join(DATA(), 'stations.db'), 'SELECT 1 FROM st_songs WHERE k >= ? AND k < ? LIMIT 1', ak + '|', ak + '|\uffff')) return 'the station histories';
  return null;
}
async function online(name) {
  const want = norm(name); if (!want) return null;
  if (process.env.CI && !process.env.RADAR_MB_API && !process.env.DEEZER_API) return null;   // no outside lookups in tests
  try {
    const wait = 1100 - (Date.now() - lastMb); if (wait > 0) await new Promise(r => setTimeout(r, wait)); lastMb = Date.now();   // MusicBrainz: one a second
    const j = await getJson(`${MB()}/ws/2/artist/?fmt=json&limit=5&query=${encodeURIComponent('artist:"' + String(name).replace(/["\\]/g, '') + '"')}`, !!process.env.RADAR_MB_API);
    if ((j.artists || []).some(a => (a.score ?? 0) >= 90 && norm(a.name) === want)) return 'MusicBrainz';
  } catch {}
  try {
    const j = await getJson(`${DEEZER()}/search/artist?limit=10&q=${encodeURIComponent(name)}`, !!process.env.DEEZER_API);
    if ((j.data || []).some(a => norm(a.name) === want)) return 'Deezer';
  } catch {}
  return null;
}
// → { known: true/false, where } (where: KEXP, the station histories, MusicBrainz, Deezer)
async function knownArtist(name) {
  name = String(name || '').trim(); const ak = norm(name);
  if (!ak) return { known: false, where: null };
  const d = open(), c = d.prepare('SELECT known, where_ FROM known_artist WHERE ak = ?').get(ak);
  if (c && (c.known || Date.now() - c.at < 30 * 864e5)) return { known: !!c.known, where: c.where_ };
  const where = local(name) || await online(name);
  d.prepare('INSERT OR REPLACE INTO known_artist (ak, known, where_, at) VALUES (?, ?, ?, ?)').run(ak, where ? 1 : 0, where, Date.now());
  return { known: !!where, where };
}
module.exports = { knownArtist };
