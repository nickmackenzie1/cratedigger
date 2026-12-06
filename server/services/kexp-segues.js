'use strict';
/* KEXP segues (user, 2026-11-30: "DJ-approved segues… can we figure out the most popular ones too? the most blended in,
   and sets"): songs KEXP DJs played back to back, from the plays in kexp.db.
   Two plays are a segue when they're next to each other in airdate order, in the same show (or both without one), and
   the second started within 12 minutes of the first (airbreaks aren't saved, so a long gap means talk or a break).
   - pairs: every segue done at least twice, how often, by how many DJs, and the first time (with that show's DJ);
   - sets: three or four songs played in the same order at least twice.
   Kept in tables (kexp_seg, kexp_seg_occ; see below): a full pass on KEXP's slow reader the first time and monthly, and
   each night in between only the new plays. The lists are kept in kexp_kept as 'segues' so the page opens at once. Matching is by artist and song, ignoring case and spaces. */
const K = require('./kexp-log');
const sched = require('../lib/scheduler');
const { tick } = require('../lib/stream-text');

const GAP = +process.env.KEXP_SEGUE_GAP || 720;
const key = (c) => `lower(trim(${c}.artist)) || '|' || lower(trim(${c}.song))`;
// a pass over the plays in airdate order, with the n plays before each one
function sql(n) {
  const lag = (i) => `LAG(k, ${i}) OVER w AS k${i}, LAG(artist, ${i}) OVER w AS a${i}, LAG(song, ${i}) OVER w AS s${i}, LAG(at, ${i}) OVER w AS t${i}, LAG(show, ${i}) OVER w AS sh${i}`;
  const lags = Array.from({ length: n }, (_, i) => lag(i + 1)).join(', ');
  // link i: play i (older) → play i-1 (newer); play 0 is the newest
  const linked = Array.from({ length: n }, (_, i) => { const a = i + 1, b = i === 0 ? '' : String(i); const kb = b ? 'k' + b : 'k', tb = b ? 't' + b : 'at', shb = b ? 'sh' + b : 'show';
    return `sh${a} IS ${shb} AND ${tb} - t${a} BETWEEN 20 AND ${GAP} AND k${a} != ${kb}`; }).join(' AND ');
  const keys = Array.from({ length: n }, (_, i) => 'k' + (n - i)).concat('k');
  const cols = Array.from({ length: n }, (_, i) => `MIN(a${n - i}) AS a${n - i}, MIN(s${n - i}) AS s${n - i}`).join(', ');
  return `WITH p AS (SELECT p.airdate AS at, p.artist AS artist, p.song AS song, ${key('p')} AS k, p.show_id AS show, sh.hosts AS hosts FROM kexp_plays p LEFT JOIN kexp_shows sh ON sh.id = p.show_id
        WHERE p.artist IS NOT NULL AND p.artist != '' AND p.song IS NOT NULL AND p.song != ''),
      q AS (SELECT at, artist, song, k, show, hosts, ${lags} FROM p WINDOW w AS (ORDER BY at))
    SELECT ${keys.join(' || \'>\' || ')} AS id, ${cols}, MIN(artist) AS a0, MIN(song) AS s0, COUNT(*) AS n, COUNT(DISTINCT show) AS shows, COUNT(DISTINCT hosts) AS djs,
      COUNT(DISTINCT strftime('%Y', at, 'unixepoch')) AS years, MIN(t${n}) AS first, MAX(at) AS last
    FROM q WHERE ${linked} GROUP BY ${keys.join(', ')} HAVING n >= 2 ORDER BY n DESC, first LIMIT ?`;
}
const songsOf = (r, n) => Array.from({ length: n + 1 }, (_, i) => n - i).map(i => ({ artist: r['a' + i], song: r['s' + i] }));
// who played a pair, and when: every time it happened (on the reader thread; the artist index finds the first song)
async function occurrences(a1, s1, a2, s2, limit = 200) {
  const rows = await K.query(`SELECT p.airdate AS at, sh.hosts AS hosts, sh.program AS program FROM kexp_plays p LEFT JOIN kexp_shows sh ON sh.id = p.show_id
    WHERE p.artist = ? COLLATE NOCASE AND p.song = ? COLLATE NOCASE
      AND EXISTS (SELECT 1 FROM kexp_plays q WHERE q.airdate = (SELECT MIN(r.airdate) FROM kexp_plays r WHERE r.airdate > p.airdate) AND q.airdate - p.airdate BETWEEN 20 AND ${GAP}
        AND q.artist = ? COLLATE NOCASE AND q.song = ? COLLATE NOCASE)
    ORDER BY p.airdate LIMIT ?`, [a1, s1, a2, s2, Math.max(1, Math.min(500, +limit || 200))]);
  return rows.map(r => ({ at: new Date(r.at * 1000).toISOString(), hosts: r.hosts || null, program: r.program || null }));
}
// ---- kept as tables since 2026-12-02 (user: "KEXP backfill is done"): with the whole history in, plays only arrive at
// the new end, so the segues can be kept up to date from the new plays alone instead of a pass over everything.
//   kexp_seg      every run of 2, 3 or 4 songs done at least twice (id = the songs' keys joined by '>', oldest first)
//   kexp_seg_occ  each time it was done: when (its first song), the show, its DJs and program
// A full pass (on the slow reader) fills them the first time and then once a month, to pick up show names that arrived
// later; every night in between, plays older than SETTLE (their shows named by then) past seg_upto are added: each
// run ending in a new play is added to if it's known, or looked up in the history (the artist index) if it isn't, and
// kept once it has been done twice.
const SETTLE = process.env.KEXP_SEGUE_SETTLE != null ? +process.env.KEXP_SEGUE_SETTLE : 2 * 86400;
const FULL_EVERY = 30 * 864e5;
const LEN = [1, 2, 3];   // links: pairs, threes, fours
const kOf = (a, s) => (String(a).replace(/^ +| +$/g, '') + '|' + String(s).replace(/^ +| +$/g, '')).replace(/[A-Z]/g, c => c.toLowerCase());   // = lower(trim()) in SQLite
function tables(d) {
  d.exec(`CREATE TABLE IF NOT EXISTS kexp_seg (id TEXT PRIMARY KEY, len INTEGER NOT NULL, songs TEXT NOT NULL) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS kexp_seg_occ (id TEXT NOT NULL, at INTEGER NOT NULL, last INTEGER, show INTEGER, hosts TEXT, program TEXT, PRIMARY KEY (id, at)) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS kexp_seg_sum (id TEXT PRIMARY KEY, len INTEGER NOT NULL, songs TEXT NOT NULL, n INTEGER, shows INTEGER, djs INTEGER, years INTEGER, first INTEGER, last INTEGER, firstBy TEXT, firstShow TEXT) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS kexp_seg_sum_n ON kexp_seg_sum(len, n);`);
}
const meta = (k, v) => { const d = K.open(); if (v === undefined) return (d.prepare('SELECT v FROM kexp_meta WHERE k = ?').get(k) || {}).v; d.prepare('INSERT OR REPLACE INTO kexp_meta (k, v) VALUES (?, ?)').run(k, String(v)); };
// the full pass: every repeated run with each time it was done
function occSql(n) {
  const lag = (i) => `LAG(k, ${i}) OVER w AS k${i}, LAG(artist, ${i}) OVER w AS a${i}, LAG(song, ${i}) OVER w AS s${i}, LAG(at, ${i}) OVER w AS t${i}, LAG(show, ${i}) OVER w AS sh${i}`;
  const lags = Array.from({ length: n }, (_, i) => lag(i + 1)).join(', ');
  const linked = Array.from({ length: n }, (_, i) => { const a = i + 1, b = i === 0 ? '' : String(i); const kb = b ? 'k' + b : 'k', tb = b ? 't' + b : 'at', shb = b ? 'sh' + b : 'show';
    return `sh${a} IS ${shb} AND ${tb} - t${a} BETWEEN 20 AND ${GAP} AND k${a} != ${kb}`; }).join(' AND ');
  const keys = Array.from({ length: n }, (_, i) => 'k' + (n - i)).concat('k');
  const names = Array.from({ length: n }, (_, i) => `a${n - i}, s${n - i}`).join(', ');
  return `WITH p AS (SELECT p.airdate AS at, p.artist AS artist, p.song AS song, ${key('p')} AS k, p.show_id AS show, sh.hosts AS hosts, sh.program AS program FROM kexp_plays p LEFT JOIN kexp_shows sh ON sh.id = p.show_id
        WHERE p.artist IS NOT NULL AND p.artist != '' AND p.song IS NOT NULL AND p.song != '' AND p.airdate <= ?),
      q AS (SELECT at, artist, song, k, show, hosts, program, ${lags} FROM p WINDOW w AS (ORDER BY at)),
      c AS MATERIALIZED (SELECT ${keys.join(" || '>' || ")} AS id, ${names}, artist AS a0, song AS s0, t${n} AS at, at AS last, show, hosts, program FROM q WHERE ${linked})
    SELECT * FROM c WHERE id IN (SELECT id FROM c GROUP BY id HAVING COUNT(*) >= 2)`;
}
const songsAt = (r, n) => Array.from({ length: n + 1 }, (_, i) => n - i).map(i => ({ artist: r['a' + i], song: r['s' + i] }));
// 2026-12-02: the first version pulled every repeated run into the background process's memory and sorted in RAM
// (temp_store=MEMORY); on the NAS (1.75 GB) the first night's pass used so much memory the whole NAS stopped
// answering. Now it's all SQL on a thread of its own: the linked runs go to a temporary table on disk, the repeated ones
// are copied across, and nothing large ever comes into JavaScript.
function fullPass() {
  const upto = Math.floor(Date.now() / 1000) - SETTLE, d = K.open(); tables(d);
  const sql = ['PRAGMA temp_store = FILE', 'PRAGMA cache_size = -8192', 'BEGIN', 'DELETE FROM kexp_seg', 'DELETE FROM kexp_seg_occ'];
  for (const n of LEN) {
    const pos = Array.from({ length: n }, (_, i) => n - i);
    const names = pos.map(i => `json_object('artist', MIN(a${i}), 'song', MIN(s${i}))`).concat(`json_object('artist', MIN(a0), 'song', MIN(s0))`).join(', ');
    sql.push('DROP TABLE IF EXISTS temp.seg_c',
      `CREATE TEMP TABLE seg_c AS ${occSql(n).replace('p.airdate <= ?', 'p.airdate <= ' + upto).replace(/\n\s*SELECT \* FROM c WHERE id IN \(SELECT id FROM c GROUP BY id HAVING COUNT\(\*\) >= 2\)\s*$/, ' SELECT * FROM c')}`,
      'CREATE INDEX temp.seg_c_id ON seg_c(id)',
      `INSERT INTO kexp_seg (id, len, songs) SELECT id, ${n + 1}, json_array(${names}) FROM seg_c GROUP BY id HAVING COUNT(*) >= 2`,
      'INSERT OR IGNORE INTO kexp_seg_occ (id, at, last, show, hosts, program) SELECT c.id, c.at, c.last, c.show, c.hosts, c.program FROM seg_c c JOIN kexp_seg s ON s.id = c.id',
      'DROP TABLE temp.seg_c');
  }
  sql.push(`INSERT OR REPLACE INTO kexp_meta (k, v) VALUES ('seg_upto', '${upto}'), ('seg_full', '${Date.now()}')`, 'COMMIT');
  const { Worker } = require('worker_threads');
  return new Promise((ok, no) => {
    const w = new Worker(require('path').join(__dirname, '..', 'lib', 'sql-job.js'), { workerData: { file: K.FILE, sql } });
    w.once('message', m => { w.terminate(); if (m.error) return no(new Error(m.error));
      const c = d.prepare('SELECT (SELECT COUNT(*) FROM kexp_seg) AS runs, (SELECT COUNT(*) FROM kexp_seg_occ) AS times').get(); ok(c); });
    w.once('error', e => { w.terminate(); no(e); });
  });
}
// the nightly step: runs ending in the plays that arrived since the last time
const PLAY = `SELECT p.airdate AS at, p.artist, p.song, p.show_id AS show, sh.hosts, sh.program FROM kexp_plays p LEFT JOIN kexp_shows sh ON sh.id = p.show_id
  WHERE p.artist IS NOT NULL AND p.artist != '' AND p.song IS NOT NULL AND p.song != ''`;
// the names shown: the first spelling alphabetically, position by position (as the full pass does)
const names = r => r.run.map(p => ({ artist: p.artist, song: p.song }));
const minNames = lists => lists.reduce((m, l) => m.map((x, i) => ({ artist: x.artist < l[i].artist ? x.artist : l[i].artist, song: x.song < l[i].song ? x.song : l[i].song })));
const links = (a, b) => (a.show ?? null) === (b.show ?? null) && b.at - a.at >= 20 && b.at - a.at <= GAP && kOf(a.artist, a.song) !== kOf(b.artist, b.song);
// the run of n+1 plays ending at `end`, given the plays just before it (newest first), or null
function runOf(end, before, n) {
  const run = [end];
  for (let i = 0; i < n; i++) { const p = before[i]; if (!p || !links(p, run[0])) return null; run.unshift(p); }
  return { id: run.map(p => kOf(p.artist, p.song)).join('>'), run };
}
async function newPlays() {
  const d = K.open(); tables(d);
  const from = +meta('seg_upto'), upto = Math.floor(Date.now() / 1000) - SETTLE;
  if (!(upto > from)) return { added: 0 };
  const fresh = d.prepare(PLAY + ' AND p.airdate > ? AND p.airdate <= ? ORDER BY p.airdate').all(from, upto);
  const prev = d.prepare(PLAY + ' AND p.airdate < ? ORDER BY p.airdate DESC LIMIT 3'), has = d.prepare('SELECT songs FROM kexp_seg WHERE id = ?'), setNames = d.prepare('UPDATE kexp_seg SET songs = ? WHERE id = ?');
  const same = d.prepare(PLAY + ' AND p.artist = ? COLLATE NOCASE AND p.song = ? COLLATE NOCASE AND p.airdate < ? ORDER BY p.airdate');
  const addSeg = d.prepare('INSERT OR IGNORE INTO kexp_seg (id, len, songs) VALUES (?, ?, ?)'), addOcc = d.prepare('INSERT OR IGNORE INTO kexp_seg_occ (id, at, last, show, hosts, program) VALUES (?, ?, ?, ?, ?, ?)');
  const occOf = r => [r.id, r.run[0].at, r.run[r.run.length - 1].at, r.run[0].show ?? null, r.run[0].hosts ?? null, r.run[0].program ?? null];
  let added = 0, found = 0;
  for (let i = 0; i < fresh.length; i++) {
    const end = fresh[i], before = prev.all(end.at);
    let earlier = null;   // the same song's earlier plays, each with the plays before it (looked up once, when needed)
    d.exec('BEGIN');
    try {
      for (const n of LEN) {
        const r = runOf(end, before, n); if (!r) continue;
        const known = has.get(r.id);
        if (known) { addOcc.run(...occOf(r)); const m = minNames([JSON.parse(known.songs), names(r)]); if (JSON.stringify(m) !== known.songs) setNames.run(JSON.stringify(m), r.id); added++; continue; }
        if (!earlier) earlier = same.all(end.artist.replace(/^ +| +$/g, ''), end.song.replace(/^ +| +$/g, ''), end.at).filter(p => kOf(p.artist, p.song) === kOf(end.artist, end.song)).map(p => ({ p, before: prev.all(p.at) }));
        const past = earlier.map(e => runOf(e.p, e.before, n)).filter(x => x && x.id === r.id);
        if (!past.length) continue;
        addSeg.run(r.id, n + 1, JSON.stringify(minNames([...past, r].map(names))));
        for (const x of [...past, r]) addOcc.run(...occOf(x));
        found++; added++;
      }
      if (i === fresh.length - 1 || i % 200 === 199) meta('seg_upto', end.at);
      d.exec('COMMIT');
    } catch (e) { try { d.exec('ROLLBACK'); } catch {} throw e; }
    if (i % 50 === 49) await tick();
  }
  meta('seg_upto', upto);
  return { added, found };
}
// every run with its counts (user, 2026-12-05: "I need the segues and sets all processed for the whole KEXP dataset"):
// it used to keep only the top 3,000 pairs and 600 sets for the page; now every pair and set done more than once is
// kept in kexp_seg_sum (worked out on a thread of its own), and the page, chains and the long way round use all of them.
function summarize() {
  const sql = ['PRAGMA temp_store = FILE', 'BEGIN', 'DELETE FROM kexp_seg_sum',
    `INSERT INTO kexp_seg_sum (id, len, songs, n, shows, djs, years, first, last, firstBy, firstShow)
      SELECT s.id, s.len, s.songs, COUNT(*), COUNT(DISTINCT o.show), COUNT(DISTINCT o.hosts), COUNT(DISTINCT strftime('%Y', o.at, 'unixepoch')), MIN(o.at), MAX(o.last),
        (SELECT x.hosts FROM kexp_seg_occ x WHERE x.id = s.id ORDER BY x.at LIMIT 1), (SELECT x.program FROM kexp_seg_occ x WHERE x.id = s.id ORDER BY x.at LIMIT 1)
      FROM kexp_seg s JOIN kexp_seg_occ o ON o.id = s.id GROUP BY s.id HAVING COUNT(*) >= 2`, 'COMMIT'];
  const { Worker } = require('worker_threads');
  return new Promise((ok, no) => {
    const w = new Worker(require('path').join(__dirname, '..', 'lib', 'sql-job.js'), { workerData: { file: K.FILE, sql } });
    w.once('message', m => { w.terminate(); m.error ? no(new Error(m.error)) : ok(); }); w.once('error', e => { w.terminate(); no(e); });
  });
}
const shape = r => ({ songs: JSON.parse(r.songs), n: r.n, shows: r.shows, djs: r.djs, years: r.years, first: new Date(r.first * 1000).toISOString(), last: new Date(r.last * 1000).toISOString() });
function fromRows(rows) {
  const P = rows.filter(r => r.len === 2).map(r => ({ ...shape(r), ...(r.firstBy ? { firstBy: r.firstBy } : {}), ...(r.firstShow ? { firstShow: r.firstShow } : {}) }));
  const fours = rows.filter(r => r.len === 4).map(shape), threes = rows.filter(r => r.len === 3).map(shape);
  // a run of three that's part of a repeated run of four shows once, as the four
  const inFour = new Set();
  for (const f of fours) for (let i = 0; i < 2; i++) inFour.add(f.songs.slice(i, i + 3).map(x => (x.artist + '|' + x.song).toLowerCase()).join('>') + '#' + f.n);
  const T = threes.filter(t => !inFour.has(t.songs.map(x => (x.artist + '|' + x.song).toLowerCase()).join('>') + '#' + t.n));
  return { pairs: P, sets: [...fours, ...T].sort((a, b) => b.n - a.n || b.songs.length - a.songs.length) };
}
const SUM_SQL = 'SELECT len, songs, n, shows, djs, years, first, last, firstBy, firstShow FROM kexp_seg_sum ORDER BY n DESC, first';
async function lists() { await summarize(); return fromRows(await K.slowQuery(SUM_SQL, [])); }
// the job: a full pass the first time, after a change here, or once a month; otherwise only the new plays
const SEGV = '3';   // 3: every pair and set kept (kexp_seg_sum), 2026-12-05
async function build({ full = false } = {}) {
  if (!K.isOn()) return { done: true, note: 'KEXP history is off' };
  const t0 = Date.now(); K.open(); tables(K.open());
  const forced = meta('seg_force') === '1'; if (forced) meta('seg_force', 0);
  // the history filling in backwards (KEXP's backfill) adds plays older than the last pass, which the nightly step
  // (only plays after seg_upto) never sees: when the oldest saved play is earlier than at the last full pass, go
  // through everything again
  const oldest = (K.open().prepare('SELECT MIN(airdate) AS a FROM kexp_plays').get() || {}).a || 0, grewBack = meta('seg_from') && oldest < +meta('seg_from') - 86400;
  const whole = full || forced || grewBack || meta('seg_v') !== SEGV || !meta('seg_upto') || Date.now() - (+meta('seg_full') || 0) > FULL_EVERY;
  let what;
  if (whole) { const r = await fullPass(); meta('seg_v', SEGV); meta('seg_from', oldest); what = `went through the whole history (${r.runs.toLocaleString('en-CA')} runs done more than once)`; }
  else { const r = await newPlays(); what = `added the new plays (${r.added} times, ${r.found} new runs)`; }
  const all = await lists(), v = { at: Date.now(), ms: Date.now() - t0, pairs: all.pairs.length, sets: all.sets.length };
  // the kept row now only says when and how many; the lists themselves are read from kexp_seg_sum (kept() below)
  K.open().prepare('INSERT OR REPLACE INTO kexp_kept (k, at, v) VALUES (?, ?, ?)').run('segues', Date.now(), JSON.stringify(v));
  memo = { at: v.at, ms: v.ms, ...all };
  return { done: true, note: `KEXP segues: ${v.pairs.toLocaleString('en-CA')} pairs, ${v.sets.toLocaleString('en-CA')} sets; ${what} (${Math.round(v.ms / 1000)} s)` };
}
// every pair and set, read from kexp_seg_sum once per build (the kept row says which build) and held in memory
let memo = null, warming = null;
function kept() {
  let row; try { row = K.open().prepare("SELECT v FROM kexp_kept WHERE k = 'segues'").get(); } catch { return null; }
  if (!row) return null;
  const v = JSON.parse(row.v);
  if (Array.isArray(v.pairs)) return v;                       // a list kept by an older version, until the next build
  if (memo && memo.at === v.at) return memo;
  try { memo = { at: v.at, ms: v.ms, ...fromRows(K.open().prepare(SUM_SQL).all()) }; } catch { return null; }
  return memo;
}
// read ahead on the reader thread, so the first page doesn't wait
function warm() {
  if (warming) return warming;
  warming = (async () => { try { const row = K.open().prepare("SELECT v FROM kexp_kept WHERE k = 'segues'").get(); if (!row) return; const v = JSON.parse(row.v); if (Array.isArray(v.pairs) || (memo && memo.at === v.at)) return;
    memo = { at: v.at, ms: v.ms, ...fromRows(await K.slowQuery(SUM_SQL, [])) }; } catch {} finally { warming = null; } })();
  return warming;
}
// "Go through everything now" (the Segues page): the next run is a full pass, started straight away
async function fullNow() { tables(K.open()); meta('seg_force', 1); try { return (await require('../lib/jobs-link').control('kexp-segues', { action: 'run' })).body; } catch (e) { return { error: e.message }; } }
// for the page: the pairs (all, or only ones more than one show did, so a DJ's weekly opener doesn't lead) and the sets
function list({ view = 'pairs', many = '1', q = '', limit = 100, offset = 0, stations = false } = {}) {
  const v = kept(); if (!v) return { building: true };
  const cover = { full: +meta('seg_full') || null, upto: (+meta('seg_upto') || 0) * 1000 || null, from: (() => { try { const r = K.open().prepare('SELECT MIN(airdate) AS a FROM kexp_plays').get(); return r && r.a ? r.a * 1000 : null; } catch { return null; } })(), totalSets: v.sets.length, forcing: meta('seg_force') === '1' };
  const nq = String(q || '').toLowerCase().trim(), n = Math.max(1, Math.min(3000, +limit || 100));
  const has = s => !nq || s.songs.some(x => (x.artist + ' ' + x.song).toLowerCase().includes(nq));
  const o = Math.max(0, +offset || 0);
  if (view === 'sets') { const l = v.sets.filter(has); return { at: v.at, ...cover, sets: l.slice(o, o + n), shown: l.length, offset: o }; }
  const all = stations ? mergePairs(v.pairs) : v.pairs, l = all.filter(p => (many !== '1' || p.djs >= 2) && has(p));
  return { at: v.at, ...cover, pairs: l.slice(o, o + n), shown: l.length, offset: o, total: all.length };
}
/* Segue chains (user, 2026-12-05: "make a playlist of matching ones, see how long a playlist you can make of popular
   segues"): songs joined end to end by segues KEXP DJs did more than once (A→B, then B→C…), no song twice. The pairs
   make a map of which song leads to which; the search walks it, the most-played segue first, and keeps the longest
   chain it finds from each start (the very longest is a hard search, so it stops after a set amount of looking, and
   says so). Every link is a real segue, with how many times DJs did it. */
// KEXP's pairs with the other stations' (station-segues.js) added: a pair both did shows once, with both counts
function mergePairs(kexp) {
  let other = []; try { other = require('./station-segues').pairs(); } catch {}
  const kk = p => p.songs.map(t => (String(t.artist) + '|' + String(t.song)).toLowerCase().trim()).join('>');
  const by = new Map(kexp.map(p => [kk(p), { ...p, kexp: p.n, stations: [] }]));
  for (const o of other) { const k = kk(o), x = by.get(k);
    if (x) { x.n += o.n; x.djs = (x.djs || 0) + o.stations.length; x.stations = o.stations; }
    else by.set(k, { ...o, kexp: 0 }); }
  return [...by.values()].sort((a, b) => b.n - a.n);
}
const CHAIN_CACHE = new Map();
function chains({ min = 2, djs = 1, fromA = '', fromS = '', keep = 12, stations = false } = {}) {
  const v0 = kept(); if (!v0) return { building: true };
  const v = stations ? { ...v0, pairs: mergePairs(v0.pairs) } : v0;
  min = Math.max(2, Math.min(20, +min || 2)); djs = Math.max(1, Math.min(10, +djs || 1));
  const ck = [v.at, min, djs, fromA, fromS, stations ? 's' : 'k'].join('#'), hit = CHAIN_CACHE.get(ck);
  if (hit) return hit;
  const kk = t => (String(t.artist) + '|' + String(t.song)).toLowerCase().trim();
  const node = new Map(), adj = new Map();
  for (const p of v.pairs) {
    if (p.n < min || (p.djs || 0) < djs) continue;
    const [a, b] = p.songs, ka = kk(a), kb = kk(b); if (ka === kb) continue;
    node.set(ka, a); node.set(kb, b);
    if (!adj.has(ka)) adj.set(ka, []); adj.get(ka).push({ to: kb, n: p.n, djs: p.djs || null, kexp: p.kexp != null ? p.kexp : p.n, stations: (p.stations || []).map(s => s.name) });
  }
  for (const l of adj.values()) l.sort((x, y) => y.n - x.n);
  const t0 = Date.now(), LIMIT_MS = fromA ? 3000 : 6000;
  let stopped = false, steps = 0;
  // the longest walk from one song (most-played segues tried first), within a share of the looking
  const walk = (start, budget) => {
    let best = [start], bestN = 0; const path = [start], links = [], seen = new Set([start]); let bestLinks = [];
    const go = (k, sumN) => {
      if (++steps > budget || Date.now() - t0 > LIMIT_MS) { stopped = true; return; }
      if (path.length > best.length || (path.length === best.length && sumN > bestN)) { best = path.slice(); bestN = sumN; bestLinks = links.slice(); }
      for (const e of adj.get(k) || []) {
        if (seen.has(e.to)) continue;
        seen.add(e.to); path.push(e.to); links.push(e);
        go(e.to, sumN + e.n);
        path.pop(); links.pop(); seen.delete(e.to);
        if (stopped || steps > budget) return;
      }
    };
    const before = steps; go(start, 0); const used = steps - before; steps = before + used;
    return { keys: best, links: bestLinks, sum: bestN };
  };
  const shape = c => ({ songs: c.keys.map(k => node.get(k)), links: c.links.map(l => ({ n: l.n, djs: l.djs, kexp: l.kexp, stations: l.stations })), segues: c.sum, len: c.keys.length });
  let out = [];
  if (fromA) {
    const start = kk({ artist: fromA, song: fromS });
    if (!node.has(start)) { const r = { at: v.at, min, djs, chains: [], none: true }; CHAIN_CACHE.set(ck, r); return r; }
    out = [shape(walk(start, 400000))];
  } else {
    // starts: songs that lead somewhere, the busiest first
    const starts = [...adj.keys()].sort((a, b) => adj.get(b).length - adj.get(a).length || adj.get(b)[0].n - adj.get(a)[0].n);
    const per = Math.max(2000, Math.floor(1500000 / Math.max(1, starts.length)));
    const found = [];
    for (const st of starts) { if (Date.now() - t0 > LIMIT_MS) { stopped = true; break; } const c = walk(st, steps + per); if (c.keys.length >= 3) found.push(c); }
    found.sort((a, b) => b.keys.length - a.keys.length || b.sum - a.sum);
    // different chains, not the same one started one song later
    const used = [];
    for (const c of found) {
      const set = new Set(c.keys); if (used.some(u => [...set].filter(k => u.has(k)).length > set.size / 2)) continue;
      used.push(set); out.push(shape(c)); if (out.length >= keep) break;
    }
  }
  const r = { at: v.at, min, djs, songs: node.size, segues: [...adj.values()].reduce((a, l) => a + l.length, 0), chains: out, partial: stopped, ms: Date.now() - t0 };
  CHAIN_CACHE.set(ck, r); if (CHAIN_CACHE.size > 40) CHAIN_CACHE.delete(CHAIN_CACHE.keys().next().value);
  return r;
}
// segues into or out of a song (for a song's page, and for building a playlist one step at a time)
function around({ artist, song } = {}) {
  const v = kept(); if (!v) return { building: true };
  const k = (String(artist) + '|' + String(song)).toLowerCase().trim(), is = s => (s.artist + '|' + s.song).toLowerCase().trim() === k;
  return { into: v.pairs.filter(p => is(p.songs[1])).slice(0, 30), outOf: v.pairs.filter(p => is(p.songs[0])).slice(0, 30) };
}

if (K.isOn() && (!process.env.CI || process.env.KEXP_SEGUES)) {
  sched.add('kexp-segues', () => build(), { label: 'KEXP: segues and sets', heavy: true, quiet: true, hours: [2, 6], every: 864e5, first: +process.env.KEXP_SEGUES_DELAY || 10 * 60e3, retry: 6 * 3600e3 });
}
if (sched.ROLE !== 'jobs') setTimeout(() => warm(), 15000).unref?.();
module.exports = { warm, fullNow, chains, build, fullPass, newPlays, list, around, occurrences, kept, sql, occSql };
