'use strict';
/* One place for background work (user, 2026-11-17: "build the scheduler"). Before this, each feature kept its own
   timers (KEXP backfill and artist summary, Radar scans, artist page warm-ups, Said the Gramophone, database upkeep,
   feed checks…), and when several heavy ones ran at once the NAS froze. Now each process (the main app and the music
   side) has one scheduler:
   - heavy jobs run one at a time, in the order they came due;
   - "quiet" jobs wait while you're using the app (any request in the last QUIET_MS, 2 minutes by default);
   - a job can be limited to some hours (e.g. 2–5 am), and can ask to run again sooner ({ again: ms }) or to stop
     ({ done: true }) when it has nothing left to do;
   - every job's last run, how long it took, its last error and when it runs next are kept for the Problems page.

   add(name, fn, { label, every, first, heavy, quiet, hours: [from, to], retry })
     every   ms between runs (or a function returning ms); first: ms before the first run (default: every)
     retry   ms before trying again after an error (default: every)
   touch()   call on every request that means "someone is using CRATE DIGGER" (app.js, music.js)
   list()    for /api/jobs and /api/radar/jobs
   control(name, { action: 'run' | 'pause' | 'resume' | 'every', every })   the Background work page (user, 2026-11-18:
             "a place where we could view these jobs and control them"). Run now skips the waiting for a quiet moment
             or the right hours (heavy jobs still take turns). Pausing and a changed "how often" are kept in
             DATA_DIR/jobs-<app|music>.json, so they survive restarts.
   SCHEDULER_TICK (ms, default 1000) and QUIET_MS (default 120000) can be set in .env; tests set them low. */

const QUIET_MS = +process.env.QUIET_MS || +process.env.KEXP_QUIET_MS || 120e3;
const TICK = +process.env.SCHEDULER_TICK || 1000;
const jobs = new Map();
let lastUse = 0, heavyNow = null, timer = null;
// which process this is (each has its own scheduler and its own saved choices)
const ROLE = process.env.CADENCE_PROC || (/music\.js$/.test((require.main && require.main.filename) || '') ? 'music' : 'app');
// Since 2026-12-01 the music side is two processes (user: "do 1 and 2"): 'music' answers the pages and 'jobs' does the
// background work, so a slow job can't hold a page up. Each job is registered in only one of them: the 'jobs' process
// takes every job except those marked { api: true } (Downloads' and the artist-page warm-up, whose progress and caches
// live with the pages), which stay in 'music'. MUSIC_JOBS=inline (or a single music process with no jobs process) runs
// them all in 'music', as before.
const SPLIT = (ROLE === 'music' || ROLE === 'jobs') && process.env.MUSIC_JOBS !== 'inline';
const mine = o => !SPLIT || (ROLE === 'music' ? !!o.api : !o.api);
const PREFS = () => require('path').join(process.env.DATA_DIR || '/data', `jobs-${ROLE}.json`);
// the jobs process starts from the music side's saved choices (paused jobs, changed timings) the first time
const PREFS_FALLBACK = () => require('path').join(process.env.DATA_DIR || '/data', 'jobs-music.json');
let prefs = null;
const loadPrefs = () => { if (!prefs) { try { prefs = JSON.parse(require('fs').readFileSync(PREFS(), 'utf8')); } catch { try { prefs = ROLE === 'jobs' ? JSON.parse(require('fs').readFileSync(PREFS_FALLBACK(), 'utf8')) : {}; } catch { prefs = {}; } } prefs.paused = prefs.paused || []; prefs.every = prefs.every || {}; } return prefs; };
const savePrefs = () => { try { require('fs').writeFileSync(PREFS(), JSON.stringify(prefs, null, 1)); } catch (e) { console.error('jobs: could not save choices:', e.message); } };

const touch = () => { lastUse = Date.now(); };
// Stepping aside while you use the app is a choice now (user, 2026-12-05, on the box: "unpause all the jobs and see how
// it goes"): off by default, so quiet jobs run while you browse; on brings back the old waiting. One small file both
// processes read (data/jobs-settings.json), looked at again every few seconds.
const SETTINGS = () => require('path').join(process.env.DATA_DIR || '/data', 'jobs-settings.json');
let setCache = null, setAt = 0;
function settings() {
  if (!setCache || Date.now() - setAt > 5000) { try { setCache = JSON.parse(require('fs').readFileSync(SETTINGS(), 'utf8')) || {}; } catch { setCache = {}; } setAt = Date.now(); }
  return { stepAside: process.env.JOBS_STEP_ASIDE != null ? process.env.JOBS_STEP_ASIDE === '1' : !!setCache.stepAside };
}
function setSettings(o = {}) {
  const v = { ...settings(), ...(o.stepAside != null ? { stepAside: !!o.stepAside } : {}) };
  require('fs').writeFileSync(SETTINGS(), JSON.stringify(v)); setCache = v; setAt = Date.now(); if (!v.stepAside) setImmediate(tick); return v;
}
const inUse = () => settings().stepAside && Date.now() - lastUse < QUIET_MS;
const ms = (v, d) => { const x = typeof v === 'function' ? v() : v; return Number.isFinite(+x) && +x >= 0 ? +x : d; };
const inHours = ([from, to], h = new Date().getHours()) => from <= to ? h >= from && h < to : h >= from || h < to;

function add(name, fn, o = {}) {
  if (!mine(o)) return;
  const j = { name, label: o.label || name, fn, every: o.every ?? 3600e3, retry: o.retry, heavy: !!o.heavy, quiet: !!o.quiet, hours: o.hours || null,
    next: Date.now() + ms(o.first ?? o.every, 3600e3), running: false, waiting: null, runs: 0, fails: 0, last: null, stopped: false,
    base: o.every ?? 3600e3, paused: false, force: false, history: [] };
  const pf = loadPrefs();
  if (pf.paused.includes(name)) j.paused = true;
  if (pf.every[name] && typeof j.base === 'number' && j.base >= 60e3) { j.every = pf.every[name]; j.next = Math.min(j.next, Date.now() + j.every); }
  jobs.set(name, j);
  if (!timer) { timer = setInterval(tick, TICK); timer.unref(); }
  return j;
}
/* How far along a job is (user, 2026-12-05: "what's queued, what's working, percentage, like a BitTorrent screen"):
   progress(name, { done, total, unit, what }) from inside a job. done/total can count a whole backlog across runs (names
   sorted out of all queued); the speed and the time left come from the last few minutes of reports. what: a few words
   on the step it's on. Shown on Background work's queue. */
function progress(name, p = {}) {
  const j = jobs.get(name); if (!j) return;
  const now = Date.now(), done = +p.done, total = +p.total;
  const s = (j.samples || []).filter(x => now - x.t < 15 * 60e3);
  if (Number.isFinite(done) && (!s.length || s[s.length - 1].d !== done)) s.push({ t: now, d: done });
  j.samples = s.slice(-40);
  let rate = null, left = null;
  if (s.length > 1) { const a = s[0], b = s[s.length - 1]; if (b.t > a.t && b.d > a.d) { rate = (b.d - a.d) / ((b.t - a.t) / 60e3); if (Number.isFinite(total) && total > done) left = Math.round((total - done) / rate * 60e3); } }
  j.progress = { done: Number.isFinite(done) ? done : null, total: Number.isFinite(total) ? total : null, unit: p.unit || null, what: p.what ? String(p.what).slice(0, 120) : null, rate, left, at: now };
}
function stop(name) { const j = jobs.get(name); if (j) { j.stopped = true; j.waiting = null; } }
// run a job at the next tick (the rules still apply: a heavy job waits for its turn, a quiet one for a quiet moment)
function soon(name, delay = 0) { const j = jobs.get(name); if (j) { j.stopped = false; j.next = Math.min(j.next, Date.now() + delay); } }

function tick() {
  const now = Date.now();
  for (const j of [...jobs.values()].sort((a, b) => a.next - b.next)) {
    if (j.paused || j.stopped || j.running || now < j.next) continue;
    if (j.force) { if (j.heavy && heavyNow) { j.waiting = `waits for ${heavyNow.label}`; continue; } run(j); continue; }
    if (j.hours && !inHours(j.hours)) { j.waiting = `waits for ${j.hours[0]}:00–${j.hours[1]}:00`; j.next = now + 5 * 60e3; continue; }
    if (j.quiet && inUse()) { j.waiting = 'waits while you use Stereo'; continue; }
    if (j.heavy && heavyNow) { j.waiting = `waits for ${heavyNow.label}`; continue; }
    run(j);
  }
}
function run(j) {
  j.running = true; j.waiting = null; j.force = false; if (j.heavy) heavyNow = j;
  const t0 = Date.now(); j.runAt = t0;
  let p; try { p = Promise.resolve(j.fn()); } catch (e) { p = Promise.reject(e); }
  p.then(r => {
    j.runs++; j.streak = 0; j.locked = 0; j.blips = 0; j.last = { at: t0, ms: Date.now() - t0, ok: true, note: r && r.note ? String(r.note).slice(0, 200) : null }; keep(j); logRun(j);
    if (r && r.done) { j.stopped = true; j.finished = Date.now(); }
    j.next = Date.now() + (r && r.again != null ? ms(r.again, 0) : ms(j.every, 3600e3));
  }, e => {
    const msg = String(e && e.message || e);
    // another job was writing the same database file (a big rebuild can hold it longer than the 5 s anyone waits):
    // not a failure, just a turn to wait for; tried again in two minutes, logged only if it keeps happening (2026-12-10)
    // an outside site's server hiccup (HTTP 502/503/504, a timeout): tried again in five minutes; logged only if it
    // keeps happening (2026-12-10: "KEXP: new plays" failed once with KEXP's 502)
    if (/\bHTTP 50[234]\b|ETIMEDOUT|ECONNRESET|socket hang up|timed? ?out/i.test(msg) && (j.blips || 0) < 5) {
      j.blips = (j.blips || 0) + 1; j.last = { at: t0, ms: Date.now() - t0, ok: true, note: `The other end didn't answer this time (${msg.slice(0, 80)}). Trying again in 5 minutes.` }; keep(j);
      j.next = Date.now() + 5 * 60e3; return;
    }
    if (/database is locked|SQLITE_BUSY/i.test(msg)) {
      j.locked = (j.locked || 0) + 1; j.last = { at: t0, ms: Date.now() - t0, ok: true, note: 'Waited: another job was writing the same data. Trying again in 2 minutes.' }; keep(j);
      j.next = Date.now() + 2 * 60e3;
      if (j.locked === 10) try { require('./problems').record('error', `Background job "${j.label}" couldn't get to its data ten times in a row (another job keeps writing it)`, {}); } catch {}
      return;
    }
    j.locked = 0;
    j.runs++; j.fails++; j.last = { at: t0, ms: Date.now() - t0, ok: false, error: msg.slice(0, 300) }; keep(j); logRun(j);
    j.next = Date.now() + ms(j.retry ?? j.every, 60e3);
    console.error(`job ${j.label}: ${j.last.error}`);
    // a network blip or a slow AI (fetch failed, a timeout, a reset connection) only counts as a problem when it keeps happening
    j.streak = (j.streak || 0) + 1;
    const blip = /fetch failed|ECONNRESET|ETIMEDOUT|EAI_AGAIN|ENOTFOUND|socket hang up|UND_ERR|timed? ?out|aborted/i.test(j.last.error);
    if (blip ? j.streak === 3 : j.fails % 5 === 1) try { require('./problems').record('error', `Background job "${j.label}" failed${blip ? ' three times in a row' : ''}: ${j.last.error}`, { stack: e && e.stack }); } catch {}
  }).finally(() => {
    j.running = false; if (heavyNow === j) heavyNow = null;
    // something asked to go again sooner than the next tick (or another heavy job was waiting): look now
    const wait = Math.max(0, Math.min(j.next - Date.now(), TICK));
    if (wait < TICK) setTimeout(tick, wait).unref(); else setImmediate(tick);
  });
}

// The job log (2026-12-01): a plain file, DATA_DIR/logs/jobs.log, one line per run worth noting (anything that took a
// second or more, said something, or failed), from every process, 1 MB then rolled over (one old copy kept). Jobs that
// run in small steps every second would fill it, so the same job saying the same thing within 10 minutes is one line.
const LOG_MAX = 1024 * 1024, logLast = new Map();
const LOG_FILE = () => require('path').join(process.env.DATA_DIR || '/data', 'logs', 'jobs.log');
function logRun(j) {
  try {
    const L = j.last; if (L.ok && L.ms < 1000 && !L.note) return;
    const what = L.ok ? (L.note || 'done') : 'failed: ' + L.error, prev = logLast.get(j.name);
    if (L.ok && prev && prev.what === what && L.at - prev.at < 10 * 60e3) { prev.n++; return; }
    const fs = require('fs'), f = LOG_FILE();
    fs.mkdirSync(require('path').dirname(f), { recursive: true });
    try { if (fs.statSync(f).size > LOG_MAX) fs.renameSync(f, f + '.1'); } catch {}
    const extra = prev && prev.n ? { also: prev.n } : {};
    fs.appendFileSync(f, JSON.stringify({ at: new Date(L.at).toISOString(), where: ROLE, job: j.name, label: j.label, ok: L.ok, ms: L.ms, what: String(what).slice(0, 300), ...extra }) + '\n');
    logLast.set(j.name, { what, at: L.at, n: 0 });
  } catch { /* never let logging break a job */ }
}
// the newest lines first (both files), for the Job log page
function readLog(limit = 300) {
  const fs = require('fs'), f = LOG_FILE(), out = [];
  for (const file of [f, f + '.1']) { let t = ''; try { t = fs.readFileSync(file, 'utf8'); } catch { continue; } const ls = t.trim().split('\n'); for (let i = ls.length - 1; i >= 0 && out.length < limit; i--) { try { out.push(JSON.parse(ls[i])); } catch {} } if (out.length >= limit) break; }
  return out;
}

// the last few runs, for the Background work page. Jobs that run every second in small steps (backfills, indexes)
// would push everything out, so a run within 10 s of the one before replaces it, and adds to its count
function keep(j) {
  const h = j.history, top = h[0], L = j.last;
  if (top && L.at - top.at < 10e3 && top.ok === L.ok) { top.n = (top.n || 1) + 1; top.ms += L.ms; top.at = L.at; top.note = L.note || top.note; top.error = L.error; }
  else { h.unshift({ ...L, n: 1 }); if (h.length > 8) h.length = 8; }
}
function item(j, where) {
  const now = Date.now();
  return { name: j.name, label: j.label, where, heavy: j.heavy, quiet: j.quiet, hours: j.hours,
    state: j.running ? 'running' : j.paused ? 'paused' : j.stopped ? (j.finished ? 'finished' : 'stopped') : (j.waiting && now >= j.next) ? 'waiting' : 'scheduled',
    waiting: j.running || j.stopped || j.paused || now < j.next ? null : j.waiting, next: j.stopped || j.running || j.paused ? null : j.next, runs: j.runs, fails: j.fails, last: j.last,
    runAt: j.running ? j.runAt : null, progress: j.progress && Date.now() - j.progress.at < 24 * 3600e3 ? j.progress : null,
    every: typeof j.every === 'number' ? j.every : null, base: typeof j.base === 'number' ? j.base : null, changed: !!loadPrefs().every[j.name], soon: j.force, history: j.history };
}
function list(where = 'app') { return [...jobs.values()].map(j => item(j, where)); }
function control(name, { action, every } = {}, where = 'app') {
  // every paused job in this process at once
  if (name === '__all' && action === 'resume') { const pf = loadPrefs(); let n = 0; for (const j of jobs.values()) if (j.paused) { j.paused = false; n++; } pf.paused = []; savePrefs(); setImmediate(tick); return { resumed: n }; }
  const j = jobs.get(name); if (!j) return null;
  const pf = loadPrefs();
  if (action === 'run') { j.paused = false; j.stopped = false; j.finished = null; j.force = true; j.next = Date.now(); pf.paused = pf.paused.filter(n => n !== name); savePrefs(); setImmediate(tick); }
  else if (action === 'pause') { j.paused = true; j.force = false; j.waiting = null; if (!pf.paused.includes(name)) pf.paused.push(name); savePrefs(); }
  else if (action === 'resume') { j.paused = false; pf.paused = pf.paused.filter(n => n !== name); savePrefs(); if (j.next < Date.now()) setImmediate(tick); }
  else if (action === 'every') {
    if (typeof j.base !== 'number' || j.base < 60e3) throw Object.assign(new Error('This one runs in small steps; its pace is set by the work.'), { code: 400 });
    const v = +every;
    if (!v || v === j.base) { delete pf.every[name]; j.every = j.base; }
    else if (v < 60e3 || v > 30 * 86400e3) throw Object.assign(new Error('Pick between a minute and a month.'), { code: 400 });
    else { pf.every[name] = v; j.every = v; }
    savePrefs();
    // the next run moves to match (never later than it was due)
    const last = (j.last && j.last.at) || Date.now(); j.next = Math.max(Date.now() + 1000, Math.min(j.next, last + j.every));
  } else throw Object.assign(new Error('Unknown action'), { code: 400 });
  return item(j, where);
}

module.exports = { settings, setSettings, ROLE, SPLIT, mine, readLog, add, stop, soon, progress, touch, inUse, list, control, _tick: tick, QUIET_MS };
