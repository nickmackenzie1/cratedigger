'use strict';
/* Reading a page through a real browser on the box (user, 2026-12-09: "this is a personal app and i would go to those
   sites"). Some free, public sites answer a plain request with a bot check (Cloudflare's "Just a moment…"). With
   FlareSolverr running on the box (FLARESOLVERR_URL, like http://flaresolverr:8191/v1), Stereo asks it to open the page
   in a browser, as you would, and reads what it shows. Only after an ordinary read was met with a bot check; one page
   at a time, a few seconds apart. Never for paid gates (402, "pay to license") or pages behind a sign-in. */
const GAP = () => +process.env.FLARESOLVERR_GAP || 4000;
let chain = Promise.resolve(), lastAt = 0;
const on = () => !!process.env.FLARESOLVERR_URL;
function get(url, { timeout = 60000 } = {}) {
  const run = async () => {
    const wait = lastAt + GAP() - Date.now(); if (wait > 0) await new Promise(r => setTimeout(r, wait));
    try {
      // FlareSolverr is on your own network: fetched directly, like slskd and Navidrome
      const r = await fetch(process.env.FLARESOLVERR_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cmd: 'request.get', url, maxTimeout: timeout }), signal: AbortSignal.timeout(timeout + 15000) });
      const j = await r.json().catch(() => ({}));
      if (j.status !== 'ok' || !j.solution) throw new Error('FlareSolverr: ' + (j.message || 'HTTP ' + r.status));
      const s = j.solution;
      if (s.status === 402 || s.status === 401) throw new Error(`HTTP ${s.status}: a paid or signed-in page, left alone`);
      if (s.status >= 400) throw new Error('HTTP ' + s.status + ' (through FlareSolverr)');
      return { url: s.url || url, html: String(s.response || ''), via: 'browser' };
    } finally { lastAt = Date.now(); }
  };
  const p = chain.then(run, run); chain = p.catch(() => {}); return p;
}
module.exports = { on, get };
