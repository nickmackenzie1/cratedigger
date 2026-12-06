'use strict';
/* What's known about a song, from the sources themselves (2026-12-05, user picked backlog 9, 10 and 11):
   - Genius (GENIUS_TOKEN in Settings → Connections; a free client token): the song's description, written by Genius
     contributors, and its relationships: what it samples, what sampled it, interpolations, covers, remixes. Shown
     credited to Genius with a link; no lyrics (those stay on LRCLIB).
   - MusicBrainz (no key, one request a second): the recording's credits (producer, engineer, mix, mastering, each
     musician and instrument) and the song's writers (the work), and the work's Wikidata item.
   - Wikipedia, through that Wikidata item only (never by guessing a title): the article's opening and its background,
     writing and recording sections, credited and linked (CC BY-SA).
   Everything is kept in data/songinfo.db (a month; not-found answers a week) so a song page opens straight away the
   second time. Credits and Genius relationships are also kept as rows (si_credits, si_links): a person's page lists
   every song they're credited on that has been looked up, and the long way round (services/long-way.js) walks them.
   The `song-info` job looks up the songs KEXP plays most, a few hundred a night, so those are there before you ask. */
const fs = require('fs');
const path = require('path');
const SK = require('../lib/songkey');
const sched = require('../lib/scheduler');

const DATA = () => process.env.DATA_DIR || path.join(__dirname, '..', '..', 'data');
const UA = 'Stereo/1 (self-hosted music app; https://github.com/nickmackenzie1/cratedigger)';
const MB = () => (process.env.RADAR_MB_API || 'https://musicbrainz.org').replace(/\/$/, '');
const GENIUS = () => (process.env.GENIUS_API || 'https://api.genius.com').replace(/\/$/, '');
const WIKIDATA = () => (process.env.WIKIDATA_API || 'https://www.wikidata.org').replace(/\/$/, '');
const WIKIPEDIA = () => (process.env.WIKIPEDIA_API || 'https://en.wikipedia.org').replace(/\/$/, '');
const MONTH = 30 * 864e5, WEEK = 7 * 864e5;

let db = null;
function open() {
  if (db) return db;
  const { DatabaseSync } = require('node:sqlite');
  fs.mkdirSync(DATA(), { recursive: true });
  db = new DatabaseSync(path.join(DATA(), 'songinfo.db'));
  try { db.exec('PRAGMA journal_mode=WAL'); db.exec('PRAGMA busy_timeout = 30000'); } catch {}
  db.exec(`CREATE TABLE IF NOT EXISTS si_cache (kind TEXT NOT NULL, k TEXT NOT NULL, json TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (kind, k)) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS si_credits (k TEXT NOT NULL, artist TEXT, title TEXT, pid TEXT NOT NULL, person TEXT, role TEXT NOT NULL, src TEXT NOT NULL, PRIMARY KEY (k, pid, role, src)) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS si_credits_pid ON si_credits(pid);
    CREATE TABLE IF NOT EXISTS si_links (k1 TEXT NOT NULL, a1 TEXT, s1 TEXT, k2 TEXT NOT NULL, a2 TEXT, s2 TEXT, kind TEXT NOT NULL, src TEXT NOT NULL, url TEXT, PRIMARY KEY (k1, k2, kind)) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS si_links_k2 ON si_links(k2);
    CREATE TABLE IF NOT EXISTS si_meta (k TEXT PRIMARY KEY, v TEXT);`);
  return db;
}
const meta = (k, v) => { const d = open(); if (v === undefined) return (d.prepare('SELECT v FROM si_meta WHERE k = ?').get(k) || {}).v ?? null; d.prepare('INSERT INTO si_meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v').run(k, String(v)); };
function cached(kind, k) {
  const r = open().prepare('SELECT json, at FROM si_cache WHERE kind = ? AND k = ?').get(kind, k); if (!r) return undefined;
  const v = JSON.parse(r.json), age = Date.now() - r.at;
  return age < ((v && v.none) ? WEEK : MONTH) ? v : undefined;
}
const keep = (kind, k, v) => { open().prepare('INSERT INTO si_cache (kind, k, json, at) VALUES (?, ?, ?, ?) ON CONFLICT(kind, k) DO UPDATE SET json = excluded.json, at = excluded.at').run(kind, k, JSON.stringify(v), Date.now()); return v; };

// a public address goes through safeFetch; a test's fake (env override) is fetched directly
async function get(u, { headers = {}, fake = false, text = false } = {}) {
  const h = { 'User-Agent': UA, Accept: 'application/json', ...headers };
  if (fake) { const r = await fetch(u, { headers: h, signal: AbortSignal.timeout(15000) }); if (!r.ok) throw Object.assign(new Error('HTTP ' + r.status), { status: r.status }); return text ? r.text() : r.json(); }
  const r = await require('../lib/net').safeFetch(u, { headers: h, timeout: 15000 }, 8 * 1024 * 1024);
  const t = r.buf.toString('utf8'); return text ? t : JSON.parse(t);
}
let lastMb = 0, mbQueue = Promise.resolve();
// MusicBrainz asks for one request a second: every call waits its turn
function mb(pathAndQuery) {
  const run = mbQueue.then(async () => {
    const wait = 1100 - (Date.now() - lastMb); if (wait > 0) await new Promise(r => setTimeout(r, wait)); lastMb = Date.now();
    return get(MB() + '/ws/2/' + pathAndQuery + (pathAndQuery.includes('?') ? '&' : '?') + 'fmt=json', { fake: !!process.env.RADAR_MB_API });
  });
  mbQueue = run.catch(() => {});
  return run;
}
const outsideOff = () => process.env.CI && !process.env.RADAR_MB_API && !process.env.GENIUS_API;
const q = s => '"' + String(s).replace(/["\\]/g, '') + '"';

// ---- Genius ----
const REL = {
  samples: 'Samples', sampled_in: 'Sampled in', interpolates: 'Interpolates', interpolated_by: 'Interpolated by',
  cover_of: 'A cover of', covered_by: 'Covered by', remix_of: 'A remix of', remixed_by: 'Remixed by',
  live_version_of: 'A live version of', performed_live_as: 'Performed live as',
};
// the kind of link the long way round shows, from the song that came first to the one that drew on it
const LINK_KIND = { samples: 'sample', interpolates: 'interpolation', cover_of: 'cover', remix_of: 'remix' };
const BACK = { sampled_in: 'samples', interpolated_by: 'interpolates', covered_by: 'cover_of', remixed_by: 'remix_of' };
const sameArtist = (a, b) => { const x = SK.artistKey(a), y = SK.artistKey(b); return !!x && !!y && (x === y || x.includes(y) || y.includes(x)); };
async function genius(artist, title, { fresh = false } = {}) {
  const token = process.env.GENIUS_TOKEN;
  if (!token) return { off: true };
  const k = SK.songKey(artist, title); if (!k) return { none: true };
  if (!fresh) { const c = cached('genius', k); if (c !== undefined) return c; }
  if (outsideOff()) return { none: true };
  const H = { headers: { Authorization: 'Bearer ' + token }, fake: !!process.env.GENIUS_API };
  const s = await get(`${GENIUS()}/search?q=${encodeURIComponent(title + ' ' + artist)}`, H);
  const want = SK.titleKey(title);
  const hit = ((s.response && s.response.hits) || []).map(h => h.result).find(r => r && SK.titleKey(r.title) === want && sameArtist(r.primary_artist && r.primary_artist.name, artist));
  if (!hit) return keep('genius', k, { none: true });
  const j = await get(`${GENIUS()}/songs/${hit.id}?text_format=plain`, H), g = (j.response && j.response.song) || {};
  const desc = g.description && g.description.plain && g.description.plain.trim() !== '?' ? g.description.plain.trim() : null;
  const rels = (g.song_relationships || []).filter(r => REL[r.relationship_type || r.type] && (r.songs || []).length).map(r => ({
    type: r.relationship_type || r.type, label: REL[r.relationship_type || r.type],
    songs: r.songs.slice(0, 40).map(x => ({ title: x.title, artist: x.primary_artist && x.primary_artist.name, url: x.url, year: (x.release_date_for_display || '').match(/\d{4}/)?.[0] || null })),
  }));
  const people = [...(g.producer_artists || []).map(p => ({ name: p.name, id: 'genius:' + p.id, role: 'producer' })), ...(g.writer_artists || []).map(p => ({ name: p.name, id: 'genius:' + p.id, role: 'writer' }))];
  const v = { id: g.id, url: g.url, title: g.title, artist: g.primary_artist && g.primary_artist.name, released: g.release_date_for_display || null, album: g.album && g.album.name, description: desc, relationships: rels, people };
  saveGenius(k, artist, title, v);
  return keep('genius', k, v);
}
function saveGenius(k, artist, title, v) {
  const d = open(), link = d.prepare('INSERT OR REPLACE INTO si_links (k1, a1, s1, k2, a2, s2, kind, src, url) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'),
    cr = d.prepare('INSERT OR REPLACE INTO si_credits (k, artist, title, pid, person, role, src) VALUES (?, ?, ?, ?, ?, ?, ?)');
  d.exec('BEGIN');
  try {
    for (const r of v.relationships) {
      const fwd = LINK_KIND[r.type], back = BACK[r.type] && LINK_KIND[BACK[r.type]];
      for (const s of r.songs) {
        const ok = SK.songKey(s.artist, s.title); if (!ok || !s.artist) continue;
        // stored from the original to the one that drew on it: "A samples B" is B → A
        if (fwd) link.run(ok, s.artist, s.title, k, artist, title, fwd, 'Genius', v.url);
        else if (back) link.run(k, artist, title, ok, s.artist, s.title, back, 'Genius', s.url);
      }
    }
    for (const p of v.people) cr.run(k, artist, title, p.id, p.name, p.role, 'Genius');
    d.exec('COMMIT');
  } catch (e) { try { d.exec('ROLLBACK'); } catch {} throw e; }
}

// ---- MusicBrainz: credits, writers, and the Wikidata item ----
const ROLE = { producer: 'Producer', engineer: 'Engineer', mix: 'Mixed by', mastering: 'Mastered by', recording: 'Recorded by', 'sound': 'Sound', audio: 'Audio',
  instrument: null, vocal: null, performer: 'Performer', programming: 'Programming', arranger: 'Arranger', 'instrument arranger': 'Arranger', conductor: 'Conductor',
  composer: 'Written by', lyricist: 'Lyrics by', writer: 'Written by', 'misc': null, remixer: 'Remixed by', 'producer (co-)': 'Co-producer' };
function roleOf(rel) {
  const at = (rel.attributes || []).filter(a => !/^(additional|co|guest|solo|executive|assistant)$/i.test(a));
  const extra = (rel.attributes || []).filter(a => /^(additional|co|guest|executive|assistant)$/i.test(a));
  if (rel.type === 'instrument') return at.length ? at.join(', ') : 'Instruments';
  if (rel.type === 'vocal') return at.length ? at.join(', ') : 'Vocals';
  const base = ROLE[rel.type] !== undefined ? ROLE[rel.type] : rel.type.replace(/^\w/, c => c.toUpperCase());
  return base ? (extra.length ? `${base} (${extra.join(', ')})` : base) : null;
}
async function musicbrainz(artist, title, { fresh = false } = {}) {
  const k = SK.songKey(artist, title); if (!k) return { none: true };
  if (!fresh) { const c = cached('mb', k); if (c !== undefined) return c; }
  if (outsideOff()) return { none: true };
  const s = await mb(`recording/?limit=15&query=${encodeURIComponent(`recording:${q(title)} AND artist:${q(artist)}`)}`);
  const want = SK.titleKey(title);
  const cands = (s.recordings || []).filter(r => (r.score ?? 0) >= 85 && SK.titleKey(r.title) === want
    && (r['artist-credit'] || []).some(c => sameArtist(c.name || (c.artist && c.artist.name), artist))).slice(0, 3);
  if (!cands.length) return keep('mb', k, { none: true });
  // credits sit on one of several copies of the same recording: the first three are read and put together
  const credits = new Map(), writers = new Map(); let work = null, wikidata = null, mbid = cands[0].id;
  for (const c of cands) {
    let r; try { r = await mb(`recording/${c.id}?inc=artist-rels+work-rels+work-level-rels+url-rels`); } catch { continue; }
    for (const rel of r.relations || []) {
      if (rel['target-type'] === 'artist' && rel.artist) {
        const role = roleOf(rel); if (!role) continue;
        const key = rel.artist.id + '|' + role; if (!credits.has(key)) credits.set(key, { name: rel.artist.name, id: rel.artist.id, role, credited: rel['target-credit'] || null });
      }
      if (rel['target-type'] === 'work' && rel.work) {
        work = work || { id: rel.work.id, title: rel.work.title };
        for (const wr of rel.work.relations || []) {
          if (wr['target-type'] === 'artist' && wr.artist && /^(composer|lyricist|writer)$/.test(wr.type)) { const role = ROLE[wr.type]; const key = wr.artist.id + '|' + role; if (!writers.has(key)) writers.set(key, { name: wr.artist.name, id: wr.artist.id, role }); }
          if (wr.type === 'wikidata' && wr.url && !wikidata) wikidata = (String(wr.url.resource).match(/Q\d+/) || [])[0] || null;
        }
      }
    }
    if (credits.size && writers.size && wikidata) break;
  }
  const v = { mbid, work, wikidata, writers: [...writers.values()], credits: [...credits.values()] };
  const d = open(), cr = d.prepare('INSERT OR REPLACE INTO si_credits (k, artist, title, pid, person, role, src) VALUES (?, ?, ?, ?, ?, ?, ?)');
  d.exec('BEGIN'); try { for (const p of [...v.writers, ...v.credits]) cr.run(k, artist, title, p.id, p.name, p.role, 'MusicBrainz'); d.exec('COMMIT'); } catch (e) { try { d.exec('ROLLBACK'); } catch {} throw e; }
  return keep('mb', k, v);
}

// ---- Wikipedia, through the work's Wikidata item ----
const KEEP_SECTION = /background|writing|composition|recording|production|inspiration|origin|history|lyric|theme|music and|release|reception|legacy/i;
const SKIP_SECTION = /track listing|personnel|charts?\b|certification|references|external links|notes|see also|sources|further reading|formats|weekly|year-end|release history|accolades|covers? version|in popular culture|music video/i;
async function wikipedia(artist, title, { fresh = false } = {}) {
  const k = SK.songKey(artist, title); if (!k) return { none: true };
  if (!fresh) { const c = cached('wiki', k); if (c !== undefined) return c; }
  const m = await musicbrainz(artist, title);
  if (!m || m.none || !m.wikidata) return keep('wiki', k, { none: true });
  const fake = !!process.env.WIKIDATA_API;
  const w = await get(`${WIKIDATA()}/wiki/Special:EntityData/${m.wikidata}.json`, { fake });
  const ent = w.entities && (w.entities[m.wikidata] || Object.values(w.entities)[0]), page = ent && ent.sitelinks && ent.sitelinks.enwiki && ent.sitelinks.enwiki.title;
  if (!page) return keep('wiki', k, { none: true, wikidata: m.wikidata });
  const x = await get(`${WIKIPEDIA()}/w/api.php?action=query&prop=extracts&explaintext=1&exsectionformat=wiki&redirects=1&format=json&titles=${encodeURIComponent(page)}`, { fake: !!process.env.WIKIPEDIA_API });
  const pg = Object.values((x.query && x.query.pages) || {})[0] || {}, text = String(pg.extract || '');
  if (!text.trim()) return keep('wiki', k, { none: true, wikidata: m.wikidata });
  const parts = text.split(/\n(?===[^=])/), lead = parts.shift().trim();
  const sections = [];
  for (const p of parts) {
    const h = (p.match(/^==\s*(.+?)\s*==/) || [])[1]; if (!h || SKIP_SECTION.test(h) || !KEEP_SECTION.test(h)) continue;
    const body = p.replace(/^==\s*.+?\s*==\s*/, '').replace(/\n===\s*(.+?)\s*===\n/g, '\n\n$1\n').trim();
    if (body) sections.push({ title: h, text: body.length > 4000 ? body.slice(0, body.lastIndexOf('. ', 4000) + 1) + ' …' : body });
    if (sections.length >= 4) break;
  }
  const t = pg.title || page;
  return keep('wiki', k, { page: t, url: 'https://en.wikipedia.org/wiki/' + encodeURIComponent(t.replace(/ /g, '_')), wikidata: m.wikidata, lead: lead.length > 2500 ? lead.slice(0, lead.lastIndexOf('. ', 2500) + 1) + ' …' : lead, sections });
}

// ---- a person: every song they're credited on that's been looked up, KEXP's most played first ----
function person(pid) {
  const rows = open().prepare('SELECT k, artist, title, person, role, src FROM si_credits WHERE pid = ? ORDER BY k').all(String(pid || ''));
  if (!rows.length) return null;
  const songs = new Map();
  for (const r of rows) { const x = songs.get(r.k) || { k: r.k, artist: r.artist, title: r.title, roles: [] }; songs.set(r.k, x); if (!x.roles.includes(r.role)) x.roles.push(r.role); }
  const rank = r => (/^(Written|Lyrics)/.test(r) ? 0 : /^Produc/.test(r) ? 1 : 2);
  for (const x of songs.values()) x.roles.sort((a, b) => rank(a) - rank(b));
  const plays = kexpPlays([...songs.keys()]);
  const list = [...songs.values()].map(s => ({ ...s, kexp: plays.get(s.k) || 0 })).sort((a, b) => b.kexp - a.kexp || a.artist.localeCompare(b.artist));
  const name = rows[0].person, src = rows[0].src;
  return { id: pid, name, src, url: pid.startsWith('genius:') ? null : 'https://musicbrainz.org/artist/' + pid, songs: list };
}
function kexpPlays(keys) {
  const m = new Map(), file = path.join(DATA(), 'kexp.db');
  if (!keys.length || !fs.existsSync(file)) return m;
  try {
    const { DatabaseSync } = require('node:sqlite'), x = new DatabaseSync(file, { readOnly: true });
    try { const st = x.prepare('SELECT plays FROM kexp_songs WHERE k = ?'); for (const k of keys.slice(0, 3000)) { const r = st.get(k); if (r) m.set(k, r.plays); } } finally { x.close(); }
  } catch {}
  return m;
}

// ---- the nightly look-ahead: KEXP's most played songs, a few hundred a night ----
async function sweep() {
  const file = path.join(DATA(), 'kexp.db'); if (!fs.existsSync(file)) return { done: true, note: 'no KEXP history yet' };
  const per = +process.env.SONG_INFO_PER_RUN || 250, start = +(meta('sweep_at') || 0);
  const { DatabaseSync } = require('node:sqlite'); let rows = [];
  try { const x = new DatabaseSync(file, { readOnly: true }); try { rows = x.prepare('SELECT artist, song FROM kexp_songs ORDER BY plays DESC, k LIMIT ? OFFSET ?').all(per, start); } finally { x.close(); } } catch { return { done: true, note: 'KEXP song summary not ready yet' }; }
  if (!rows.length) { meta('sweep_at', 0); return { done: true, note: 'went through the list; starting again from the top next time' }; }
  let n = 0, found = 0;
  for (const r of rows) {
    sched.progress('song-info', { done: n, total: rows.length, unit: 'songs', what: `${r.artist} – ${r.song}` });
    try { const m = await musicbrainz(r.artist, r.song); if (m && !m.none) found++; if (m && m.wikidata) await wikipedia(r.artist, r.song); } catch {}
    if (process.env.GENIUS_TOKEN) { try { await genius(r.artist, r.song); } catch (e) { if (/\b(401|403)\b/.test(e.message)) break; } await new Promise(ok => setTimeout(ok, 300)); }
    n++; meta('sweep_at', start + n);
  }
  return { done: true, note: `${n} of KEXP's most played songs looked up (${found} found on MusicBrainz), up to number ${(start + n).toLocaleString('en-CA')}` };
}
if (process.env.SONG_INFO === '1' || (!process.env.CI && process.env.SONG_INFO !== '0')) {
  sched.add('song-info', sweep, { label: 'Song pages: credits, stories and samples for the songs KEXP plays most (a few hundred a night)', quiet: true, hours: [1, 6], every: 24 * 3600e3, first: 40 * 60e3, retry: 6 * 3600e3 });
}
module.exports = { mb, genius, musicbrainz, wikipedia, person, sweep, open, REL };
