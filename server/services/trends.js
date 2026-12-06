'use strict';
/* Trends (user, 2026-11-30): fixed views on real numbers, each saying where its numbers come from (no AI text):
     sleepers        songs KEXP has played steadily for years that never made the Billboard Hot 100;
     afterlife       Hot 100 top-10 hits from before 2000 that KEXP or your other stations still play (last two years);
     forgotten #1s   Hot 100 number ones that none of your stations has played in the last two years;
     early ears      songs KEXP played before they first charted, and who played them first;
     lifespans       how long Hot 100 hits lasted, decade by decade;
     your shelf      which of your records made the Billboard 200, and the years your shelf comes from.
   Canada vs US waits for the RPM charts.
   A weekly job (quiet) counts KEXP's plays per song (on KEXP's slow reader) and the last two years of the station
   histories per song (on a reader thread of its own), keys them with the shared song matcher into charts.db
   (tr_kexp, tr_radio), then works out the lists on a reader thread and keeps them in ch_meta 'trends'. */
const path = require('path');
const sched = require('../lib/scheduler');
const SK = require('../lib/songkey');
const { tick } = require('../lib/stream-text');
const CH = () => require('./charts');
const K = () => require('./kexp-log');

// one query on a database file, on a thread of its own (closed afterwards)
function readOnce(file, sql, params = []) {
  const { Worker } = require('worker_threads');
  return new Promise((ok, no) => {
    const w = new Worker(path.join(__dirname, '..', 'lib', 'sql-reader.js'), { workerData: { file, cacheMB: 16, mmapMB: 128 } });
    w.once('message', m => { w.terminate(); m.error ? no(new Error(m.error)) : ok(m.rows); });
    w.once('error', e => { w.terminate(); no(e); });
    w.postMessage({ id: 1, sql, params });
  });
}
const TWO_YEARS = () => Math.floor(Date.now() / 1000) - 2 * 365 * 86400;
function tables(d) {
  d.exec(`CREATE TABLE IF NOT EXISTS tr_kexp (k TEXT PRIMARY KEY, artist TEXT, song TEXT, plays INTEGER, first INTEGER, last INTEGER, recent INTEGER) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS tr_radio (k TEXT PRIMARY KEY, artist TEXT, song TEXT, plays INTEGER, stations INTEGER) WITHOUT ROWID;`);
}
// rows → a table, keyed by songKey (spellings of one song added together), in batches with a pause between them
async function fill(d, table, rows, merge, cols) {
  const m = new Map();
  for (const r of rows) { const k = SK.songKey(r.a, r.s); if (!k || k.startsWith('|') || k.endsWith('|')) continue; const c = m.get(k); m.set(k, c ? merge(c, r) : { ...r }); }
  d.exec(`DELETE FROM ${table}`);
  const ins = d.prepare(`INSERT INTO ${table} VALUES (${cols.map(() => '?').join(', ')})`), all = [...m];
  for (let i = 0; i < all.length; i += 2000) {
    d.exec('BEGIN'); try { for (const [k, r] of all.slice(i, i + 2000)) ins.run(k, ...cols.slice(1).map(c => r[c] ?? null)); d.exec('COMMIT'); } catch (e) { d.exec('ROLLBACK'); throw e; }
    await tick();
  }
  return m.size;
}
async function build() {
  const ch = CH(), d = ch.open(); tables(d);
  let kexp = 0, radio = 0;
  if (K().isOn()) {
    // on a thread of its own, keyed there; only songs the lists can use come back (2026-12-01)
    const charted = d.prepare("SELECT k FROM ch_songs WHERE chart = 'hot100'").all().map(r => r.k);
    const rows = await new Promise((ok, no) => { const { Worker } = require('worker_threads');
      const w = new Worker(path.join(__dirname, '..', 'lib', 'kexp-songs-worker.js'), { workerData: { file: K().FILE, since: TWO_YEARS(), charted, summary: K().songsReady() } });
      w.once('message', m => { w.terminate(); m.error ? no(new Error(m.error)) : ok(m.rows); }); w.once('error', no); });
    kexp = await fill(d, 'tr_kexp', rows, (c, r) => ({ ...c, plays: c.plays + r.plays, first: Math.min(c.first, r.first), last: Math.max(c.last, r.last), recent: c.recent + r.recent }),
      ['k', 'a', 's', 'plays', 'first', 'last', 'recent']);
  }
  try {
    const ST = require('./stations');
    // the song summary (stations.js st_songs, by month) when it's built; otherwise two years of plays, grouped
    const rows = ST.songsReady()
      ? await readOnce(ST.FILE, `SELECT MIN(artist) AS a, MIN(song) AS s, SUM(plays) AS plays, COUNT(DISTINCT station) AS stations FROM st_songs WHERE month >= ? GROUP BY k`, [new Date(TWO_YEARS() * 1000).toISOString().slice(0, 7)])
      : await readOnce(ST.FILE, `SELECT MIN(artist) AS a, MIN(song) AS s, COUNT(*) AS plays, COUNT(DISTINCT station) AS stations FROM st_plays
      WHERE at >= ? AND artist IS NOT NULL AND song IS NOT NULL GROUP BY artist COLLATE NOCASE, song COLLATE NOCASE`, [TWO_YEARS()]);
    radio = await fill(d, 'tr_radio', rows, (c, r) => ({ ...c, plays: c.plays + r.plays, stations: Math.max(c.stations, r.stations) }), ['k', 'a', 's', 'plays', 'stations']);
  } catch (e) { if (!/no such table/.test(e.message)) throw e; }
  const v = await lists();
  try { if (K().isOn()) v.ears = await earlyEars(); } catch (e) { console.error('trends: early ears:', e.message); }
  d.prepare("INSERT INTO ch_meta (k, v) VALUES ('trends', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").run(JSON.stringify({ at: Date.now(), kexpSongs: kexp, radioSongs: radio, ...v }));
  return { done: true, note: `Trends: ${kexp.toLocaleString('en-CA')} KEXP songs, ${radio.toLocaleString('en-CA')} from your stations, matched to the charts` };
}
const day = t => new Date(t * 1000).toISOString().slice(0, 10);
// Early ears (2026-12-05, backlog 18): for every artist who made the Hot 100 or RPM's chart, the KEXP DJs who played
// them before they first charted (at least a month before), and who played them first. A leaderboard of DJs by how
// many artists they were early on, with how far ahead and a few examples. Plays and dates only; nothing judged.
async function earlyEars() {
  const d = CH().open(), charted = new Map();
  for (const r of d.prepare("SELECT ak, MIN(first_week) AS fw, MIN(peak) AS peak, MIN(artist) AS artist FROM ch_songs WHERE chart IN ('hot100', 'rpm') AND ak IS NOT NULL AND ak != '' GROUP BY ak").all()) charted.set(r.ak, r);
  let artists = await K().query('SELECT artist, first_at FROM kexp_artists WHERE first_at IS NOT NULL', []);
  if (!artists.length) artists = await K().query('SELECT MIN(artist) AS artist, MIN(airdate) AS first_at FROM kexp_plays WHERE artist IS NOT NULL GROUP BY artist COLLATE NOCASE', []);   // before the artist summary is built
  const byAk = new Map();     // one artist however KEXP spelled them ("Florence + the Machine", "Florence and the Machine")
  for (const a of artists) {
    const ak = SK.artistKey(a.artist), c = charted.get(ak); if (!c) continue;
    const when = Math.floor(Date.parse(c.fw + 'T00:00:00Z') / 1000);
    if (a.first_at >= when - 30 * 86400) continue;
    const x = byAk.get(ak) || { names: [], chartArtist: c.artist, fw: c.fw, when, peak: c.peak }; byAk.set(ak, x); x.names.push(a.artist);
  }
  const todo = [...byAk.values()];
  const djs = new Map(), names = h => String(h || '').split(/\s*(?:,|&|\band\b)\s*/i).map(x => x.trim()).filter(x => x && x.length < 60);
  let i = 0;
  for (const t of todo.slice(0, +process.env.EARS_MAX || 4000)) {
    const rows = []; for (const name of t.names.slice(0, 5)) rows.push(...await K().query(`SELECT s.hosts AS hosts, MIN(p.airdate) AS first, COUNT(*) AS n FROM kexp_plays p JOIN kexp_shows s ON s.id = p.show_id
      WHERE p.artist = ? COLLATE NOCASE AND p.airdate < ? GROUP BY s.hosts`, [name, t.when - 30 * 86400]));
    t.artist = t.names[0];
    if (!rows.length) continue;
    const firstRow = rows.reduce((a, b) => (b.first < a.first ? b : a));
    const per = new Map();
    for (const r of rows) for (const n of names(r.hosts)) { const x = per.get(n) || { first: r.first, n: 0 }; per.set(n, x); x.n += r.n; if (r.first < x.first) x.first = r.first; }
    const firsts = new Set(names(firstRow.hosts));
    for (const [n, x] of per) {
      const e = djs.get(n) || { dj: n, artists: 0, first: 0, plays: 0, leads: [], examples: [] }; djs.set(n, e);
      e.artists++; e.plays += x.n; if (firsts.has(n)) e.first++;
      const lead = Math.round((t.when - x.first) / 86400); e.leads.push(lead);
      e.examples.push({ artist: t.artist, firstPlay: day(x.first), charted: t.fw, peak: t.peak, lead, first: firsts.has(n) });
    }
    if (++i % 200 === 0) await tick();
  }
  const med = l => { const s = l.slice().sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };
  return [...djs.values()].filter(e => e.artists >= 2).sort((a, b) => b.artists - a.artists || b.first - a.first).slice(0, 40)
    .map(e => ({ dj: e.dj, artists: e.artists, first: e.first, plays: e.plays, medianLead: med(e.leads),
      examples: e.examples.sort((a, b) => (b.first - a.first) || (a.peak - b.peak) || (b.lead - a.lead)).slice(0, 12) }));
}
async function lists() {
  const F = CH().FILE, q = (sql, p) => readOnce(F, sql, p);
  const sleepers = await q(`SELECT t.artist, t.song, t.plays, t.first, t.last, t.recent FROM tr_kexp t
      WHERE t.plays >= 12 AND t.last - t.first >= 8 * 365 * 86400 AND NOT EXISTS (SELECT 1 FROM ch_songs c WHERE c.chart = 'hot100' AND c.k = t.k)
      ORDER BY t.plays DESC LIMIT 150`);
  const afterlife = await q(`SELECT c.title, c.artist, c.peak, c.peak_week, c.first_week, c.weeks, COALESCE(t.recent, 0) AS kexp, COALESCE(r.plays, 0) AS radio, COALESCE(r.stations, 0) AS stations
      FROM ch_songs c LEFT JOIN tr_kexp t ON t.k = c.k LEFT JOIN tr_radio r ON r.k = c.k
      WHERE c.chart = 'hot100' AND c.peak <= 10 AND c.first_week < '2000' AND (COALESCE(t.recent, 0) > 0 OR r.k IS NOT NULL)
      ORDER BY COALESCE(t.recent, 0) + COALESCE(r.plays, 0) DESC LIMIT 120`);
  const forgotten = await q(`SELECT c.title, c.artist, c.peak_week, c.first_week, c.weeks, COALESCE(t.plays, 0) AS kexpEver FROM ch_songs c LEFT JOIN tr_kexp t ON t.k = c.k LEFT JOIN tr_radio r ON r.k = c.k
      WHERE c.chart = 'hot100' AND c.peak = 1 AND COALESCE(t.recent, 0) = 0 AND r.k IS NULL ORDER BY c.weeks DESC, c.first_week LIMIT 120`);
  const early = await q(`SELECT c.title, c.artist, c.peak, c.peak_week, c.first_week, t.first AS kexpFirst, t.plays, t.artist AS kArtist, t.song AS kSong
      FROM ch_songs c JOIN tr_kexp t ON t.k = c.k WHERE c.chart = 'hot100' AND t.first < CAST(strftime('%s', c.first_week) AS INTEGER) - 14 * 86400
      ORDER BY CAST(strftime('%s', c.first_week) AS INTEGER) - t.first DESC LIMIT 150`);
  const lifespans = await q(`SELECT substr(first_week, 1, 3) || '0s' AS decade, COUNT(*) AS songs, ROUND(AVG(weeks), 1) AS avgWeeks, MAX(weeks) AS longest, SUM(peak = 1) AS numberOnes,
      ROUND(AVG(CASE WHEN peak = 1 THEN weeks END), 1) AS avgWeeksNumberOne, ROUND(AVG(CASE WHEN peak <= 10 THEN weeks END), 1) AS avgWeeksTop10 FROM ch_songs WHERE chart = 'hot100' GROUP BY decade ORDER BY decade`);
  const longest = await q(`SELECT substr(first_week, 1, 3) || '0s' AS decade, title, artist, weeks, peak FROM ch_songs c WHERE chart = 'hot100' AND weeks = (SELECT MAX(weeks) FROM ch_songs x WHERE x.chart = 'hot100' AND substr(x.first_week, 1, 3) = substr(c.first_week, 1, 3)) ORDER BY decade`);
  return { sleepers: sleepers.map(r => ({ ...r, first: day(r.first), last: day(r.last) })), afterlife, forgotten, early: early.map(r => ({ ...r, kexpFirst: day(r.kexpFirst) })), lifespans, longest };
}
// your shelf against the Billboard 200 (worked out when asked: your collection changes)
async function shelf() {
  const D = await import(require('url').pathToFileURL(path.join(__dirname, 'radar', 'lib', 'discogs.mjs')).href);
  require('./radar'); const x = D.discogsData(); if (!x) return { none: true };
  const recs = x.collection.map(r => ({ ...r, album: CH().album(String(r.artist).split(/,\s*/)[0], r.title) }));
  const charted = recs.filter(r => r.album).map(r => ({ artist: r.artist, title: r.title, year: r.year, cover: r.thumb || r.cover, peak: r.album.peak, peakWeek: r.album.peakWeek, weeks: r.album.weeks })).sort((a, b) => a.peak - b.peak || b.weeks - a.weeks);
  const years = {}; for (const r of recs) if (r.year) years[r.year] = (years[r.year] || 0) + 1;
  const decades = {}; for (const [y, n] of Object.entries(years)) { const dk = Math.floor(+y / 10) * 10 + 's'; decades[dk] = (decades[dk] || 0) + n; }
  const peakYear = Object.entries(years).sort((a, b) => b[1] - a[1])[0] || null;
  return { records: recs.length, charted, numberOnes: charted.filter(r => r.peak === 1).length, top10: charted.filter(r => r.peak <= 10).length, peakYear: peakYear && { year: +peakYear[0], records: peakYear[1] }, decades };
}
function kept() { try { const r = CH().open().prepare("SELECT v FROM ch_meta WHERE k = 'trends'").get(); return r ? JSON.parse(r.v) : null; } catch { return null; } }
// who played it first on KEXP (for "early ears"; when you open one)
async function firstBy(artist, song, at) {
  const r = (await K().query(`SELECT p.airdate AS t, s.hosts AS hosts, s.program AS program FROM kexp_plays p LEFT JOIN kexp_shows s ON s.id = p.show_id WHERE p.artist = ? COLLATE NOCASE AND p.song = ? COLLATE NOCASE ORDER BY p.airdate LIMIT 1`, [artist, song]))[0];
  return r ? { at: new Date(r.t * 1000).toISOString(), hosts: r.hosts || null, program: r.program || null } : null;
}

if (process.env.TRENDS === '1' || (!process.env.CI && process.env.TRENDS !== '0')) {
  sched.add('trends', build, { label: 'Trends: KEXP, your stations and the charts, matched', heavy: true, quiet: true, hours: [1, 7], every: 7 * 864e5, first: 60 * 60e3, retry: 6 * 3600e3 });
}
// Canada vs US (2026-12-05, once RPM is being read from the scans): songs big on RPM's Top Singles that did little or
// nothing on the Hot 100, and US hits that only scraped into RPM's chart. Straight from charts.db, so it grows as more
// RPM pages are read; "never on the Hot 100" is safe to say (that archive is complete), "never in Canada" isn't yet.
function canada() {
  const d = CH().open();
  const cov = d.prepare("SELECT MIN(week) AS first, MAX(week) AS last, COUNT(DISTINCT week) AS weeks FROM ch_entries WHERE chart = 'rpm'").get() || {};
  if (!cov.weeks) return { weeks: 0 };
  const here = d.prepare(`SELECT c.title, c.artist, c.peak, c.peak_week, c.weeks, u.peak AS us_peak, u.peak_week AS us_week FROM ch_songs c LEFT JOIN ch_songs u ON u.chart = 'hot100' AND u.k = c.k
    WHERE c.chart = 'rpm' AND c.peak <= 10 AND (u.peak IS NULL OR u.peak > 40) ORDER BY c.peak, c.weeks DESC LIMIT 150`).all();
  const there = d.prepare(`SELECT u.title, u.artist, u.peak AS us_peak, u.peak_week AS us_week, c.peak, c.peak_week, c.weeks FROM ch_songs u JOIN ch_songs c ON c.chart = 'rpm' AND c.k = u.k
    WHERE u.chart = 'hot100' AND u.peak <= 5 AND c.peak > 30 ORDER BY c.peak DESC LIMIT 100`).all();
  const both = d.prepare(`SELECT COUNT(*) AS n FROM ch_songs c JOIN ch_songs u ON u.chart = 'hot100' AND u.k = c.k WHERE c.chart = 'rpm' AND c.peak = 1 AND u.peak = 1`).get().n;
  const ones = d.prepare("SELECT COUNT(*) AS n FROM ch_songs WHERE chart = 'rpm' AND peak = 1").get().n;
  return { ...cov, here, there, ones, both };
}
module.exports = { build, kept, shelf, firstBy, lists, canada };
