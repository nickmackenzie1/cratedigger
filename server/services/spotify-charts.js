'use strict';
/* Spotify's weekly charts (user, 2026-12-09: "just do that for me"): Canada, the US, the UK and global, top 200 each.
   charts.spotify.com needs a Spotify sign-in, so Stereo reads them from kworb.net, which posts every country's
   Spotify weekly chart in full on a public page (credited on the Charts page). Kworb keeps only the latest week, so
   the history starts the day this runs and grows a week at a time. Saved into charts.db as 'sp_ca', 'sp_us',
   'sp_global' beside Billboard, RPM and the UK, so song and artist pages and "heard it first" see them. */
const sched = require('../lib/scheduler');
const SK = require('../lib/songkey');
const CH = () => require('./charts');
const BASE = () => (process.env.SPOTIFY_CHARTS_BASE || 'https://kworb.net/spotify/country').replace(/\/$/, '');
const SP = { sp_ca: 'ca', sp_us: 'us', sp_gb: 'gb', sp_global: 'global' };

const ent = s => String(s || '').replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
  .replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
const text = s => ent(String(s || '').replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim();
const int = s => { const v = String(s || '').replace(/[,\s]/g, ''); return /^\d+$/.test(v) ? +v : null; };
// one kworb weekly page → { week: 'YYYY-MM-DD', rows: [{ pos, artist, title, last, peak, weeks, streams }] }
function parse(html) {
  const m = /Weekly Chart[^<]*?(\d{4})\/(\d{2})\/(\d{2})/.exec(html), week = m ? `${m[1]}-${m[2]}-${m[3]}` : null;
  const body = (/<tbody\b[^>]*>([\s\S]*?)<\/tbody>/i.exec(html) || [])[1] || '';
  const rows = [];
  for (const tr of body.split(/<tr\b[^>]*>/i).slice(1)) {
    const td = [...tr.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(x => x[1]);
    if (td.length < 7) continue;
    const pos = int(text(td[0])); if (!pos) continue;
    // "<a artist>Artist</a> - <a track>Title</a>": the artist is everything before the track link
    const cell = td[2], ti = cell.search(/<a\b[^>]*href="[^"]*\/track\//i); if (ti < 0) continue;
    const artist = text(cell.slice(0, ti)).replace(/\s*-\s*$/, ''), title = text(cell.slice(ti));
    if (!artist || !title) continue;
    const move = text(td[1]), d = /^[+-]?\d+$/.test(move) ? +move : null;   // NEW, RE: no last week
    rows.push({ pos, artist, title, last: d == null ? null : pos + d, weeks: int(text(td[3])), peak: int(text(td[4])), streams: int(text(td[6])) });
  }
  return { week, rows };
}
async function get(url) {
  if (/^https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(url)) { const r = await fetch(url, { signal: AbortSignal.timeout(30000) }); if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); }
  const { safeFetch } = require('../lib/net');
  const r = await safeFetch(url, { headers: { 'User-Agent': 'Stereo/1 (self-hosted music app; personal use)' }, timeout: 30000 }, 4 * 1024 * 1024);
  return r.buf.toString('utf8');
}
const meta = (k, v) => { const d = CH().open(); if (v === undefined) { const r = d.prepare('SELECT v FROM ch_meta WHERE k = ?').get(k); return r ? r.v : null; } d.prepare('INSERT OR REPLACE INTO ch_meta (k, v) VALUES (?, ?)').run(k, String(v)); };

async function readWeek(chart) {
  const { week, rows } = parse(await get(`${BASE()}/${SP[chart]}_weekly.html`));
  if (!week || rows.length < 10) throw new Error(`${chart}: no chart found on the page`);
  if (meta(`sp:${chart}:newest`) === week) return { week, saved: 0 };
  const d = CH().open(), ins = d.prepare('INSERT OR REPLACE INTO ch_entries (chart, week, pos, title, artist, k, ak, last, peak, weeks) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  d.exec('BEGIN');
  try { for (const r of rows) ins.run(chart, week, r.pos, r.title, r.artist, SK.songKey(r.artist, r.title), SK.artistKey(r.artist), r.last, r.peak, r.weeks); d.exec('COMMIT'); }
  catch (e) { d.exec('ROLLBACK'); throw e; }
  meta(`sp:${chart}:newest`, week);
  return { week, saved: rows.length };
}
async function step() {
  const out = []; let saved = 0;
  for (const chart of (process.env.SPOTIFY_CHARTS_LIST || Object.keys(SP).join(',')).split(',').map(s => s.trim()).filter(c => SP[c])) {
    try { const r = await readWeek(chart); saved += r.saved; out.push(`${chart.slice(3).toUpperCase()} ${r.week}${r.saved ? ': ' + r.saved : ' (already saved)'}`); }
    catch (e) { out.push(`${chart.slice(3).toUpperCase()}: ${e.message}`); }
  }
  if (saved) await CH().summarize();
  return { done: true, note: 'Spotify charts: ' + out.join('; ') };
}

if (process.env.SPOTIFY_CHARTS === '1' || (!process.env.CI && process.env.SPOTIFY_CHARTS !== '0' && process.env.CHARTS !== '0')) {
  sched.add('spotify-charts', step, { label: 'Charts: Spotify weekly, Canada, US, UK and global (from kworb.net)', quiet: true, every: 24 * 3600e3, first: +process.env.SPOTIFY_CHARTS_DELAY || 40 * 60e3, retry: 3 * 3600e3 });
}
module.exports = { parse, readWeek, step, SP };
