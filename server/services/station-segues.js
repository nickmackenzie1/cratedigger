'use strict';
/* Segues from the other stations (user, 2026-12-05: "it would be cool to add other station data if possible with a
   toggle"): the same idea as KEXP's (two songs played back to back, the second starting within 15 minutes of the first,
   done at least twice) from the station histories (stations.db st_plays: BBC, ABC, Radio Paradise, SomaFM…) and the
   stations you keep on Radio (cadence.db radio_plays: CFRC, CIUT…). Worked out once a week on their own thread (a pass
   over every play), kept as st_seg and radio_seg. Automated stations repeat their own running order, so a pair done
   many times by one of them means less than one done by DJs on several; the page says which stations did each. */
const path = require('path');
const sched = require('../lib/scheduler');
const DATA = process.env.DATA_DIR || path.join(__dirname, '..', '..', 'data');

const GAP = 900;
const K = c => `lower(trim(${c}.artist)) || '|' || lower(trim(${c}.song))`;
const pairSql = (src, out) => [
  'PRAGMA temp_store = FILE',
  `DROP TABLE IF EXISTS ${out}_new`,
  `CREATE TABLE ${out}_new AS
     WITH p AS (SELECT x.station, x.at, x.artist, x.song, ${K('x')} AS k FROM ${src} x WHERE x.artist IS NOT NULL AND x.artist != '' AND x.song IS NOT NULL AND x.song != ''),
     q AS (SELECT station, at, artist, song, k, LAG(k) OVER w AS k1, LAG(artist) OVER w AS a1, LAG(song) OVER w AS s1, LAG(at) OVER w AS t1 FROM p WINDOW w AS (PARTITION BY station ORDER BY at))
     SELECT station, k1, k AS k2, MIN(a1) AS a1, MIN(s1) AS s1, MIN(artist) AS a2, MIN(song) AS s2, COUNT(*) AS n, MIN(t1) AS first, MAX(at) AS last
     FROM q WHERE k1 IS NOT NULL AND k1 != k AND at - t1 BETWEEN 20 AND ${GAP} GROUP BY station, k1, k HAVING COUNT(*) >= 2`,
  // an index keeps its name when its table is renamed, so last time's _new_n is still on the live table (2026-12-10:
  // "index st_seg_new_n already exists"): drop it first
  `DROP INDEX IF EXISTS ${out}_new_n`, `CREATE INDEX ${out}_new_n ON ${out}_new(n)`,
  `DROP TABLE IF EXISTS ${out}`, `ALTER TABLE ${out}_new RENAME TO ${out}`,
  `DROP INDEX IF EXISTS ${out}_n`, `CREATE INDEX IF NOT EXISTS ${out}_n2 ON ${out}(n)`,
];
function job(file, sql) {
  const { Worker } = require('worker_threads');
  return new Promise((ok, no) => {
    const w = new Worker(path.join(__dirname, '..', 'lib', 'sql-job.js'), { workerData: { file, sql } });
    w.once('message', m => (m.error ? no(new Error(m.error)) : ok())); w.once('error', no);
  });
}
const STATIONS_DB = () => require('./stations').FILE, RADIO_DB = () => path.join(DATA, 'cadence.db');
async function build() {
  const fs = require('fs'), t0 = Date.now(), done = [];
  if (fs.existsSync(STATIONS_DB())) { try { require('./stations').open(); } catch {} sched.progress('station-segues', { done: 0, total: 2, unit: 'histories', what: 'the station histories' }); await job(STATIONS_DB(), pairSql('st_plays', 'st_seg')); done.push('station histories'); }
  if (fs.existsSync(RADIO_DB())) { try { require('./radio').history('cfrc'); } catch {} sched.progress('station-segues', { done: 1, total: 2, unit: 'histories', what: 'your kept stations' }); await job(RADIO_DB(), pairSql('radio_plays', 'radio_seg')); done.push('kept stations'); }
  sched.progress('station-segues', { done: 2, total: 2, unit: 'histories', what: 'done' });
  cache = null;
  const n = pairs().length;
  return { note: `${n.toLocaleString('en-CA')} segues done more than once on ${done.join(' and ') || 'nothing yet'} (${Math.round((Date.now() - t0) / 1000)} s)` };
}
// every pair done at least twice on the other stations, the songs summed across stations, with which stations did it
let cache = null;
function names() {
  const m = new Map();
  try { for (const s of require('./stations').stations()) m.set(s.id, s.name); } catch {}
  try { for (const s of require('./radio').PRESETS) m.set(s.id, s.name); } catch {}
  return m;
}
function pairs() {
  if (cache && Date.now() - cache.at < 10 * 60e3) return cache.list;
  const { DatabaseSync } = require('node:sqlite'), fs = require('fs'), by = new Map(), nm = names();
  for (const file of [STATIONS_DB(), RADIO_DB()]) {
    if (!fs.existsSync(file)) continue;
    const table = file === STATIONS_DB() ? 'st_seg' : 'radio_seg';
    let rows = [];
    try { const d = new DatabaseSync(file, { readOnly: true }); try { rows = d.prepare(`SELECT station, k1, k2, a1, s1, a2, s2, n, first, last FROM ${table} ORDER BY n DESC LIMIT 20000`).all(); } finally { d.close(); } } catch { continue; }
    for (const r of rows) {
      const id = r.k1 + '>' + r.k2, x = by.get(id) || { songs: [{ artist: r.a1, song: r.s1 }, { artist: r.a2, song: r.s2 }], n: 0, stations: [], first: r.first, last: r.last, source: 'stations' };
      by.set(id, x); x.n += r.n; x.stations.push({ id: r.station, name: nm.get(r.station) || r.station, n: r.n });
      if (r.first < x.first) x.first = r.first; if (r.last > x.last) x.last = r.last;
    }
  }
  const list = [...by.values()].map(x => ({ ...x, djs: x.stations.length, first: new Date(x.first * 1000).toISOString(), last: new Date(x.last * 1000).toISOString(),
    stations: x.stations.sort((a, b) => b.n - a.n) })).sort((a, b) => b.n - a.n);
  cache = { at: Date.now(), list };
  return list;
}
if (!process.env.CI || process.env.STATION_SEGUES) {
  sched.add('station-segues', () => build(), { label: 'Stations: segues (for KEXP segues and chains, with the toggle)', heavy: true, quiet: true, hours: [2, 7], every: 7 * 864e5, first: +process.env.STATION_SEGUES_DELAY || 20 * 60e3, retry: 12 * 3600e3 });
}
module.exports = { build, pairs };
