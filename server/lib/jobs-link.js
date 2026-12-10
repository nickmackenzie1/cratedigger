'use strict';
/* The music side's background work in a process of its own (user, 2026-12-01: "do 1 and 2"). Until now the pages
   (Radar, Radio, KEXP, Your records…) and the collectors, imports and rebuilds shared one process, so a big import or
   a slow count held the pages up, and when it got stuck the whole music side was restarted. Now:

     main app ── music.js (answers the pages; reads)
                    └── jobs.js (the scheduler's jobs, imports and rebuilds; writes)

   music.js starts jobs.js, watches its heartbeat and starts it again if it stops or gets stuck; the pages keep working
   meanwhile. This file is the link between the two, the same file on both ends:

   share(name, obj)  a little in-memory state the pages show (KEXP's backfill progress, CFRC's live title…). The jobs
                     process sends a copy whenever it changes; the music process keeps its object up to date.
   emit(ev) / on(ev, fn)  a nudge from the jobs process to the pages (e.g. 'radar-bust': Radar's data changed).
   touch()           someone is using CRATE DIGGER: passed on, so quiet jobs keep waiting.
   proxy(req, res)   imports, rebuilds and "run it now" requests are answered by the jobs process, so each database
                     has one writer.
   jobsList() / control()  the Background work page sees and controls both processes' jobs.

   MUSIC_JOBS=inline keeps everything in the music process (as before); a lone music process (MUSIC_PROCESS=0, or
   music.js run by hand) does the same. */
const http = require('http');
const path = require('path');
const ROLE = process.env.CADENCE_PROC || (/music\.js$/.test((require.main && require.main.filename) || '') ? 'music' : 'app');
const SPLIT = (ROLE === 'music' || ROLE === 'jobs') && process.env.MUSIC_JOBS !== 'inline';
const shared = new Map(), handlers = new Map();
const KEY = process.env.MUSIC_KEY || '';

// ---------- shared state ----------
const sent = new Map();
function share(name, obj) {
  if (!SPLIT) return obj;
  const was = shared.get(name);
  if (was && ROLE === 'music') Object.assign(obj, was);   // a copy that arrived first
  shared.set(name, obj);
  return obj;
}
// the jobs process: send what changed, every second (cheap: a few small objects)
if (SPLIT && ROLE === 'jobs') setInterval(() => {
  if (!process.send) return;
  const out = {};
  for (const [name, obj] of shared) { let t; try { t = JSON.stringify(obj); } catch { continue; } if (sent.get(name) !== t) { sent.set(name, t); out[name] = JSON.parse(t); } }
  if (Object.keys(out).length && process.connected) try { process.send({ state: out }); } catch {}
}, +process.env.JOBS_SHARE_MS || 1000).unref();
function takeState(s) {
  for (const [name, v] of Object.entries(s || {})) {
    const obj = shared.get(name);
    if (!obj) { shared.set(name, v); continue; }
    for (const k of Object.keys(obj)) if (!(k in v)) delete obj[k];
    Object.assign(obj, v);
  }
}

// ---------- nudges ----------
function on(ev, fn) { if (!handlers.has(ev)) handlers.set(ev, []); handlers.get(ev).push(fn); }
function fire(ev, data) { for (const fn of handlers.get(ev) || []) try { fn(data); } catch (e) { console.error('jobs-link', ev, e.message); } }
function emit(ev, data) {
  if (SPLIT && ROLE === 'jobs') { try { if (process.send && process.connected) process.send({ event: ev, data }); } catch {} return; }
  fire(ev, data);
}

// ---------- the music process's side: start, watch and talk to the jobs process ----------
let child = null, port = null, waiters = [], lastBeat = 0, running = [], restarts = [], stopping = false, lastTouch = 0;
const STUCK_MS = +process.env.JOBS_STUCK_MS || 90e3;
function start() {
  if (!SPLIT || ROLE !== 'music' || child || stopping) return;
  const { fork } = require('child_process');
  port = null;
  child = fork(path.join(__dirname, '..', 'jobs.js'), [], {
    env: { ...process.env, CADENCE_PROC: 'jobs' },
    execArgv: ['--disable-warning=ExperimentalWarning', `--max-old-space-size=${+process.env.JOBS_MAX_MB || 2048}`],
    stdio: 'inherit',
  });
  const me = child; lastBeat = Date.now(); running = [];
  me.on('error', () => {});   // a message to a process that just stopped: the exit handler starts it again
  me.on('message', m => {
    if (!m || me !== child) return;
    if (m.beat) { lastBeat = Date.now(); running = m.running || []; }
    if (m.port) { port = m.port; lastBeat = Date.now(); for (const w of waiters.splice(0)) w(true); }
    if (m.state) takeState(m.state);
    if (m.event) fire(m.event, m.data);
  });
  me.on('exit', (code, sig) => {
    if (me !== child) return;
    child = null; port = null;
    if (stopping) return;
    const why = sig ? `was stopped (${sig}${sig === 'SIGKILL' ? ', often running out of memory or stuck' : ''})` : `exited with code ${code}`;
    try { require('./problems').record('stopped', `Background work (collectors, imports, rebuilds) ${why}; starting it again`, { code, signal: sig || null }); } catch {}
    restarts = restarts.filter(t => Date.now() - t < 10 * 60e3); restarts.push(Date.now());
    const wait = restarts.length <= 2 ? 2000 : Math.min(5 * 60e3, 10e3 * restarts.length);   // don't spin if it keeps failing
    setTimeout(start, wait).unref();
  });
}
// the watchdog: no heartbeat for 90 s means it's stuck: stop it, and it's started again
if (SPLIT && ROLE === 'music') setInterval(() => {
  if (!child || stopping || !port || Date.now() - lastBeat < STUCK_MS) return;
  try { require('./problems').record('stopped', `Background work stopped answering for ${Math.round((Date.now() - lastBeat) / 1000)} s${running.length ? ` while running: ${running.join(', ')}` : ''}; restarting it`, { running }); } catch {}
  lastBeat = Date.now(); try { child.kill('SIGKILL'); } catch {}
}, 10e3).unref();
function stop() { stopping = true; if (child) try { child.kill('SIGTERM'); } catch {} }
const ready = ms => (port ? Promise.resolve(true) : new Promise(r => { waiters.push(r); setTimeout(() => r(!!port), ms).unref(); }));
// someone's using CRATE DIGGER: tell the jobs process (at most every 5 s)
function touch() {
  if (!SPLIT || ROLE !== 'music' || !child || Date.now() - lastTouch < 5000) return;
  lastTouch = Date.now(); try { child.send({ touch: 1 }); } catch {}
}
if (SPLIT && ROLE === 'jobs') process.on('message', m => { if (m && m.touch) require('./scheduler').touch(); });

// requests the jobs process answers: imports, rebuilds and "run it now" (one writer per database)
const TO_JOBS = /^\/api\/(radio\/archive\/run|radio\/trends\/build|radio\/charts\/import|radio\/kexp-segues\/build|radar\/pitchfork\/import|radar\/discogs\/sync|radar\/records\/build)$/;
const forJobs = (req, p) => SPLIT && ROLE === 'music' && req.method === 'POST' && TO_JOBS.test(p);
async function proxy(req, res, to = req.url) {
  start();
  if (!(await ready(30e3))) { res.writeHead(503, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ error: 'Background work is starting up. Try again in a moment.' })); }
  return new Promise(resolve => {
    const up = http.request({ host: '127.0.0.1', port, method: req.method, path: to, headers: { ...req.headers, 'x-cadence-music': KEY } }, r => {
      res.writeHead(r.statusCode || 502, r.headers); r.pipe(res); r.on('end', resolve); r.on('error', () => { res.destroy(); resolve(); });
    });
    up.on('error', () => { if (!res.headersSent) { res.writeHead(503, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: 'Background work is restarting. Try again in a moment.' })); } else if (!res.writableEnded) res.destroy(); resolve(); });
    res.on('close', () => { up.destroy(); resolve(); });
    req.pipe(up);
  });
}
// a small JSON call to the jobs process
function ask(method, p, body, ms = 8000) {
  return new Promise(resolve => {
    if (!port) return resolve(null);
    const data = body ? JSON.stringify(body) : null;
    const r = http.request({ host: '127.0.0.1', port, method, path: p, headers: { 'x-cadence-music': KEY, ...(data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {}) } }, res => {
      let t = ''; res.setEncoding('utf8'); res.on('data', c => { t += c; }); res.on('end', () => { try { resolve({ status: res.statusCode, body: JSON.parse(t || 'null') }); } catch { resolve(null); } });
    });
    r.on('error', () => resolve(null)); r.setTimeout(ms, () => { r.destroy(); resolve(null); });
    if (data) r.write(data); r.end();
  });
}
// the Background work page: the music process's own jobs and the jobs process's, all shown as the music side's
async function jobsList() {
  const mine = require('./scheduler').list('music');
  if (!SPLIT || ROLE !== 'music') return mine;
  const r = await ask('GET', '/api/radar/jobs?here=1');
  return [...mine, ...(r && Array.isArray(r.body) ? r.body : [])];
}
async function control(name, b) {
  const S = require('./scheduler');
  const here = S.control(name, b, 'music');
  if (name === '__all') {     // both processes, the counts added up
    const there = SPLIT && ROLE === 'music' ? await ask('POST', '/api/radar/jobs/__all?here=1', b) : null;
    return { status: 200, body: { resumed: (here ? here.resumed : 0) + (there && there.body ? there.body.resumed || 0 : 0) } };
  }
  if (here || !SPLIT || ROLE !== 'music') return { status: here ? 200 : 404, body: here || { error: 'No such job' } };
  const r = await ask('POST', '/api/radar/jobs/' + encodeURIComponent(name) + '?here=1', b);
  return r || { status: 503, body: { error: 'Background work is restarting. Try again in a moment.' } };
}
const status = () => ({ split: SPLIT, role: ROLE, up: !!port, running, restarts: restarts.length });

process.on('exit', stop);
module.exports = { ROLE, SPLIT, share, on, emit, start, stop, touch, proxy, forJobs, jobsList, control, status };
