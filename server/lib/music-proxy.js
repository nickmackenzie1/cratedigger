'use strict';
// Starts the music side (server/music.js) as its own process, restarts it if it stops, and passes /api/radar/* and
// /api/radio/* to it (streams included). While it's starting or restarting, those requests wait up to 20 s and then
// get a plain "starting up" answer; nothing else in Cadence is affected. MUSIC_PROCESS=0 runs it in-process instead.
const { fork } = require('child_process');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const { NEXT, send } = require('./http');
const problems = require('./problems');
const KEY = crypto.randomBytes(24).toString('hex');
let child = null, port = null, waiters = [], stopping = false, restarts = [], lastBeat = 0, lastRunning = [];
// how long a music request may go unanswered before it gets "Music is busy" (streams, audio files and the "run it now"
// buttons excepted), and how long without a heartbeat before the music side is restarted (2026-12-01: when it got
// stuck, requests waited forever and took up the browser's 6 connections, so the whole app froze)
const ANSWER_MS = +process.env.MUSIC_ANSWER_MS || 30000, STUCK_MS = +process.env.MUSIC_STUCK_MS || 60000;
const LONG = /\/(stream|get\/file|file|import|build|run|preview)\b|\/archive\/run/;

function start() {
  port = null;
  child = fork(path.join(__dirname, '..', 'music.js'), [], {
    env: { ...process.env, MUSIC_KEY: KEY, MUSIC_CHILD: '1' },
    execArgv: ['--disable-warning=ExperimentalWarning', ...(process.env.MUSIC_MAX_MB ? [`--max-old-space-size=${+process.env.MUSIC_MAX_MB}`] : [])],
    stdio: 'inherit',
  });
  const me = child;
  lastBeat = Date.now(); lastRunning = [];
  me.on('message', m => {
    if (!m || me !== child) return;
    if (m.beat) { lastBeat = Date.now(); lastRunning = m.running || []; }
    if (m.port) { port = m.port; lastBeat = Date.now(); for (const w of waiters.splice(0)) w(true); }
  });
  me.on('exit', (code, sig) => {
    if (me !== child) return;
    child = null; port = null;
    if (stopping) return;
    const why = sig ? `was stopped (${sig}${sig === 'SIGKILL' ? ', often running out of memory' : ''})` : `exited with code ${code}`;
    problems.record('stopped', `The music side (Radar, Radio, KEXP) ${why}; starting it again`, { code, signal: sig || null });
    restarts = restarts.filter(t => Date.now() - t < 10 * 60e3); restarts.push(Date.now());
    const wait = restarts.length <= 2 ? 1000 : Math.min(60e3, 5000 * restarts.length);   // don't spin if it keeps failing
    setTimeout(() => { if (!stopping) start(); }, wait).unref();
  });
}
// the watchdog: no heartbeat for a minute while it's running means it's stuck: stop it, and the exit handler starts it again
setInterval(() => {
  if (!child || stopping || !port || Date.now() - lastBeat < STUCK_MS) return;
  problems.record('stopped', `The music side (Radar, Radio, KEXP) stopped answering for ${Math.round((Date.now() - lastBeat) / 1000)} s${lastRunning.length ? ` while running: ${lastRunning.join(', ')}` : ''}; restarting it`, { running: lastRunning });
  console.warn('music side stuck; restarting', lastRunning);
  lastBeat = Date.now(); try { child.kill('SIGKILL'); } catch {}
}, 10000).unref();
const ready = ms => (port ? Promise.resolve(true) : new Promise(r => { waiters.push(r); setTimeout(() => r(!!port), ms).unref(); }));

async function route(req, res, { p }) {
  if (!(p.startsWith('/api/radar') || p.startsWith('/api/radio'))) return NEXT;
  if (!child && !stopping) start();
  if (!(await ready(20000))) return send(res, 503, { error: 'Music is starting up. Try again in a moment.' });
  return new Promise(resolve => {
    const up = http.request({ host: '127.0.0.1', port, method: req.method, path: req.url, headers: { ...req.headers, 'x-cadence-music': KEY } }, r => {
      res.writeHead(r.statusCode || 502, r.headers); r.pipe(res); r.on('end', resolve); r.on('error', () => { res.destroy(); resolve(); });
    });
    up.on('error', () => { if (!res.headersSent) send(res, 503, { error: 'Music is restarting. Try again in a moment.' }); else if (!res.writableEnded) res.destroy(); resolve(); });
    // no answer in time: say so, rather than holding one of the browser's few connections
    if (!LONG.test(p)) { const t = setTimeout(() => { if (!res.headersSent) { send(res, 504, { error: 'Music is busy. Try again in a moment.' }); up.destroy(); resolve(); } }, ANSWER_MS); t.unref(); up.on('response', () => clearTimeout(t)); res.on('close', () => clearTimeout(t)); }
    res.on('close', () => { up.destroy(); resolve(); });   // a stream you stopped listening to
    req.pipe(up);
  });
}
function stop() { stopping = true; if (child) try { child.kill('SIGTERM'); } catch {} }
process.on('exit', stop);
module.exports = { route, start, stop };
