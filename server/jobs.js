'use strict';
// Background work in a process of its own (user, 2026-12-01: "do 1 and 2"; see lib/jobs-link.js). Started and watched
// by the music side (music.js): the collectors (KEXP, the stations, CFRC's live feed), the imports (Pitchfork, the
// charts) and the rebuilds (segues, trends, Your records) run here, so the pages never wait behind them. It answers a
// few requests from the music side (the job list, "run it now", imports and rebuilds) on 127.0.0.1 with the same key.
process.env.CADENCE_PROC = 'jobs';
require('./lib/keys').watch();   // keys pasted in Settings → Connections reach this process too
const http = require('http');
const { NEXT, send } = require('./lib/http');
const problems = require('./lib/problems');
const sched = require('./lib/scheduler');
const KEY = process.env.MUSIC_KEY || '';
problems.watchCrashes('Background work');
require('./services/db-tidy');                         // the write-ahead logs folded in and cut back
require('./services/kexp-log');
require('./services/kexp-archive');
require('./services/kexp-segues');
require('./services/kexp-djs');                       // DJ pages and On this day, worked out weekly
require('./services/kexp-mb');                        // MusicBrainz ids for KEXP's plays and artists
require('./services/station-segues');                  // the other stations' segues, worked out weekly
require('./services/song-info');                       // song pages: credits, stories and samples
require('./services/rpm');                             // RPM Canada, read from the scans
require('./services/uk-charts');                      // the UK Official Singles and Albums Charts, back to 2001
require('./services/spotify-charts');                 // Spotify's weekly charts (Canada, US, UK, global), from kworb.net
require('./services/nacc-chart');                     // NACC, college and community radio: the free top 30 each week
require('./services/yearlists');                     // year-end best-of lists from music sites
require('./services/no-country');                      // the country artists to leave out of the pages
require('./services/stations');
require('./services/pitchfork');
require('./services/charts');
require('./services/trends');
require('./services/records');
require('./services/radio');                          // the kept stations and CFRC's live feed
require('./services/radar');                          // Radar's background jobs (Discogs, Said the Gramophone…)
const routes = [require('./routes/radar'), require('./routes/radio')];

let tick = Date.now();
// a held-up note says which jobs were going in that stretch (running then, or finished during it) and how full the
// memory was, so the cause can be told apart from the job that happened to be waiting (2026-12-10)
setInterval(() => { const now = Date.now(), lag = now - tick - 1000, from = tick; tick = now; if (lag >= 5000) {
  const L = sched.list(), run = L.filter(j => j.state === 'running').map(j => j.label), ended = L.filter(j => j.state !== 'running' && j.last && j.last.at + (j.last.ms || 0) >= from - 500).map(j => j.label);
  let heap = ''; try { const h = require('v8').getHeapStatistics(); heap = ` · memory ${Math.round(h.used_heap_size / 1048576)} of ${Math.round(h.heap_size_limit / 1048576)} MB`; } catch {}
  const m = `background work held up for ${(lag / 1000).toFixed(1)}s${run.length ? ' while running ' + run.join(', ') : ''}${ended.length ? '; finished in that time: ' + ended.join(', ') : ''}${heap}`;
  console.warn(m); problems.record('stuck', m, { ms: lag }); } }, 1000).unref();

const server = http.createServer(async (req, res) => {
  if (!KEY || req.headers['x-cadence-music'] !== KEY) { res.writeHead(403); return res.end(); }
  const url = new URL(req.url, 'http://x'), p = url.pathname;
  try {
    for (const route of routes) if (await route(req, res, { url, p, leaf: p }) !== NEXT) return;
    send(res, 404, { error: 'Not found' });
  } catch (e) {
    console.error(e); problems.record('error', `background work: ${req.method} ${p}: ${e.message}`, { stack: e.stack });
    if (!res.headersSent) send(res, 500, { error: e.message }); else res.destroy();
  }
});
// the music side went away mid-send (it was restarted): not a crash
process.on('error', () => {});
setInterval(() => { try { if (process.send && process.connected) process.send({ beat: Date.now(), running: sched.list().filter(j => j.state === 'running').map(j => j.label || j.name) }); } catch {} }, 5000).unref();
server.listen(0, '127.0.0.1', () => { if (process.send) process.send({ port: server.address().port }); console.log('Background work running (collectors, imports, rebuilds)'); });
process.on('disconnect', () => process.exit(0));
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => process.exit(0));
