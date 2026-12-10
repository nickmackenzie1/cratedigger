'use strict';
// The music side in its own process (user, 2026-11-17: "radar should be its own thing"; it kept freezing or crashing
// the whole app): Music Radar, Radio and KEXP history run here, started and watched by the main server
// (lib/music-proxy.js), which passes /api/radar/* and /api/radio/* through after its own sign-in check. If this
// process stalls or crashes, tasks and everything else keep working, and it's started again.
// Listens on 127.0.0.1 only, on a port it reports back to the main server, and answers only requests carrying the
// main server's one-time key.
require('./lib/keys').watch();   // keys pasted in Settings → Connections reach this process too
const http = require('http');
const { NEXT, send } = require('./lib/http');
const problems = require('./lib/problems');
const KEY = process.env.MUSIC_KEY || '';
problems.watchCrashes('Music side');
require('./services/db-tidy');                        // write-ahead logs kept small (runs in the background work process)
const K = require('./services/kexp-log');             // keeps KEXP's play history (and steps aside while you use Radar)
require('./services/kexp-archive');                   // saves the KEXP shows you keep
require('./services/kexp-segues');                    // KEXP segues and sets, worked out weekly
require('./services/station-segues');                  // the other stations' segues, worked out weekly
require('./services/song-info');                       // song pages: credits, stories and samples
require('./services/rpm');                             // RPM Canada, read from the scans
require('./services/yearlists');                       // year-end best-of lists from music sites
require('./services/stations');                       // other stations' play histories (stations.db)
require('./services/pitchfork');                      // Pitchfork reviews (downloaded once)
require('./services/charts');                         // Billboard Hot 100 and 200 (charts.db)
require('./services/trends');                          // trend lists, worked out weekly
require('./services/records');                        // Your records: its background jobs
const routes = [require('./routes/radar'), require('./routes/radio')];
const link = require('./lib/jobs-link');   // the background work process (server/jobs.js): started here, watched here
link.start();

const busy = new Map(); let seq = 0, tick = Date.now();
setInterval(() => { const lag = Date.now() - tick - 1000; tick = Date.now(); if (lag >= 3000) { const m = `music side stuck for ${(lag / 1000).toFixed(1)}s${busy.size ? ' while serving ' + [...new Set(busy.values())].slice(0, 5).join(', ') : ''}${(() => { try { const r = require('./lib/scheduler').list().filter(j => j.state === 'running').map(j => j.label || j.id); return r.length ? ' (running: ' + r.join('; ') + ')' : busy.size ? '' : ' (background work)'; } catch { return ''; } })()}`; console.log('! ' + m); problems.record('stuck', m, { ms: lag }); } }, 1000).unref();

const server = http.createServer(async (req, res) => {
  // tests only: hold up the event loop, as a stuck job would
  if (process.env.MUSIC_TEST_HANG === '1' && req.url === '/api/radio/test-hang') { const end = Date.now() + 60000; while (Date.now() < end) {} return; }
  if (!KEY || req.headers['x-cadence-music'] !== KEY) { res.writeHead(403); return res.end(); }
  const id = ++seq, t = Date.now(), url = new URL(req.url, 'http://x'), p = url.pathname.replace(/^.*?\/api\//, '/api/');
  busy.set(id, p); if (req.headers['x-cadence-active'] || /\/stream$/.test(p)) { require('./lib/scheduler').touch(); link.touch(); }   // you, not an open tab's automatic checks (see auth.js)
  res.on('close', () => {
    busy.delete(id); const ms = Date.now() - t;
    // a song or artist page's outside lookups (Genius, archive.org, setlist.fm…) wait on those sites: noted only past 15 s
    if (ms > (/\/(artist-extra|song-info)\//.test(p) ? 15000 : 2000) && !/\/stream$|\/get\/file$/.test(p)) { console.log(`slow: ${req.method} ${p} took ${(ms / 1000).toFixed(1)}s`); problems.record('slow', `${req.method} ${p} took ${(ms / 1000).toFixed(1)}s`, { path: p, ms }); }
  });
  try {
    if (link.forJobs(req, p)) return await link.proxy(req, res, p + url.search);   // imports, rebuilds, "run it now": the background work process
    for (const route of routes) if (await route(req, res, { url, p, leaf: p }) !== NEXT) return;
    send(res, 404, { error: 'Not found' });
  } catch (e) {
    console.error(e); problems.record('error', `${req.method} ${p}: ${e.message}`, { stack: e.stack });
    if (!res.headersSent) send(res, 500, { error: e.message }); else res.destroy();
  }
});
// a heartbeat to the main app every 5 s (2026-12-01): if this side gets stuck (something holding up its event loop),
// the beats stop and the main app restarts it, noting which background jobs were running
process.on('error', () => {});   // the main app went away mid-send: it's restarting us anyway
setInterval(() => { try { if (process.send && process.connected) process.send({ beat: Date.now(), running: require('./lib/scheduler').list().filter(j => j.state === 'running').map(j => j.label || j.id) }); } catch {} }, 5000).unref();
server.listen(0, '127.0.0.1', () => { if (process.send) process.send({ port: server.address().port }); console.log('Music side running (Radar, Radio, KEXP)'); });
// the main server went away: so do we
process.on('disconnect', () => process.exit(0));
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => process.exit(0));
