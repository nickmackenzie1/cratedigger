'use strict';
/* Reading a page through a real browser on the box (user, 2026-12-09: "this is a personal app and i would go to those
   sites"). Some free, public sites answer a plain request with a bot check (Cloudflare's "Just a moment…"). With
   FlareSolverr running on the box (FLARESOLVERR_URL, like http://flaresolverr:8191/v1), Stereo asks it to open the page
   in a browser, as you would, and reads what it shows. Only after an ordinary read was met with a bot check; one page
   at a time, a few seconds apart. Never for paid gates (402, "pay to license") or pages behind a sign-in. */
const GAP = () => +process.env.FLARESOLVERR_GAP || 4000;
// Every page it opens is written down (2026-12-10, user: "where can i see flaresolver working… details of that log and
// what its doing"): DATA_DIR/logs/flaresolverr.jsonl, one line each — when, the page, why, how long, what FlareSolverr
// said ("Challenge solved!" / "Challenge not detected!"), the answer's status and size, or the error. Read by the
// Background work page's FlareSolverr tab (any process can write it: the year-end lists run in the jobs process).
const LOG = () => require('path').join(process.env.DATA_DIR || '/data', 'logs', 'flaresolverr.jsonl');
function note(x) {
  try { const fs = require('fs'), f = LOG(); fs.mkdirSync(require('path').dirname(f), { recursive: true });
    fs.appendFileSync(f, JSON.stringify(x) + '\n');
    const st = fs.statSync(f); if (st.size > 1024 * 1024) { const lines = fs.readFileSync(f, 'utf8').trim().split('\n'); fs.writeFileSync(f, lines.slice(-1500).join('\n') + '\n'); } } catch {}
}
function log(limit = 300) {
  try { return require('fs').readFileSync(LOG(), 'utf8').trim().split('\n').filter(Boolean).slice(-limit).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean).reverse(); } catch { return []; }
}
// is it there? FlareSolverr answers GET / with { msg: "FlareSolverr is ready!", version, userAgent }
async function status() {
  if (!on()) return { on: false };
  const base = String(process.env.FLARESOLVERR_URL).replace(/\/v1\/?$/, '/'), t0 = Date.now();
  try { const r = await fetch(base, { signal: AbortSignal.timeout(8000) }); const j = await r.json().catch(() => ({}));
    return { on: true, url: process.env.FLARESOLVERR_URL, ok: r.ok, ms: Date.now() - t0, msg: j.msg || null, version: j.version || null, userAgent: j.userAgent || null }; }
  catch (e) { return { on: true, url: process.env.FLARESOLVERR_URL, ok: false, ms: Date.now() - t0, error: e.cause && e.cause.code ? e.cause.code : e.message }; }
}
let chain = Promise.resolve(), lastAt = 0;
const on = () => !!process.env.FLARESOLVERR_URL;
function get(url, { timeout = 60000, why = '' } = {}) {
  const run = async () => {
    const wait = lastAt + GAP() - Date.now(); if (wait > 0) await new Promise(r => setTimeout(r, wait));
    const t0 = Date.now(), entry = { at: t0, url, host: (() => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } })(), why };
    try {
      // FlareSolverr is on your own network: fetched directly, like slskd and Navidrome
      const r = await fetch(process.env.FLARESOLVERR_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cmd: 'request.get', url, maxTimeout: timeout }), signal: AbortSignal.timeout(timeout + 15000) });
      const j = await r.json().catch(() => ({}));
      if (j.status !== 'ok' || !j.solution) throw new Error('FlareSolverr: ' + (j.message || 'HTTP ' + r.status));
      const s = j.solution;
      Object.assign(entry, { said: j.message || null, status: s.status, bytes: String(s.response || '').length, final: s.url && s.url !== url ? s.url : undefined, version: j.version || undefined });
      if (s.status === 402 || s.status === 401) throw new Error(`HTTP ${s.status}: a paid or signed-in page, left alone`);
      if (s.status >= 400) throw new Error('HTTP ' + s.status + ' (through FlareSolverr)');
      entry.ok = true;
      return { url: s.url || url, html: String(s.response || ''), via: 'browser' };
    } catch (e) { entry.ok = false; entry.error = e.cause && e.cause.code ? `${e.cause.code} (is FlareSolverr running?)` : e.message; throw e; }
    finally { lastAt = Date.now(); entry.ms = Date.now() - t0; note(entry); }
  };
  const p = chain.then(run, run); chain = p.catch(() => {}); return p;
}
module.exports = { on, get, status, log, note };
