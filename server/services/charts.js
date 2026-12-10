'use strict';
/* Charts (user, 2026-11-30: "a charts.db file of its own, set up like kexp.db"): the Billboard Hot 100 (1958 on) and
   the Billboard 200 album chart (1967 on), from UT Austin's rwd-billboard-data archive (utdata.github.io), in
   data/charts.db. Two tables: one row per chart position per week, and a summary per song or album (peak, the week it
   peaked, first and last week, weeks on the chart). Matching is by songKey (lib/songkey.js), shared with the rest of
   the app, and the chart's own text is kept beside it.
   The files are read a piece at a time (lib/stream-text.js) and fetched again weekly when they've changed; the
   summary is rebuilt on its own thread (lib/sql-job.js). Its maintainers note small errors in both archives.
   RPM Canada (1964–2000) needs a one-time scrape of Library and Archives Canada's search site: not yet.
   Year-End Hot 100, 1960–2017 (2026-12-02, user: "do 1"): every year's top 100 from Wikipedia's tables, with Spotify's
   audio features (tempo, key, energy, danceability, valence…) for most of them, as collected by Zhao
   (github.com/zhao1701/spotify-song-lyric-analysis; no licence given: personal use, credited and linked). Spotify
   closed audio features to new apps in 2024, so this copy is kept. Read once into ch_yearend; the lyrics in that
   repo are not used. */
const fs = require('fs');
const path = require('path');
const { DATA_DIR } = require('../config');
const sched = require('../lib/scheduler');
const { songKey, artistKey, titleKey } = require('../lib/songkey');

const FILE = path.join(DATA_DIR, 'charts.db');
const BASE = () => (process.env.CHARTS_BASE || 'https://utdata.github.io/rwd-billboard-data/data-out').replace(/\/$/, '');
const CHARTS = { hot100: { name: 'Billboard Hot 100', file: 'hot-100-current.csv', kind: 'song' }, bb200: { name: 'Billboard 200', file: 'billboard-200-current.csv', kind: 'album' },
  // read from RPM's scanned pages by services/rpm.js, not from a file
  rpm: { name: 'RPM Top Singles (Canada)', file: null, kind: 'song' },
  // read from officialcharts.com's weekly pages by services/uk-charts.js (2026-12-09)
  uk_singles: { name: 'UK Official Singles Chart', file: null, kind: 'song' }, uk_albums: { name: 'UK Official Albums Chart', file: null, kind: 'album' },
  // Spotify's weekly charts, read from kworb.net by services/spotify-charts.js (2026-12-09); the history starts that week
  uk_indie_albums: { name: 'UK Official Independent Albums Chart', file: null, kind: 'album' }, uk_vinyl_albums: { name: 'UK Official Vinyl Albums Chart', file: null, kind: 'album' },
  // NACC, college and community radio in the US and Canada: the free top 30 albums, read weekly by services/nacc-chart.js
  nacc: { name: 'NACC 200 (college and community radio), top 30', file: null, kind: 'album', via: { name: 'naccchart.com', url: 'https://naccchart.com/charts/' } },
  sp_gb: { name: 'Spotify Weekly UK', file: null, kind: 'song', via: { name: 'kworb.net', url: 'https://kworb.net/spotify/country/gb_weekly.html' } },
  sp_ca: { name: 'Spotify Weekly Canada', file: null, kind: 'song', via: { name: 'kworb.net', url: 'https://kworb.net/spotify/country/ca_weekly.html' } },
  sp_us: { name: 'Spotify Weekly US', file: null, kind: 'song', via: { name: 'kworb.net', url: 'https://kworb.net/spotify/country/us_weekly.html' } },
  sp_global: { name: 'Spotify Weekly Global', file: null, kind: 'song', via: { name: 'kworb.net', url: 'https://kworb.net/spotify/country/global_weekly.html' } } };

let db = null;
function open() {
  if (db) return db;
  const { DatabaseSync } = require('node:sqlite');
  fs.mkdirSync(DATA_DIR, { recursive: true });
  db = new DatabaseSync(FILE);
  try { db.exec('PRAGMA journal_mode=WAL'); db.exec('PRAGMA busy_timeout = 30000'); } catch {}
  db.exec(`CREATE TABLE IF NOT EXISTS ch_entries (chart TEXT NOT NULL, week TEXT NOT NULL, pos INTEGER NOT NULL, title TEXT, artist TEXT, k TEXT, ak TEXT,
      last INTEGER, peak INTEGER, weeks INTEGER, PRIMARY KEY (chart, week, pos)) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS ch_entries_k ON ch_entries(k);
    CREATE TABLE IF NOT EXISTS ch_songs (chart TEXT NOT NULL, k TEXT NOT NULL, ak TEXT, title TEXT, artist TEXT, peak INTEGER, peak_week TEXT, first_week TEXT, last_week TEXT, weeks INTEGER,
      PRIMARY KEY (chart, k)) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS ch_songs_ak ON ch_songs(ak);
    CREATE TABLE IF NOT EXISTS ch_meta (k TEXT PRIMARY KEY, v TEXT);
    CREATE TABLE IF NOT EXISTS ch_yearend (year INTEGER NOT NULL, rank INTEGER NOT NULL, title TEXT, artist TEXT, k TEXT, ak TEXT,
      sp_id TEXT, sp_title TEXT, sp_artist TEXT, sp_album TEXT, tempo REAL, key INTEGER, mode INTEGER, duration_ms INTEGER, energy REAL, danceability REAL,
      valence REAL, acousticness REAL, instrumentalness REAL, speechiness REAL, liveness REAL, loudness REAL, explicit INTEGER, PRIMARY KEY (year, rank)) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS ch_yearend_k ON ch_yearend(k);
    CREATE INDEX IF NOT EXISTS ch_yearend_ak ON ch_yearend(ak);`);
  return db;
}
const meta = (k, v) => { const d = open(); if (v === undefined) return (d.prepare('SELECT v FROM ch_meta WHERE k = ?').get(k) || {}).v ?? null; d.prepare('INSERT INTO ch_meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v').run(k, String(v)); };
const intOr = v => { const n = parseInt(v, 10); return Number.isFinite(n) ? n : null; };
const isoDay = v => { const s = String(v || '').trim(); const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(s); if (m) return m[0]; const t = Date.parse(s); return Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : null; };

// one chart's file: skipped when it hasn't changed since last time
async function importChart(id) {
  const c = CHARTS[id], url = `${BASE()}/${c.file}`;
  let tag = null; try { const h = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(20000) }); tag = h.headers.get('etag') || h.headers.get('last-modified'); } catch {}
  if (tag && meta(id + ':tag') === tag) return { same: true };
  const { streamText, CsvParser, tick } = require('../lib/stream-text');
  const csv = new CsvParser(), d = open();
  const ins = d.prepare('INSERT OR REPLACE INTO ch_entries (chart, week, pos, title, artist, k, ak, last, peak, weeks) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  let head = null, batch = [], n = 0;
  const flush = async () => { if (batch.length) { d.exec('BEGIN'); try { for (const r of batch) ins.run(...r); d.exec('COMMIT'); } catch (e) { d.exec('ROLLBACK'); throw e; } n += batch.length; batch = []; } await tick(); };
  const take = async rows => {
    for (const r of rows) {
      if (!head) { head = Object.fromEntries(r.map((h, i) => [h.trim().toLowerCase(), i])); continue; }
      const g = (...ks) => { for (const k of ks) if (head[k] != null && r[head[k]] !== '' && r[head[k]] !== 'NA') return r[head[k]]; return null; };
      const week = isoDay(g('chart_week', 'chart_date', 'week', 'date')), pos = intOr(g('current_week', 'this_week', 'rank', 'position', 'pos'));
      const title = g('title', 'song', 'album'), artist = g('performer', 'artist');
      if (!week || !pos || !title) continue;
      batch.push([id, week, pos, title, artist, songKey(artist, title), artistKey(artist), intOr(g('last_week', 'previous_week')), intOr(g('peak_pos', 'peak_position', 'peak')), intOr(g('wks_on_chart', 'weeks_on_chart', 'weeks'))]);
      if (batch.length >= 1000) await flush();
    }
  };
  await streamText(url, t => take(csv.feed(t)), { maxBytes: 300 * 1024 * 1024 });
  await take(csv.end()); await flush();
  if (tag) meta(id + ':tag', tag);
  meta(id + ':at', Date.now());
  return { rows: n };
}
// the summary per song/album, rebuilt on its own thread
function summarize() {
  const { Worker } = require('worker_threads');
  return new Promise((ok, no) => {
    const w = new Worker(path.join(__dirname, '..', 'lib', 'sql-job.js'), { workerData: { file: FILE, sql: [
      'BEGIN', 'DELETE FROM ch_songs',
      `INSERT INTO ch_songs (chart, k, ak, title, artist, peak, first_week, last_week, weeks)
         SELECT chart, k, MIN(ak), MIN(title), MIN(artist), MIN(pos), MIN(week), MAX(week), COUNT(*) FROM ch_entries GROUP BY chart, k`,
      // the first week it reached its peak
      `UPDATE ch_songs SET peak_week = (SELECT MIN(x.week) FROM ch_entries x WHERE x.k = ch_songs.k AND x.chart = ch_songs.chart AND x.pos = ch_songs.peak)`,
      'COMMIT'] } });
    w.once('message', m => (m.error ? no(new Error(m.error)) : ok()));
    w.once('error', no);
  });
}
// ---- Year-End Hot 100 with Spotify's audio features (read once; the source doesn't change) ----
const YE_BASE = () => (process.env.YEAREND_BASE || 'https://raw.githubusercontent.com/zhao1701/spotify-song-lyric-analysis/master/data').replace(/\/$/, '');
async function csvRows(url) {
  const { streamText, CsvParser } = require('../lib/stream-text');
  const csv = new CsvParser(), out = []; let head = null;
  const take = rows => { for (const r of rows) { if (!head) { head = r.map(h => h.trim().toLowerCase()); continue; } out.push(Object.fromEntries(head.map((h, i) => [h, r[i]]))); } };
  await streamText(url, t => take(csv.feed(t)), { maxBytes: 40 * 1024 * 1024 }); take(csv.end());
  return out;
}
const num = v => { const n = parseFloat(v); return Number.isFinite(n) ? n : null; };
const bare = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');   // that file drops apostrophes and commas
async function importYearEnd() {
  const ranks = await csvRows(YE_BASE() + '/billboard.csv'), feats = await csvRows(YE_BASE() + '/spotify.csv');
  // billboard_df_index is the row's place in billboard.csv (its own "index" column restarts every year); checked by name
  const byIdx = new Map(), byName = new Map();
  for (const f of feats) { const i = parseInt(f.billboard_df_index, 10); if (Number.isFinite(i) && !byIdx.has(i)) byIdx.set(i, f); const nk = bare(f.billboard_name) + '|' + bare(f.billboard_artist); if (!byName.has(nk)) byName.set(nk, f); }
  const d = open(), ins = d.prepare(`INSERT OR REPLACE INTO ch_yearend (year, rank, title, artist, k, ak, sp_id, sp_title, sp_artist, sp_album, tempo, key, mode, duration_ms,
    energy, danceability, valence, acousticness, instrumentalness, speechiness, liveness, loudness, explicit) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  let n = 0, measured = 0;
  d.exec('BEGIN');
  try {
    d.exec('DELETE FROM ch_yearend');
    for (let i = 0; i < ranks.length; i++) {
      const r = ranks[i];
      const year = intOr(r.year), rank = intOr(r.rank), title = r.song || null, artist = r.artist_all || r.artist_base || null;
      if (!year || !rank || !title) continue;
      const at = byIdx.get(i), f = (at && bare(at.billboard_name) === bare(r.song) ? at : byName.get(bare(r.song) + '|' + bare(r.artist_all))) || {}; if (f.id) measured++;
      ins.run(year, rank, title, artist, songKey(artist, title), artistKey(r.artist_base || artist), f.id || null, f.spotify_song || null, f.spotify_artist || null, f.spotify_album || null,
        num(f.tempo), intOr(f.key), intOr(f.mode), intOr(f.duration_ms), num(f.energy), num(f.danceability), num(f.valence), num(f.acousticness), num(f.instrumentalness),
        num(f.speechiness), num(f.liveness), num(f.loudness), f.explicit === '' || f.explicit == null ? null : (num(f.explicit) ? 1 : 0));
      n++;
    }
    d.exec('COMMIT');
  } catch (e) { d.exec('ROLLBACK'); throw e; }
  meta('yearend:at', Date.now());
  return { rows: n, measured };
}
async function importStep() {
  const done = [];
  // the Year-End lists first and on their own: a weekly chart file that can't be reached doesn't hold them up
  let ye = null;
  if (!meta('yearend:at')) { try { const r = await importYearEnd(); ye = `Year-End Hot 100: ${r.rows.toLocaleString('en-CA')} songs, ${r.measured.toLocaleString('en-CA')} with Spotify's audio features`; } catch (e) { ye = 'Year-End Hot 100: ' + e.message; } }
  for (const id of Object.keys(CHARTS).filter(x => CHARTS[x].file)) { const r = await importChart(id); done.push(r.same ? `${CHARTS[id].name} unchanged` : `${CHARTS[id].name}: ${r.rows.toLocaleString('en-CA')} chart entries`); }
  if (ye) done.push(ye);
  if (done.some(x => !/unchanged/.test(x)) || !meta('summary')) { await summarize(); meta('summary', Date.now()); }
  return { done: true, note: done.join('; ') };
}

// ---- reading ----
const shape = r => r && ({ chart: r.chart, name: CHARTS[r.chart].name, title: r.title, artist: r.artist, peak: r.peak, peakWeek: r.peak_week, first: r.first_week, last: r.last_week, weeks: r.weeks });
// the Year-End Hot 100: a year's list (names as Billboard printed them on the weekly chart, where it matches), a song's
// years and its Spotify measures, an artist's year-end songs, and the averages by decade
const KEYS = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const feat = r => r && r.tempo != null ? { tempo: Math.round(r.tempo), key: r.key != null && r.key >= 0 ? KEYS[r.key] + (r.mode === 1 ? ' major' : r.mode === 0 ? ' minor' : '') : null,
  length: r.duration_ms ? Math.round(r.duration_ms / 1000) : null, energy: pct(r.energy), danceability: pct(r.danceability), valence: pct(r.valence), acousticness: pct(r.acousticness), spotify: r.sp_id || null } : null;
const pct = v => (v == null ? null : Math.round(v * 100));
const YE_ROW = `SELECT y.*, c.title AS c_title, c.artist AS c_artist FROM ch_yearend y LEFT JOIN ch_songs c ON c.chart = 'hot100' AND c.k = y.k`;
// the source lower-cases its names: Billboard's own spelling from the weekly chart where it matches, else Spotify's
// (without "- Single Version" and the like), else capitalised
const caps = s => String(s || '').replace(/(^|[\s(\-"/])([a-z])/g, (m, a, b) => a + b.toUpperCase());
const spTidy = s => s ? String(s).replace(/\s+-\s+(?:\d{4}\s+)?(?:single|album|radio|remaster|mono|stereo|re-?recorded|original|from|edit|live|version|digital).*$/i, '').replace(/\s+-\s+\d{4}$/, '').trim() : null;
const names = r => ({ title: r.c_title || spTidy(r.sp_title) || caps(r.title), artist: r.c_artist || r.sp_artist || caps(r.artist) });
function yearEnd(year) {
  const d = open(), y = Math.max(1960, Math.min(2017, parseInt(year, 10) || 2017));
  const list = d.prepare(YE_ROW + ' WHERE y.year = ? ORDER BY y.rank').all(y).map(r => ({ rank: r.rank, ...names(r), ...(feat(r) ? { features: feat(r) } : {}) }));
  const span = d.prepare('SELECT MIN(year) AS first, MAX(year) AS last FROM ch_yearend').get() || {};
  return { year: y, first: span.first || null, last: span.last || null, list };
}
function yearEndOf(artist, title) {
  const rows = open().prepare('SELECT * FROM ch_yearend WHERE k = ? ORDER BY year').all(songKey(artist, title));
  if (!rows.length) return null;
  return { years: rows.map(r => ({ year: r.year, rank: r.rank })), features: feat(rows.find(r => r.tempo != null)) };
}
function decades() {
  return open().prepare(`SELECT (year / 10) * 10 AS decade, COUNT(*) AS songs, COUNT(tempo) AS measured, ROUND(AVG(tempo)) AS tempo, ROUND(AVG(energy) * 100) AS energy,
      ROUND(AVG(danceability) * 100) AS danceability, ROUND(AVG(valence) * 100) AS valence, ROUND(AVG(acousticness) * 100) AS acousticness,
      ROUND(AVG(mode) * 100) AS major, ROUND(AVG(duration_ms) / 1000) AS length, ROUND(AVG(explicit) * 100) AS explicit
    FROM ch_yearend GROUP BY decade ORDER BY decade`).all();
}
// a song (Hot 100) or an album (Billboard 200)
// No exact match but the artist charted: the second try (lib/song-match.js) may already know which of their titles
// it is; if it hasn't been asked, the question is put aside for the background job (the page doesn't wait).
const SM = require('../lib/song-match');
function keyFor(chart, artist, title, queue = true) {
  const k = songKey(artist, title), d = open();
  if (d.prepare('SELECT 1 FROM ch_songs WHERE chart = ? AND k = ?').get(chart, k)) return k;
  const got = SM.get(chart, k); if (got) return got; if (got !== undefined || !queue) return k;
  const ak = artistKey(artist); if (!ak || !titleKey(title)) return k;
  const cands = d.prepare('SELECT k, title FROM ch_songs WHERE chart = ? AND ak = ? ORDER BY peak LIMIT 40').all(chart, ak);
  if (cands.length) SM.ask(chart, k, { artist: String(artist), title: String(title), candidates: cands.map(c => ({ k: c.k, title: c.title })) });
  return k;
}
function song(artist, title) { return open().prepare("SELECT * FROM ch_songs WHERE chart = 'hot100' AND k = ?").all(keyFor('hot100', artist, title)).map(shape)[0] || null; }
function canada(artist, title) { return open().prepare("SELECT * FROM ch_songs WHERE chart = 'rpm' AND k = ?").all(songKey(artist, title)).map(shape)[0] || null; }
function album(artist, title) { return open().prepare("SELECT * FROM ch_songs WHERE chart = 'bb200' AND k = ?").all(keyFor('bb200', artist, title)).map(shape)[0] || null; }
// everything an artist charted, best first
function artist(name) {
  const rows = open().prepare('SELECT * FROM ch_songs WHERE ak = ? ORDER BY peak, first_week').all(artistKey(name));
  const ye = open().prepare(YE_ROW + ' WHERE y.ak = ? ORDER BY y.rank, y.year').all(artistKey(name)).map(r => ({ year: r.year, rank: r.rank, title: names(r).title }));
  // every other chart Stereo keeps (UK, Spotify, NACC…), each with its own name, songs or albums best first (2026-12-09)
  const other = Object.keys(CHARTS).filter(c => !['hot100', 'bb200', 'rpm'].includes(c)).map(c => ({ chart: c, name: CHARTS[c].name, kind: CHARTS[c].kind, via: CHARTS[c].via || null, rows: rows.filter(r => r.chart === c).map(shape) })).filter(x => x.rows.length);
  return { songs: rows.filter(r => r.chart === 'hot100').map(shape), albums: rows.filter(r => r.chart === 'bb200').map(shape), canada: rows.filter(r => r.chart === 'rpm').map(shape), yearEnd: ye, other };
}
// a week's chart (the time machine): the chart dated on or just before the day asked for
function week(chart = 'hot100', day = null) {
  const d = open(), c = CHARTS[chart] ? chart : 'hot100';
  const w = (d.prepare('SELECT MAX(week) AS w FROM ch_entries WHERE chart = ? AND week <= ?').get(c, isoDay(day) || '9999-12-31') || {}).w;
  if (!w) return { chart: c, week: null, list: [] };
  return { chart: c, name: CHARTS[c].name, kind: CHARTS[c].kind || 'song', via: CHARTS[c].via || null, week: w, list: d.prepare('SELECT pos, title, artist, last, peak, weeks FROM ch_entries WHERE chart = ? AND week = ? ORDER BY pos').all(c, w) };
}
// many songs at once (KEXP lists, Radar, Your records): just the peaks
function peaks(items, chart = 'hot100') {
  const st = open().prepare('SELECT peak, peak_week, weeks FROM ch_songs WHERE chart = ? AND k = ?'), out = {};
  let asks = 0;   // a long list puts at most 50 questions aside at a time
  for (const it of (Array.isArray(items) ? items : []).slice(0, 1000)) { const r = st.get(chart, keyFor(chart, it.artist, it.title, asks++ < 50)); if (r) out[(it.artist + '|' + it.title).toLowerCase()] = { peak: r.peak, peakWeek: r.peak_week, weeks: r.weeks }; }
  return out;
}
// the songs already played (KEXP's and the stations' summaries, most played first) checked against the Hot 100 a few
// hundred at a time, so old plays get the second try too, not only the ones a page asks about (user, 2026-12-04:
// "should it clean up data we already have?"). Only songs whose artist charted are looked at; questions go to the
// song-match job, which asks once each.
function sweepStep() {
  const { DatabaseSync } = require('node:sqlite'), d = open();
  const charted = new Set(d.prepare("SELECT DISTINCT ak FROM ch_songs WHERE chart = 'hot100'").all().map(r => r.ak));
  if (!charted.size) return { again: 24 * 3600e3, note: 'no chart yet' };
  const srcs = [['kexp', path.join(DATA_DIR, 'kexp.db'), 'SELECT artist, song FROM kexp_songs ORDER BY plays DESC LIMIT 2000 OFFSET ?'],
    ['stations', path.join(DATA_DIR, 'stations.db'), 'SELECT MIN(artist) AS artist, MIN(song) AS song FROM st_songs GROUP BY k ORDER BY SUM(plays) DESC LIMIT 2000 OFFSET ?']];
  let asked = 0, more = false, pDone = 0, pTotal = 0;
  for (const [name, file, sql] of srcs) {
    if (!fs.existsSync(file)) continue;
    const at = +meta('sweep_' + name) || 0; let rows = [];
    let n = 0; try { const x = new DatabaseSync(file, { readOnly: true }); try { rows = x.prepare(sql).all(at); n = x.prepare(name === 'kexp' ? 'SELECT COUNT(*) AS n FROM kexp_songs' : 'SELECT COUNT(DISTINCT k) AS n FROM st_songs').get().n; } finally { x.close(); } } catch { continue; }
    pDone += Math.min(n, at + rows.length); pTotal += n;
    for (const r of rows) if (r.artist && r.song && charted.has(artistKey(r.artist)) && asked < 300) { keyFor('hot100', r.artist, r.song); asked++; }
    if (rows.length === 2000) { meta('sweep_' + name, String(at + 2000)); more = true; } else meta('sweep_' + name, '0');   // the end: next week, from the top (new songs only)
  }
  sched.progress('charts-sweep', { done: pDone, total: pTotal, unit: 'songs', what: `${asked} put aside for song matching this run` });
  return more ? { again: 3600e3, note: `${asked} songs checked` } : { again: 7 * 864e5, note: `${asked} songs checked, all caught up` };
}
function status() {
  const d = open(), c = {};
  for (const id of Object.keys(CHARTS)) { const r = d.prepare('SELECT COUNT(*) AS n, MIN(week) AS first, MAX(week) AS last FROM ch_entries WHERE chart = ?').get(id); c[id] = { name: CHARTS[id].name, entries: r.n, first: r.first, last: r.last, songs: (d.prepare('SELECT COUNT(*) AS n FROM ch_songs WHERE chart = ?').get(id) || {}).n || 0 }; }
  const ye = d.prepare('SELECT COUNT(*) AS n, COUNT(tempo) AS measured, MIN(year) AS first, MAX(year) AS last FROM ch_yearend').get();
  return { charts: c, yearEnd: ye, bytes: (() => { let b = 0; for (const f of [FILE, FILE + '-wal']) try { b += fs.statSync(f).size; } catch {} return b; })() };
}

if (process.env.CHARTS === '1' || (!process.env.CI && process.env.CHARTS !== '0')) {
  sched.add('charts-sweep', sweepStep, { label: 'Charts: matching songs already played (second try)', quiet: true, hours: [1, 7], every: 24 * 3600e3, first: 30 * 60e3, retry: 6 * 3600e3 });
  sched.add('charts', importStep, { label: 'Charts: Billboard Hot 100 and Billboard 200 (weekly, when they change)', heavy: true, quiet: true, every: 7 * 864e5, first: 15 * 60e3, retry: 6 * 3600e3 });
}
module.exports = { canada, sweepStep, yearEnd, yearEndOf, decades, importYearEnd, FILE, open, importStep, summarize, song, album, artist, week, peaks, status, CHARTS };
