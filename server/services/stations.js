'use strict';
/* Station histories (user, 2026-11-30: "grab these and continue to grab these histories"): what other stations
   played, kept on the NAS in data/stations.db (a file of its own, like kexp.db, so cadence.db and its nightly backups
   stay small). Each source has a "recent" job that keeps up with what's playing and, where the station's API goes back
   in time, a backfill that walks backwards a day at a time in quiet moments and keeps its place.
   Sources:
     ABC Australia   music.abcradio.net.au plays/search.json: Double J, triple j (back to about May 2014), Unearthed,
                     Jazz, Classic (ABC Country no longer: no country music). Backfill: yes.
     SomaFM          api.somafm.com/songs/<channel>.json: each channel's last ~20 songs, indie and rock channels only. From now on.
     Radio Paradise  api.radioparadise.com now_playing (album and year). From now on.
     BBC 6 Music     rms.api.bbc.co.uk segments/latest. From now on.
     The Current     2005–2023 from a Hugging Face dataset (one CSV a year, jasonmotylinski/89.3TheCurrentPlaylists,
                     Apache-2.0), newest year first; 2024 on, and new plays, from thecurrent.org's daily playlist pages.
     iHeart          rebrowser/iheart-dataset on Hugging Face (free for non-commercial use with attribution): a daily
                     sample of 10,000 plays across ~3,600 iHeart stations, last 60 days. Read page by page (100 rows,
                     plain JSON from Hugging Face's datasets server) about once a week. Kept by genre (user,
                     2026-11-30): rock and alternative, hip hop and R&B, top 40 and pop, classic hits/oldies/AC, and
                     every other kind of music ('iheart:<group>'); country, talk, news and sports are left out. The
                     real station is in `show`.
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
const CUR_CSV = () => (process.env.CURRENT_CSV || 'https://huggingface.co/datasets/jasonmotylinski/89.3TheCurrentPlaylists/resolve/main').replace(/\/$/, '');
const CUR_PAGE = () => (process.env.CURRENT_PAGE || 'https://www.thecurrent.org/playlist/the-current').replace(/\/$/, '');
const IHEART = () => (process.env.IHEART_API || 'https://datasets-server.huggingface.co').replace(/\/$/, '');
const TEST = () => !!(process.env.IHEART_API || process.env.ABC_API || process.env.SOMAFM_SONGS || process.env.RP_API || process.env.BBC_API || process.env.CURRENT_CSV || process.env.CURRENT_PAGE);

// the stations, with where their history starts (ABC) — ids are "<source>:<station>"
const ABC_STATIONS = [
  { id: 'abc:doublej', name: 'Double J', place: 'Australia', since: '2014-05-01' },
  { id: 'abc:triplej', name: 'triple j', place: 'Australia', since: '2014-05-01' },
  { id: 'abc:unearthed', name: 'triple j Unearthed', place: 'Australia', since: '2014-05-01' },
  { id: 'abc:jazz', name: 'ABC Jazz', place: 'Australia', since: '2014-05-01' },
  { id: 'abc:classic', name: 'ABC Classic', place: 'Australia', since: '2014-05-01' },
];
const OTHER = [
  { id: 'rp:main', name: 'Radio Paradise', place: 'California' },
  { id: 'bbc:6music', name: 'BBC Radio 6 Music', place: 'London' },
  { id: 'mpr:current', name: '89.3 The Current', place: 'Minneapolis', since: '2005-12-22' },
  { id: 'kcrw:music', name: 'KCRW', place: 'Los Angeles', since: process.env.KCRW_SINCE || '2008-01-01' },
  { id: 'iheart:rock', name: 'iHeart rock, alternative and indie (a sample)', place: 'US commercial radio' },
  { id: 'iheart:hiphop', name: 'iHeart hip hop and R&B (a sample)', place: 'US commercial radio' },
  { id: 'iheart:pop', name: 'iHeart top 40 and pop (a sample)', place: 'US commercial radio' },
  { id: 'iheart:classic', name: 'iHeart classic hits, oldies and AC (a sample)', place: 'US commercial radio' },
  { id: 'iheart:other', name: 'iHeart everything else (a sample)', place: 'US commercial radio' },
];

let db = null;
// Running totals (2026-12-01, "keep running totals instead of re-counting"): plays per station, kept by a trigger on
// every insert, so the Station histories list never counts millions of rows. Counted once (countsStep) when the
// history was already there.
const COUNTS_TRIGGER = `CREATE TRIGGER IF NOT EXISTS st_counts_ai AFTER INSERT ON st_plays BEGIN
  INSERT INTO st_counts (station, n, first, last) VALUES (new.station, 1, new.at, new.at)
    ON CONFLICT(station) DO UPDATE SET n = n + 1, first = MIN(first, excluded.first), last = MAX(last, excluded.last); END`;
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
    CREATE TABLE IF NOT EXISTS st_meta (k TEXT PRIMARY KEY, v TEXT);
    CREATE TABLE IF NOT EXISTS st_counts (station TEXT PRIMARY KEY, n INTEGER NOT NULL, first INTEGER, last INTEGER) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS st_songs (k TEXT NOT NULL, station TEXT NOT NULL, month TEXT NOT NULL, artist TEXT, song TEXT, plays INTEGER NOT NULL, PRIMARY KEY (k, station, month)) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS st_songs_month ON st_songs(month);`);
  // an empty history: the running totals can start straight away (otherwise countsStep counts what's there once)
  try { if (!db.prepare("SELECT 1 FROM st_meta WHERE k = 'counts_ready'").get() && !db.prepare('SELECT 1 FROM st_plays LIMIT 1').get()) { db.exec('BEGIN IMMEDIATE'); try { db.exec(COUNTS_TRIGGER); db.exec("INSERT OR REPLACE INTO st_meta (k, v) VALUES ('counts_ready', '1')"); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; } } } catch (e) { console.warn('stations: counts', e.message); }
  return db;
}
const meta = (k, v) => { const d = open(); if (v === undefined) return (d.prepare('SELECT v FROM st_meta WHERE k = ?').get(k) || {}).v ?? null; d.prepare('INSERT INTO st_meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v').run(k, String(v)); };
const clip = (s, n) => (s == null || s === '' ? null : String(s).trim().slice(0, n));
// ---- st_songs: plays per song per station per month, keyed with the shared song matcher (2026-12-01), so Trends
// reads a summary instead of grouping two years of plays. Built once in id order (songs_cursor / songs_done), kept
// current by save() for plays the builder has passed, and worked out again when the matcher changes (songs_keyv).
const SK = require('../lib/songkey');
const SONGS = require('../lib/jobs-link').share('st-songs', { cursor: 0, done: false, ready: false });
function songsState() {
  if (!SONGS.ready) { const same = meta('songs_keyv') === SK.V; SONGS.cursor = same ? +(meta('songs_cursor') || 0) : 0; SONGS.done = same && meta('songs_done') === '1'; SONGS.ready = true; }
  return SONGS;
}
const songsCover = id => { const s = songsState(); return s.done || id <= s.cursor; };
const songsReady = () => { try { return meta('songs_keyv') === SK.V && meta('songs_done') === '1'; } catch { return false; } };
const monthOf = sec => new Date(sec * 1000).toISOString().slice(0, 7);
function addToSongs(rows) {
  const m = new Map();
  for (const r of rows) {
    if (!r.artist || !r.song) continue;
    const k = SK.songKey(r.artist, r.song); if (!k || k.startsWith('|') || k.endsWith('|')) continue;
    const id = k + '\t' + r.station + '\t' + monthOf(r.at), x = m.get(id);
    if (x) x.plays++; else m.set(id, { k, station: r.station, month: monthOf(r.at), artist: r.artist, song: r.song, plays: 1 });
  }
  const up = open().prepare(`INSERT INTO st_songs (k, station, month, artist, song, plays) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(k, station, month) DO UPDATE SET plays = plays + excluded.plays`);
  for (const x of m.values()) up.run(x.k, x.station, x.month, x.artist, x.song, x.plays);
}
let SONGS_CHUNK = +process.env.STATIONS_SONGS_CHUNK || 1000;   // shrinks on a slow disk, like KEXP's
function songsStep() {
  const s = songsState(), d = open();
  if (meta('songs_keyv') !== SK.V) {
    d.exec('BEGIN'); try { d.exec('DELETE FROM st_songs'); meta('songs_cursor', 0); meta('songs_done', '0'); meta('songs_keyv', SK.V); d.exec('COMMIT'); } catch (e) { try { d.exec('ROLLBACK'); } catch {} throw e; }
    s.cursor = 0; s.done = false;
  }
  if (s.done) return { done: true };
  const t0 = Date.now(), rows = d.prepare('SELECT id, station, at, artist, song FROM st_plays WHERE id > ? ORDER BY id LIMIT ?').all(s.cursor, SONGS_CHUNK);
  d.exec('BEGIN');
  try {
    addToSongs(rows);
    const last = rows.length ? rows[rows.length - 1].id : s.cursor, done = rows.length < SONGS_CHUNK;
    meta('songs_cursor', last); if (done) meta('songs_done', '1');
    d.exec('COMMIT'); s.cursor = last; s.done = done;
  } catch (e) { try { d.exec('ROLLBACK'); } catch {} throw e; }
  const took = Date.now() - t0;
  if (!process.env.STATIONS_SONGS_CHUNK) SONGS_CHUNK = took > 2000 ? Math.max(100, SONGS_CHUNK >> 1) : took < 400 ? Math.min(5000, SONGS_CHUNK * 2) : SONGS_CHUNK;
  return s.done ? { done: true, note: 'song summary ready' } : { again: Math.max(+process.env.STATIONS_SONGS_GAP || 1000, took * 4) };
}
// the plays per station, counted once (2026-12-02: no long lock). A short write starts the trigger and notes the
// highest id so far; the plays up to it are counted on a thread of its own with no lock (they can't change), and a
// second short write adds them in. Saves never wait behind the count.
function countsStep() {
  const d = open(); if (meta('counts_ready') === '1') return Promise.resolve({ done: true });
  let base = meta('counts_base');
  if (base == null) {
    d.exec('BEGIN IMMEDIATE');
    try { d.exec('DELETE FROM st_counts'); d.exec(COUNTS_TRIGGER); base = String((d.prepare('SELECT MAX(id) AS m FROM st_plays').get() || {}).m || 0); meta('counts_base', base); d.exec('COMMIT'); }
    catch (e) { try { d.exec('ROLLBACK'); } catch {} throw e; }
  }
  const { Worker } = require('worker_threads');
  return new Promise((ok, no) => {
    const w = new Worker(path.join(__dirname, '..', 'lib', 'sql-reader.js'), { workerData: { file: FILE, cacheMB: 8, mmapMB: 64 } });
    w.once('message', m => {
      w.terminate(); if (m.error) return no(new Error(m.error));
      d.exec('BEGIN');
      try {
        const up = d.prepare('INSERT INTO st_counts (station, n, first, last) VALUES (?, ?, ?, ?) ON CONFLICT(station) DO UPDATE SET n = n + excluded.n, first = MIN(first, excluded.first), last = MAX(last, excluded.last)');
        for (const r of m.rows) up.run(r.station, r.n, r.first, r.last);
        meta('counts_ready', '1'); d.exec('COMMIT');
      } catch (e) { try { d.exec('ROLLBACK'); } catch {} return no(e); }
      ok({ done: true, note: 'plays per station counted; kept as they arrive from now on' });
    });
    w.once('error', e => { w.terminate(); no(e); });
    w.postMessage({ id: 1, sql: 'SELECT station, COUNT(*) AS n, MIN(at) AS first, MAX(at) AS last FROM st_plays WHERE id <= ? GROUP BY station', params: [+base] });
  });
}
/* KCRW (Los Angeles), added 2026-12-09 for longer "heard it first" comparisons: its own tracklist API, one day of the
   main stream per request (tracklist-api.kcrw.com/Music/date/YYYY/MM/DD), back to 2008 at least. Each play: datetime
   (with its offset), artist, title, album, label, year, program_title, host; "[Break]" rows are left out. */
const KCRW = () => (process.env.KCRW_API || 'https://tracklist-api.kcrw.com').replace(/\/$/, '');
const kDay = t => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t));
function kcrwRows(list) {
  const out = [];
  for (const x of Array.isArray(list) ? list : []) {
    if (!x || !x.artist || /^\[?break\]?$/i.test(String(x.artist).trim()) || !x.title) continue;
    const t = Date.parse(x.datetime); if (!isFinite(t)) continue;
    out.push({ at: t / 1000, artist: x.artist, song: x.title, album: x.album || null, year: +x.year || null, label: x.label || null,
      show: [x.program_title, x.host].filter(Boolean).join(' · ') || null, src: x.play_id != null ? 'k:' + x.play_id : null });
  }
  return out;
}
async function kcrwDay(day) {
  const [y, m, d] = day.split('-');
  const text = await getText(`${KCRW()}/Music/date/${y}/${m}/${d}`, 8 * 1024 * 1024);
  const rows = kcrwRows(JSON.parse(text));
  return { saved: save('kcrw:music', rows), found: rows.length };
}
async function kcrwRecent() {
  let n = 0;
  for (const d of [kDay(Date.now()), kDay(Date.now() - 864e5)]) { try { n += (await kcrwDay(d)).saved; meta('kcrw:music:error', ''); } catch (e) { meta('kcrw:music:error', e.message.slice(0, 200)); } }
  return { note: `KCRW: ${n} new plays` };
}
// a few days a run, newest first, from two days ago back to 2008 (or 60 empty days in a row: the start of its history)
async function kcrwBackStep() {
  if (meta('kcrw:music:back_done') === '1') return { done: true, note: 'KCRW: back to the start' };
  const since = process.env.KCRW_SINCE || '2008-01-01';
  let cur = meta('kcrw:music:backday') || kDay(Date.now() - 2 * 864e5), n = 0, empties = +(meta('kcrw:music:empties') || 0);
  for (let i = 0; i < 4; i++) {
    if (cur < since || empties >= 60) { meta('kcrw:music:back_done', 1); return { done: true, note: `KCRW: back to ${cur}` }; }
    const r = await kcrwDay(cur); n += r.saved; empties = r.found ? 0 : empties + 1;
    meta('kcrw:music:back', Math.floor(Date.parse(cur + 'T12:00:00Z') / 1000));
    const prev = new Date(Date.parse(cur + 'T12:00:00Z') - 864e5).toISOString().slice(0, 10); cur = prev; meta('kcrw:music:backday', cur); meta('kcrw:music:empties', empties);
  }
  return { again: +process.env.STATIONS_BACK_MS || 20e3, note: `KCRW: ${n} plays, back to ${cur}` };
}
function save(station, rows) {
  const d = open(), ins = d.prepare('INSERT OR IGNORE INTO st_plays (station, at, artist, song, album, year, label, show, src_id, extra) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  let n = 0; const added = [];
  d.exec('BEGIN');
  try {
    for (const r of rows) { if (!r || !r.at || !(r.artist || r.song)) continue;
      const x = ins.run(station, Math.round(r.at), clip(r.artist, 300), clip(r.song, 300), clip(r.album, 300), +r.year || null, clip(r.label, 200), clip(r.show, 200), clip(r.src, 80), r.extra ? JSON.stringify(r.extra).slice(0, 2000) : null);
      if (x.changes) { n++; if (songsCover(+x.lastInsertRowid)) added.push({ station, at: Math.round(r.at), artist: clip(r.artist, 300), song: clip(r.song, 300) }); } }
    if (added.length) addToSongs(added);
    d.exec('COMMIT');
  } catch (e) { d.exec('ROLLBACK'); throw e; }
  return n;
}
async function getJson(url) {
  if (TEST()) { const r = await fetch(url, { signal: AbortSignal.timeout(15000) }); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }
  const { safeFetch } = require('../lib/net');
  const r = await safeFetch(url, { headers: { Accept: 'application/json', 'User-Agent': 'CrateDigger/1 (self-hosted music app; personal use)' }, timeout: 15000 }, 16 * 1024 * 1024);   // ABC's longer windows passed 4 MB (2026-12-02)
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

// ---- The Current ----
// a time in Minneapolis ("2005-12-22 23:56:00", no zone) → unix seconds
function chicago(str) {
  const t = String(str || '').trim(); if (!t) return null;
  if (/[zZ]$|[+-]\d\d:?\d\d$/.test(t)) { const v = Date.parse(t.replace(' ', 'T')); return Number.isFinite(v) ? v / 1000 : null; }
  const m = /^(\d{4})-(\d\d)-(\d\d)[ T](\d\d):(\d\d)(?::(\d\d))?/.exec(t); if (!m) return null;
  const guess = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
  const f = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
  const p = Object.fromEntries(f.formatToParts(new Date(guess)).map(x => [x.type, x.value]));
  const asIf = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return (guess + (guess - asIf)) / 1000;
}
// a CSV (quoted fields, newlines inside quotes) row by row, without splitting the whole file into lines first
function* csvRows(text) {
  let i = 0, row = [], f = '', q = false; const n = text.length;
  while (i < n) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i += 2; continue; } q = false; i++; continue; } f += c; i++; continue; }
    if (c === '"') { q = true; i++; continue; }
    if (c === ',') { row.push(f); f = ''; i++; continue; }
    if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(f); f = ''; yield row; row = []; i++; continue; }
    f += c; i++;
  }
  if (f || row.length) { row.push(f); yield row; }
}
async function getText(url, max) {
  if (TEST()) { const r = await fetch(url, { signal: AbortSignal.timeout(120000) }); if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); }
  const { safeFetch } = require('../lib/net');
  const r = await safeFetch(url, { headers: { 'User-Agent': 'CrateDigger/1 (self-hosted music app; personal use)' }, timeout: 120000 }, max);
  return r.buf.toString('utf8');
}
// one year of the dataset, newest year first
async function currentCsvStep() {
  const first = +(process.env.CURRENT_FIRST_YEAR || 2005), last = +(process.env.CURRENT_LAST_YEAR || 2023);
  let y = last; while (y >= first && meta('current:csv:' + y) === '1') y--;
  if (y < first) return { done: true, note: 'The Current: all of 2005–2023 is in' };
  // read a piece at a time, saved in small batches with a pause between them, so the app keeps answering (2026-12-01)
  const { streamText, CsvParser, tick } = require('../lib/stream-text');
  const csv = new CsvParser(); let head = null, batch = [], n = 0, seen = 0, latest = +(meta('current:csvLatest') || 0);
  const flush = async () => { if (batch.length) { n += save('mpr:current', batch); batch = []; } await tick(); };
  const take = async rows => {
    for (const r of rows) {
      if (!head) { head = Object.fromEntries(r.map((h, i) => [h.trim().toLowerCase(), i])); continue; }
      const g = k => (head[k] != null ? r[head[k]] : '');
      const at = chicago(g('played_at')); if (!at || !(g('artist') || g('title'))) continue;
      seen++; if (at > latest) latest = at;
      batch.push({ at, artist: g('artist'), song: g('title'), album: g('album') || null, label: g('record_co') || null, src: g('id') ? 'csv:' + g('id') : null,
        extra: g('album_mbid') ? { album_mbid: g('album_mbid') } : null });
      if (batch.length >= 500) await flush();
    }
  };
  await streamText(`${CUR_CSV()}/${y}.csv`, t => take(csv.feed(t)), { maxBytes: 120 * 1024 * 1024 });
  await take(csv.end()); await flush(); meta('current:csv:' + y, 1); if (latest) meta('current:csvLatest', Math.floor(latest));
  return { again: +process.env.STATIONS_BACK_MS || 60e3, note: `The Current ${y}: ${n.toLocaleString('en-CA')} new of ${seen.toLocaleString('en-CA')}` };
}
// a day's playlist page: the plays are in the page's data (Next.js __NEXT_DATA__ or other embedded JSON); found by
// shape (an artist, a title and a time) rather than by path, so a redesign of the page doesn't break it
function currentPagePlays(html) {
  const blobs = [];
  for (const m of html.matchAll(/<script[^>]*(?:id="__NEXT_DATA__"|type="application\/(?:ld\+)?json")[^>]*>([\s\S]*?)<\/script>/g)) { try { blobs.push(JSON.parse(m[1])); } catch {} }
  // the site since 2024 (Next.js app router, found 2026-12-09): the data arrives as self.__next_f.push([1, "…"]) strings;
  // each play is an object with play_id, played_at and a song {title, artist, album}. Unescape the strings, then take
  // every object that holds a "play_id" (by matching its braces, strings respected)
  const flight = [];
  for (const m of html.matchAll(/self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g)) { try { flight.push(JSON.parse(m[1])); } catch {} }
  const text = flight.join('');
  for (let i = text.indexOf('"play_id"'); i !== -1; i = text.indexOf('"play_id"', i + 9)) {
    let a = text.lastIndexOf('{', i), depth = 0, inStr = false, end = -1;
    for (let j = a; j < text.length; j++) {
      const c = text[j];
      if (inStr) { if (c === '\\') j++; else if (c === '"') inStr = false; continue; }
      if (c === '"') inStr = true; else if (c === '{') depth++; else if (c === '}' && --depth === 0) { end = j; break; }
    }
    if (end > a) { try { const o = JSON.parse(text.slice(a, end + 1)); if (o && o.song && typeof o.song === 'object') blobs.push({ artist: o.song.artist, title: o.song.title, album: o.song.album, played_at: o.played_at, id: o.play_id }); } catch {} }
  }
  const out = [], seen = new Set();
  const pick = (o, ks) => { for (const k of ks) if (o[k] != null && o[k] !== '') return o[k]; return null; };
  const walk = (o, depth) => {
    if (!o || typeof o !== 'object' || depth > 40) return;
    if (Array.isArray(o)) { for (const x of o) walk(x, depth + 1); return; }
    let artist = pick(o, ['artist', 'artistName', 'artist_name', 'artists']), title = pick(o, ['title', 'song', 'songTitle', 'song_title', 'trackTitle', 'name']), at = pick(o, ['played_at', 'playedAt', 'timestamp', 'start_time', 'startTime', 'airdate', 'time']);
    if (Array.isArray(artist)) artist = artist.map(a => (a && a.name) || a).filter(x => typeof x === 'string').join(', ');
    if (artist && typeof artist === 'object') artist = artist.name || null;
    if (typeof artist === 'string' && typeof title === 'string' && at != null) {
      const t = typeof at === 'number' ? (at > 1e12 ? at / 1000 : at) : chicago(at);
      let album = pick(o, ['album', 'albumName', 'album_name', 'release']); if (album && typeof album === 'object') album = album.title || album.name || null;
      if (t) { const k = t + '|' + artist + '|' + title; if (!seen.has(k)) { seen.add(k); out.push({ at: t, artist, song: title, album: typeof album === 'string' ? album : null, src: o.id != null ? 'pg:' + o.id : null }); } }
    }
    for (const v of Object.values(o)) if (v && typeof v === 'object') walk(v, depth + 1);
  };
  for (const b of blobs) walk(b, 0);
  return out;
}
const cDay = t => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t));
async function currentDay(day) { const html = await getText(`${CUR_PAGE()}/${day}`, 8 * 1024 * 1024); const rows = currentPagePlays(html); return { saved: save('mpr:current', rows), found: rows.length }; }
// today and yesterday (Minneapolis time)
async function currentRecent() {
  let n = 0, found = 0; for (const d of [cDay(Date.now()), cDay(Date.now() - 86400e3)]) { try { const r = await currentDay(d); n += r.saved; found += r.found; } catch (e) { meta('mpr:current:error', e.message.slice(0, 200)); } }
  if (found) meta('mpr:current:error', '');
  return { note: `The Current: ${n} new plays` };
}
// the days between the dataset's last play and now, a few at a time, newest first
async function currentPagesBackStep() {
  if (meta('current:csv:' + (process.env.CURRENT_LAST_YEAR || 2023)) !== '1') return { again: 30 * 60e3, note: 'Waiting for the dataset' };
  const stop = cDay((+(meta('current:csvLatest') || 0)) * 1000 || Date.parse('2024-01-01'));
  let cur = meta('current:pages:back') || cDay(Date.now() - 2 * 86400e3), n = 0;
  for (let i = 0; i < 3; i++) {
    if (cur < stop) return { done: true, note: 'The Current: pages back to the dataset are in' };
    const r = await currentDay(cur); n += r.saved;
    const d = new Date(cur + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - 1); cur = d.toISOString().slice(0, 10); meta('current:pages:back', cur);
  }
  return { again: +process.env.STATIONS_BACK_MS || 20000, note: `The Current: at ${cur} (${n} new)` };
}

// ---- iHeart rock and alternative (a sample) ----
// which group a station's plays go in (genre name and format together), or null to leave it out
function ihGroup(r) {
  const t = (r.stationPrimaryGenreName || '') + ' ' + (r.stationFormat || '');
  if (/country/i.test(t) || /talk|news|sport|comedy|spoken|podcast/i.test(t)) return null;
  if (/rock|alternative|\balt\b|indie/i.test(t)) return 'rock';
  if (/hip ?hop|r&b|rnb|urban|rhythmic|\brap\b/i.test(t)) return 'hiphop';
  if (/top ?40|\bpop\b|\bchr\b|hits now/i.test(t)) return 'pop';
  if (/classic hits|oldies|adult contemporary|\bac\b|\bsoft\b|[5-9]0s|classichits/i.test(t)) return 'classic';
  return t.trim() ? 'other' : null;
}
async function iheartStep() {
  const pages = +process.env.IHEART_PAGES_PER_STEP || 40, gap = process.env.IHEART_GAP_MS != null ? +process.env.IHEART_GAP_MS : 1200;
  let off = +(meta('iheart:offset') || 0), total = Infinity, kept = 0, seen = 0;
  for (let i = 0; i < pages && off < total; i++) {
    let j;
    // Hugging Face answers 429 when asked too often (2026-12-05): wait and carry on from the same place, not an error
    try { j = await getJson(`${IHEART()}/rows?dataset=rebrowser%2Fiheart-dataset&config=station-plays&split=train&offset=${off}&length=100`); }
    catch (e) { if (/\b429\b/.test(e.message)) return { again: +process.env.IHEART_SLOW_MS || 30 * 60e3, note: `iHeart: Hugging Face asked to slow down; carrying on from ${off.toLocaleString('en-CA')} in 30 minutes` }; throw e; }
    total = +j.num_rows_total || 0; const rows = (j.rows || []).map(x => x.row || x); if (!rows.length) break;
    const by = new Map(); for (const r of rows) { const g = ihGroup(r); if (g) { if (!by.has(g)) by.set(g, []); by.get(g).push(r); } }
    for (const [g, list] of by) kept += save('iheart:' + g, list.map(r => ({ at: Date.parse(r.playedAt) / 1000, artist: r.artist, song: r.title, album: r.album || null, show: r.stationName || null, src: r._primaryKey || null,
      extra: { station: r.stationId || null, state: r.stationState || null, format: r.stationFormat || null, genre: r.stationPrimaryGenreName || null } })));
    seen += rows.length; off += rows.length; meta('iheart:offset', off);
    if (gap) await new Promise(r => setTimeout(r, gap));
  }
  if (off >= total) { meta('iheart:offset', 0); meta('iheart:scanned', Date.now()); return { done: true, note: `iHeart: read all ${total.toLocaleString('en-CA')} sample plays, ${kept} new` }; }
  return { again: +process.env.STATIONS_BACK_MS || 5000, note: `iHeart: ${off.toLocaleString('en-CA')} of ${total.toLocaleString('en-CA')} read (${kept} new)` };
}
// iHeart's stations within the sample: which rock stations played an artist most (the real station is in `show`)
function iheartStations(group = 'rock', days = 60) {
  const since = Math.floor(Date.now() / 1000) - days * 86400;
  return open().prepare("SELECT show AS station, COUNT(*) AS plays FROM st_plays WHERE station = ? AND at >= ? GROUP BY show ORDER BY plays DESC LIMIT 100").all('iheart:' + group, since);
}

// ---- reading it back ----
// where The Current's past has got to: the oldest year of the dataset that's in, then the pages since 2024
function currentBack() {
  const last = +(process.env.CURRENT_LAST_YEAR || 2023), first = +(process.env.CURRENT_FIRST_YEAR || 2005);
  for (let y = last; y >= first; y--) if (meta('current:csv:' + y) !== '1') return y === last ? 'waiting' : (y + 1) + '-01-01';
  return 'done';
}
// how many plays each station has: counting millions of rows takes seconds, so it's done on a thread of its own and
// kept for a minute (2026-12-01: counting on the music side's main thread held everything up)
let counts = { at: 0, rows: [], busy: false };
function refreshCounts() {
  if (counts.busy || Date.now() - counts.at < 60e3) return;
  counts.busy = true; open();
  const { Worker } = require('worker_threads');
  const w = new Worker(path.join(__dirname, '..', 'lib', 'sql-reader.js'), { workerData: { file: FILE, cacheMB: 8, mmapMB: 64 } });
  const done = () => { counts.busy = false; w.terminate(); };
  w.once('message', m => { if (!m.error) counts = { at: Date.now(), rows: m.rows, busy: false }; done(); });
  w.once('error', done);
  w.postMessage({ id: 1, sql: 'SELECT station, COUNT(*) AS n, MIN(at) AS first, MAX(at) AS last FROM st_plays GROUP BY station', params: [] });
}
function stations() {
  const d = open(), ready = meta('counts_ready') === '1';
  if (!ready) refreshCounts();
  const rows = ready ? d.prepare('SELECT station, n, first, last FROM st_counts').all() : counts.rows;
  const by = new Map(rows.map(r => [r.station, r]));
  const somaNames = new Map(); try { for (const c of require('./radio').somaCached() || []) somaNames.set('soma:' + c.id.slice(5), c.name); } catch {}
  const list = [...ABC_STATIONS, ...OTHER, ...rows.filter(r => r.station.startsWith('soma:')).map(r => ({ id: r.station, name: somaNames.get(r.station) || 'SomaFM ' + r.station.slice(5), place: 'SomaFM' }))]
    .map(s => { const r = by.get(s.id) || {}; return { id: s.id, name: s.name, place: s.place, plays: r.n || 0, first: r.first ? new Date(r.first * 1000).toISOString() : null, last: r.last ? new Date(r.last * 1000).toISOString() : null,
      backfill: s.id === 'mpr:current' ? currentBack() : s.since ? (meta(s.id + ':back_done') === '1' ? 'done' : meta(s.id + ':back') ? new Date(+meta(s.id + ':back') * 1000).toISOString().slice(0, 10) : 'waiting') : null, error: meta(s.id + ':error') || null }; });
  return { counting: !ready && !counts.at, file: 'stations.db', bytes: (() => { let b = 0; for (const f of [FILE, FILE + '-wal']) try { b += fs.statSync(f).size; } catch {} return b; })(), list };
}
function plays(station, { limit = 50, before = null } = {}) {
  const d = open(), n = Math.max(1, Math.min(500, +limit || 50));
  const rows = before ? d.prepare('SELECT at, artist, song, album, year, label, show FROM st_plays WHERE station = ? AND at < ? ORDER BY at DESC LIMIT ?').all(String(station), +before, n)
    : d.prepare('SELECT at, artist, song, album, year, label, show FROM st_plays WHERE station = ? ORDER BY at DESC LIMIT ?').all(String(station), n);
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

// a weekly copy of stations.db in backups/ (2026-12-01): some of this history can't be fetched again (CFRC's live feed,
// SomaFM, Radio Paradise, 6 Music and the iHeart sample only exist here). Made on a thread of its own; the two newest kept.
async function backupStep() {
  const dir = path.join(DATA_DIR, 'backups'); fs.mkdirSync(dir, { recursive: true }); open();
  const out = path.join(dir, `stations-${new Date().toISOString().slice(0, 10)}.db`);
  if (fs.existsSync(out)) return { done: true, note: 'Station histories: already copied today' };
  const { Worker } = require('worker_threads');
  await new Promise((ok, no) => { const w = new Worker(path.join(__dirname, '..', 'lib', 'backup-worker.js'), { workerData: { file: FILE, out } });
    w.once('message', m => (m && m.error ? no(new Error(m.error)) : ok())); w.once('error', no); });
  const old = fs.readdirSync(dir).filter(f => /^stations-\d{4}-\d\d-\d\d\.db$/.test(f)).sort().slice(0, -2);
  for (const f of old) try { fs.unlinkSync(path.join(dir, f)); } catch {}
  let mb = 0; try { mb = Math.round(fs.statSync(out).size / 1048576); } catch {}
  return { done: true, note: `Station histories copied to backups (${mb} MB)` };
}
if (process.env.STATIONS === '1' || (!process.env.CI && process.env.STATIONS !== '0')) {
  sched.add('stations-counts', countsStep, { label: 'Station histories: plays per station, counted once', heavy: true, quiet: true, every: 3600e3, first: 2 * 60e3, retry: 30 * 60e3 });
  sched.add('stations-songs', songsStep, { label: 'Station histories: song summary', heavy: true, quiet: true, every: 1000, first: +process.env.STATIONS_SONGS_DELAY || 4 * 60e3, retry: 60e3 });
  sched.add('stations-backup', backupStep, { label: 'Station histories: weekly backup', heavy: true, quiet: true, hours: [2, 6], every: 7 * 864e5, first: 6 * 3600e3, retry: 6 * 3600e3 });
  sched.add('stations-abc', abcRecent, { label: 'Station histories: ABC (Double J, triple j…), recent plays', every: 30 * 60e3, first: 60e3, retry: 15 * 60e3 });
  sched.add('stations-abc-back', abcBackStep, { label: 'Station histories: ABC, filling in back to 2014', quiet: true, every: 6 * 3600e3, first: 3 * 60e3, retry: 30 * 60e3 });
  sched.add('stations-soma', somaRecent, { label: 'Station histories: SomaFM channels', every: 20 * 60e3, first: 90e3, retry: 20 * 60e3 });
  sched.add('stations-rp', rpRecent, { label: 'Station histories: Radio Paradise', every: 3 * 60e3, first: 2 * 60e3, retry: 5 * 60e3 });
  sched.add('stations-kcrw', kcrwRecent, { label: 'Station histories: KCRW, recent plays', every: 30 * 60e3, first: 5 * 60e3, retry: 30 * 60e3 });
  sched.add('stations-kcrw-back', kcrwBackStep, { label: 'Station histories: KCRW, filling in back to 2008', quiet: true, every: 6 * 3600e3, first: 7 * 60e3, retry: 30 * 60e3 });
  sched.add('stations-current', currentRecent, { label: 'Station histories: The Current, recent plays', every: 30 * 60e3, first: 4 * 60e3, retry: 30 * 60e3 });
  sched.add('stations-current-csv', currentCsvStep, { label: 'Station histories: The Current 2005–2023 (a year at a time)', heavy: true, quiet: true, every: 24 * 3600e3, first: 10 * 60e3, retry: 3 * 3600e3 });
  sched.add('stations-current-pages', currentPagesBackStep, { label: 'Station histories: The Current since 2024', quiet: true, every: 24 * 3600e3, first: 15 * 60e3, retry: 3 * 3600e3 });
  sched.add('stations-iheart', iheartStep, { label: 'Station histories: iHeart by genre (a weekly read of the free sample)', quiet: true, every: 7 * 864e5, first: 20 * 60e3, retry: 3600e3 });
  sched.add('stations-bbc', bbcRecent, { label: 'Station histories: BBC 6 Music', every: 5 * 60e3, first: 2 * 60e3, retry: 10 * 60e3 });
}

module.exports = { kcrwRows, kcrwDay, kcrwRecent, kcrwBackStep, songsStep, songsReady, countsStep, backupStep, refreshCounts, ihGroup, iheartStep, iheartStations, chicago, csvRows, currentPagePlays, currentCsvStep, currentRecent, currentPagesBackStep, FILE, open, save, stations, plays, top, artistPlays, abcRow, abcRecent, abcBackStep, somaRecent, rpRecent, bbcRecent, ABC_STATIONS };
