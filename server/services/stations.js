'use strict';
/* Station histories (user, 2026-11-30: "grab these and continue to grab these histories"): what other stations
   played, kept on the NAS in data/stations.db (a file of its own, like kexp.db, so cadence.db and its nightly backups
   stay small). Each source has a "recent" job that keeps up with what's playing and, where the station's API goes back
   in time, a backfill that walks backwards a day at a time in quiet moments and keeps its place.
   Sources:
     ABC Australia   music.abcradio.net.au plays/search.json: Double J, triple j (back to about May 2014), Unearthed,
                     Jazz, Country, Classic. Backfill: yes.
     SomaFM          api.somafm.com/songs/<channel>.json: each channel's last ~20 songs, indie and rock channels only. From now on.
     Radio Paradise  api.radioparadise.com now_playing (album and year). From now on.
     BBC 6 Music     rms.api.bbc.co.uk segments/latest. From now on.
   Everything is kept as fetched (artist, song, album, year, label, show, the source's own id) and matched to other
   data later; nothing is dropped for not matching. Plays are unique per station and source id (or time + song). */
const fs = require('fs');
const path = require('path');
const { DATA_DIR } = require('../config');
const sched = require('../lib/scheduler');

const FILE = path.join(DATA_DIR, 'stations.db');
const ABC = () => (process.env.ABC_API || 'https://music.abcradio.net.au/api/v1').replace(/\/$/, '');
const SOMA = () => (process.env.SOMAFM_SONGS || 'https://api.somafm.com/songs').replace(/\/$/, '');
const RP = () => (process.env.RP_API || 'https://api.radioparadise.com/api').replace(/\/$/, '');
const BBC = () => (process.env.BBC_API || 'https://rms.api.bbc.co.uk/v2').replace(/\/$/, '');
const TEST = () => !!(process.env.ABC_API || process.env.SOMAFM_SONGS || process.env.RP_API || process.env.BBC_API);

// the stations, with where their history starts (ABC) — ids are "<source>:<station>"
const ABC_STATIONS = [
  { id: 'abc:doublej', name: 'Double J', place: 'Australia', since: '2014-05-01' },
  { id: 'abc:triplej', name: 'triple j', place: 'Australia', since: '2014-05-01' },
  { id: 'abc:unearthed', name: 'triple j Unearthed', place: 'Australia', since: '2014-05-01' },
  { id: 'abc:jazz', name: 'ABC Jazz', place: 'Australia', since: '2014-05-01' },
  { id: 'abc:country', name: 'ABC Country', place: 'Australia', since: '2014-05-01' },
  { id: 'abc:classic', name: 'ABC Classic', place: 'Australia', since: '2014-05-01' },
];
const OTHER = [
  { id: 'rp:main', name: 'Radio Paradise', place: 'California' },
  { id: 'bbc:6music', name: 'BBC Radio 6 Music', place: 'London' },
];

let db = null;
function open() {
  if (db) return db;
  const { DatabaseSync } = require('node:sqlite');
  fs.mkdirSync(DATA_DIR, { recursive: true });
  db = new DatabaseSync(FILE);
  require('../lib/sqlite-tune').tune(db, { cacheMB: 16, mmapMB: 128 });
  try { db.exec('PRAGMA journal_mode=WAL'); } catch {}
  db.exec(`CREATE TABLE IF NOT EXISTS st_plays (id INTEGER PRIMARY KEY, station TEXT NOT NULL, at INTEGER NOT NULL, artist TEXT, song TEXT,
      album TEXT, year INTEGER, label TEXT, show TEXT, src_id TEXT, extra TEXT);
    CREATE UNIQUE INDEX IF NOT EXISTS st_plays_src ON st_plays(station, src_id) WHERE src_id IS NOT NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS st_plays_same ON st_plays(station, at, artist, song) WHERE src_id IS NULL;
    CREATE INDEX IF NOT EXISTS st_plays_at ON st_plays(station, at);
    CREATE INDEX IF NOT EXISTS st_plays_artist ON st_plays(artist COLLATE NOCASE);
    CREATE TABLE IF NOT EXISTS st_meta (k TEXT PRIMARY KEY, v TEXT);`);
  return db;
}
const meta = (k, v) => { const d = open(); if (v === undefined) return (d.prepare('SELECT v FROM st_meta WHERE k = ?').get(k) || {}).v ?? null; d.prepare('INSERT INTO st_meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v').run(k, String(v)); };
const clip = (s, n) => (s == null || s === '' ? null : String(s).trim().slice(0, n));
function save(station, rows) {
  const d = open(), ins = d.prepare('INSERT OR IGNORE INTO st_plays (station, at, artist, song, album, year, label, show, src_id, extra) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  let n = 0;
  d.exec('BEGIN');
  try {
    for (const r of rows) { if (!r || !r.at || !(r.artist || r.song)) continue;
      if (ins.run(station, Math.round(r.at), clip(r.artist, 300), clip(r.song, 300), clip(r.album, 300), +r.year || null, clip(r.label, 200), clip(r.show, 200), clip(r.src, 80), r.extra ? JSON.stringify(r.extra).slice(0, 2000) : null).changes) n++; }
    d.exec('COMMIT');
  } catch (e) { d.exec('ROLLBACK'); throw e; }
  return n;
}
async function getJson(url) {
  if (TEST()) { const r = await fetch(url, { signal: AbortSignal.timeout(15000) }); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }
  const { safeFetch } = require('../lib/net');
  const r = await safeFetch(url, { headers: { Accept: 'application/json', 'User-Agent': 'CrateDigger/1 (self-hosted music app; personal use)' }, timeout: 15000 }, 4 * 1024 * 1024);
  return JSON.parse(r.buf.toString('utf8'));
}

// ---- ABC ----
const abcRow = it => {
  const rec = it.recording || {}, rel = it.release || (rec.releases || [])[0] || {};
  const artists = (rec.artists || []).filter(a => a && a.name), main = artists.filter(a => a.type === 'primary').map(a => a.name);
  const feat = artists.filter(a => a.type === 'featured').map(a => a.name);
  return { at: Date.parse(it.played_time) / 1000, artist: (main.length ? main : artists.map(a => a.name)).join(', ') || (it.summary && it.summary.artist) || null,
    song: rec.title || (it.summary && it.summary.title) || null, album: rel.title || null, year: +rel.release_year || null, label: (rel.record_label && (rel.record_label.name || rel.record_label)) || null,
    src: it.arid || null, extra: { rec: rec.arid || null, rel: rel.arid || null, ...(feat.length ? { feat } : {}), ...(rec.duration ? { secs: rec.duration } : {}) } };
};
async function abcWindow(st, from, to) {
  const code = st.id.slice(4); let offset = 0, total = Infinity, saved = 0, seen = 0;
  while (offset < total && offset < 5000) {
    const j = await getJson(`${ABC()}/plays/search.json?station=${encodeURIComponent(code)}&from=${encodeURIComponent(new Date(from * 1000).toISOString())}&to=${encodeURIComponent(new Date(to * 1000).toISOString())}&limit=100&offset=${offset}&order=asc`);
    total = +j.total || 0; const items = j.items || []; if (!items.length) break;
    saved += save(st.id, items.map(abcRow)); seen += items.length; offset += items.length;
    if (items.length < 100) break;
  }
  return { saved, seen };
}
// the last few hours, for each ABC station
async function abcRecent() {
  const now = Math.floor(Date.now() / 1000); let n = 0;
  for (const st of ABC_STATIONS) { try { n += (await abcWindow(st, now - 4 * 3600, now)).saved; meta(st.id + ':ok', Date.now()); } catch (e) { meta(st.id + ':error', e.message.slice(0, 200)); } }
  return { note: `ABC: ${n} new plays` };
}
// one day further back for the station that's furthest from done
async function abcBackStep() {
  const todo = ABC_STATIONS.filter(st => meta(st.id + ':back_done') !== '1');
  if (!todo.length) return { done: true, note: 'ABC: all history in' };
  const st = todo.map(s => ({ s, c: +(meta(s.id + ':back') || 0) || Math.floor(Date.now() / 1000) })).sort((a, b) => b.c - a.c)[0];
  const to = st.c, from = to - 86400, since = Date.parse(st.s.since) / 1000;
  const r = await abcWindow(st.s, from, to);
  meta(st.s.id + ':back', from);
  const empties = r.seen ? 0 : +(meta(st.s.id + ':empty') || 0) + 1; meta(st.s.id + ':empty', empties);
  if (from <= since || empties >= 45) meta(st.s.id + ':back_done', 1);   // the start of its history, or 45 empty days in a row
  return { again: +process.env.STATIONS_BACK_MS || 4000, note: `${st.s.name}: ${new Date(from * 1000).toISOString().slice(0, 10)} (${r.saved} new)` };
}

// ---- SomaFM: every channel's last ~20 songs ----
async function somaRecent() {
  // indie and rock only (user, 2026-11-30: all 51 channels would be about 1 GB a year): channels SomaFM files under rock,
  // indie or alternative, holiday ones left out. SOMAFM_KEEP=id,id,… in .env picks them by hand instead.
  let chans = []; try { chans = (await require('./radio').soma()).filter(c => /\b(rock|indie|alternative)\b/i.test(c.place || '') && !/holiday|christmas|xmas/i.test(c.place + ' ' + c.name)).map(c => c.id.slice(5)); } catch {}
  if (process.env.SOMAFM_KEEP) chans = process.env.SOMAFM_KEEP.split(',').map(x => x.trim()).filter(Boolean);
  if (process.env.SOMAFM_CHANNELS) chans = process.env.SOMAFM_CHANNELS.split(',');
  let n = 0;
  for (const c of chans.slice(0, 80)) {
    try { const j = await getJson(`${SOMA()}/${encodeURIComponent(c)}.json`);
      n += save('soma:' + c, (j.songs || []).map(s => ({ at: +s.date, artist: s.artist, song: s.title, album: s.album || null }))); }
    catch (e) { meta('soma:' + c + ':error', e.message.slice(0, 200)); }
  }
  return { note: `SomaFM: ${n} new plays on ${chans.length} channels` };
}
// ---- Radio Paradise: what's on, with album and year ----
async function rpRecent() {
  const j = await getJson(`${RP()}/now_playing?chan=0`);
  if (!j || !j.title) return { note: 'Radio Paradise: nothing playing' };
  const last = meta('rp:main:last'), key = (j.artist || '') + '|' + j.title;
  if (last === key) return { note: 'Radio Paradise: same song' };
  meta('rp:main:last', key);
  const n = save('rp:main', [{ at: Date.now() / 1000, artist: j.artist, song: j.title, album: j.album, year: +j.year || null, extra: j.cover ? { cover: j.cover } : null }]);
  return { note: `Radio Paradise: ${n} new` };
}
// ---- BBC 6 Music: the latest segments (a song's id from the BBC, kept once) ----
async function bbcRecent() {
  const j = await getJson(`${BBC()}/services/bbc_6music/segments/latest?experience=domestic&offset=0&limit=10`);
  const now = Date.now() / 1000;
  const rows = (j.data || []).filter(s => s && s.segment_type === 'music' && s.titles).map(s => ({
    at: now, artist: s.titles.primary, song: s.titles.secondary, album: s.titles.tertiary || null,
    src: s.id || s.segment_id || (s.titles.primary + '|' + s.titles.secondary + '|' + Math.floor(now / 3600)) }));
  // the newest first in BBC's list: give older ones earlier times so the order survives
  rows.forEach((r, i) => { r.at = now - i * 180; });
  return { note: `6 Music: ${save('bbc:6music', rows.reverse())} new` };
}

// ---- reading it back ----
function stations() {
  const d = open();
  const rows = d.prepare('SELECT station, COUNT(*) AS n, MIN(at) AS first, MAX(at) AS last FROM st_plays GROUP BY station').all();
  const by = new Map(rows.map(r => [r.station, r]));
  const somaNames = new Map(); try { for (const c of require('./radio').somaCached() || []) somaNames.set('soma:' + c.id.slice(5), c.name); } catch {}
  const list = [...ABC_STATIONS, ...OTHER, ...rows.filter(r => r.station.startsWith('soma:')).map(r => ({ id: r.station, name: somaNames.get(r.station) || 'SomaFM ' + r.station.slice(5), place: 'SomaFM' }))]
    .map(s => { const r = by.get(s.id) || {}; return { id: s.id, name: s.name, place: s.place, plays: r.n || 0, first: r.first ? new Date(r.first * 1000).toISOString() : null, last: r.last ? new Date(r.last * 1000).toISOString() : null,
      backfill: s.since ? (meta(s.id + ':back_done') === '1' ? 'done' : meta(s.id + ':back') ? new Date(+meta(s.id + ':back') * 1000).toISOString().slice(0, 10) : 'waiting') : null, error: meta(s.id + ':error') || null }; });
  return { file: 'stations.db', bytes: (() => { let b = 0; for (const f of [FILE, FILE + '-wal']) try { b += fs.statSync(f).size; } catch {} return b; })(), list };
}
function plays(station, { limit = 50, before = null } = {}) {
  const d = open(), n = Math.max(1, Math.min(500, +limit || 50));
  const rows = before ? d.prepare('SELECT at, artist, song, album, year, label FROM st_plays WHERE station = ? AND at < ? ORDER BY at DESC LIMIT ?').all(String(station), +before, n)
    : d.prepare('SELECT at, artist, song, album, year, label FROM st_plays WHERE station = ? ORDER BY at DESC LIMIT ?').all(String(station), n);
  return rows.map(r => ({ ...r, at: new Date(r.at * 1000).toISOString() }));
}
function top(station, { days = 30, limit = 30 } = {}) {
  const since = Math.floor(Date.now() / 1000) - Math.max(1, Math.min(36500, +days || 30)) * 86400;
  return open().prepare(`SELECT MIN(artist) AS artist, COUNT(*) AS plays FROM st_plays WHERE station = ? AND at >= ? AND artist IS NOT NULL GROUP BY artist COLLATE NOCASE ORDER BY plays DESC LIMIT ?`).all(String(station), since, Math.max(1, Math.min(200, +limit || 30)));
}
// every station's plays of an artist (for artist pages and Radar later)
function artistPlays(name) {
  return open().prepare('SELECT station, COUNT(*) AS plays, MIN(at) AS first, MAX(at) AS last FROM st_plays WHERE artist = ? COLLATE NOCASE GROUP BY station ORDER BY plays DESC').all(String(name || ''))
    .map(r => ({ ...r, first: new Date(r.first * 1000).toISOString(), last: new Date(r.last * 1000).toISOString() }));
}

if (process.env.STATIONS === '1' || (!process.env.CI && process.env.STATIONS !== '0')) {
  sched.add('stations-abc', abcRecent, { label: 'Station histories: ABC (Double J, triple j…), recent plays', every: 30 * 60e3, first: 60e3, retry: 15 * 60e3 });
  sched.add('stations-abc-back', abcBackStep, { label: 'Station histories: ABC, filling in back to 2014', quiet: true, every: 6 * 3600e3, first: 3 * 60e3, retry: 30 * 60e3 });
  sched.add('stations-soma', somaRecent, { label: 'Station histories: SomaFM channels', every: 20 * 60e3, first: 90e3, retry: 20 * 60e3 });
  sched.add('stations-rp', rpRecent, { label: 'Station histories: Radio Paradise', every: 3 * 60e3, first: 2 * 60e3, retry: 5 * 60e3 });
  sched.add('stations-bbc', bbcRecent, { label: 'Station histories: BBC 6 Music', every: 5 * 60e3, first: 2 * 60e3, retry: 10 * 60e3 });
}

module.exports = { FILE, open, save, stations, plays, top, artistPlays, abcRow, abcRecent, abcBackStep, somaRecent, rpRecent, bbcRecent, ABC_STATIONS };
