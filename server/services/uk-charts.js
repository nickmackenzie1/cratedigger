'use strict';
/* The UK Official Singles and Albums Charts (user, 2026-12-09: "more charts ... catch acts that hit outside the US").
   Read from officialcharts.com's weekly pages: any date opens the chart week holding it, and the page's title says
   which week that is ("Official Singles Chart on 6/5/2012"). Each entry: position, title, artist (in capitals, as the
   site prints them), last week, peak and weeks on chart. Saved into charts.db beside Billboard and RPM
   (chart 'uk_singles' / 'uk_albums'), so song and artist pages and "heard it first" see them.
   One page every 20 s, newest first, back to 2001 (KEXP's history starts then), then the new week each week. */
const sched = require('../lib/scheduler');
const SK = require('../lib/songkey');
const CH = () => require('./charts');
const BASE = () => (process.env.UK_CHARTS_BASE || 'https://www.officialcharts.com').replace(/\/$/, '');
const FROM = () => process.env.UK_CHARTS_FROM || '2001-01-01';
const UK = { uk_singles: { path: 'singles-chart', id: '7501', label: 'Singles' }, uk_albums: { path: 'albums-chart', id: '7502', label: 'Albums' },
  // added 2026-12-09 (user: "yes" to the indie and vinyl charts); the vinyl chart starts in 2015
  uk_indie_albums: { path: 'independent-albums-chart', id: '131', label: 'Independent albums' }, uk_vinyl_albums: { path: 'vinyl-albums-chart', id: '9', label: 'Vinyl albums', from: '2015-05-01' } };
const fromOf = c => (UK[c].from && UK[c].from > FROM() ? UK[c].from : FROM());

const ent = s => String(s || '').replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
  .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').trim();
// one weekly page → { week: 'YYYY-MM-DD', rows: [{ pos, title, artist, last, peak, weeks }] }
function parse(html) {
  const t = ent((html.match(/<title>([^<]*)<\/title>/i) || [])[1] || ''), m = /on (\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(t);
  const week = m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : null;
  const rows = [], seen = new Set();
  // every entry carries data-item="item-…" (number 1's block has another class first: "primis chart-item")
  for (const part of html.split('data-item="item-').slice(1)) {
    const pos = +((part.match(/<strong>(\d+)<\/strong>/) || [])[1] || 0);
    // names can hold tags (FAR EAST MOVEMENT/<wbr>BIEBER)
    const strip = x => ent(String(x || '').replace(/<[^>]*>/g, ''));
    const title = strip((part.match(/class="chart-name[\s\S]*?<span>((?:(?!<\/span>)[\s\S])*)<\/span>\s*<\/a>/) || [])[1]);
    const artist = strip((part.match(/class="chart-artist[^>]*>\s*<span>([\s\S]*?)<\/span>\s*<\/a>/) || [])[1]);
    if (!pos || !title || !artist || seen.has(pos)) continue; seen.add(pos);
    const num = re => { const v = (part.match(re) || [])[1]; return /^\d+$/.test(v || '') ? +v : null; };
    rows.push({ pos, title, artist, last: num(/LW:\s*<span[^>]*>([^<]+)<\/span>/), peak: num(/Peak:\s*<span[^>]*>([^<]+)<\/span>/), weeks: num(/Weeks:\s*<span[^>]*>([^<]+)<\/span>/) });
  }
  return { week, rows };
}
async function get(url) {
  if (/^https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(url)) { const r = await fetch(url, { signal: AbortSignal.timeout(60000) }); if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); }
  const { safeFetch } = require('../lib/net');
  const r = await safeFetch(url, { headers: { 'User-Agent': 'Stereo/1 (self-hosted music app; personal use)' }, timeout: 60000 }, 4 * 1024 * 1024);
  return r.buf.toString('utf8');
}
const ymd = s => s.replace(/-/g, '');
const back7 = d => new Date(Date.parse(d + 'T12:00:00Z') - 7 * 864e5).toISOString().slice(0, 10);
const today = () => new Date().toISOString().slice(0, 10);
const meta = (k, v) => { const d = CH().open(); if (v === undefined) { const r = d.prepare('SELECT v FROM ch_meta WHERE k = ?').get(k); return r ? r.v : null; } d.prepare('INSERT OR REPLACE INTO ch_meta (k, v) VALUES (?, ?)').run(k, String(v)); };

async function readWeek(chart, date) {
  const c = UK[chart], { week, rows } = parse(await get(`${BASE()}/charts/${c.path}/${ymd(date)}/${c.id}/`));
  if (!week || !rows.length) return { week, saved: 0 };
  const d = CH().open(), ins = d.prepare('INSERT OR REPLACE INTO ch_entries (chart, week, pos, title, artist, k, ak, last, peak, weeks) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  d.exec('BEGIN');
  try { for (const r of rows) ins.run(chart, week, r.pos, r.title, r.artist, SK.songKey(r.artist, r.title), SK.artistKey(r.artist), r.last, r.peak, r.weeks); d.exec('COMMIT'); }
  catch (e) { d.exec('ROLLBACK'); throw e; }
  meta('uk:dirty', 1);
  return { week, saved: rows.length };
}
// a page a run: the newest week of each chart once a week, else one more week back (singles and albums take turns)
async function step() {
  const out = [];
  for (const chart of Object.keys(UK)) {
    const newest = meta(`uk:${chart}:newest`);
    if (!newest || Date.now() - +(meta(`uk:${chart}:newest_at`) || 0) > 6 * 864e5) {
      // one chart's page failing (moved, a bad day) doesn't hold up the others; it's tried again tomorrow
      let r; try { r = await readWeek(chart, today()); } catch (e) { out.push(`${UK[chart].label}: ${e.message}`); continue; }
      meta(`uk:${chart}:newest`, r.week || ''); meta(`uk:${chart}:newest_at`, Date.now());
      if (!meta(`uk:${chart}:back`) && r.week) meta(`uk:${chart}:back`, back7(r.week));
      out.push(`${UK[chart].label} ${r.week}: ${r.saved}`);
    }
  }
  const todo = Object.keys(UK).filter(c => meta(`uk:${c}:back`) && meta(`uk:${c}:back`) >= fromOf(c)).sort((a, b) => (meta(`uk:${b}:back`) || '').localeCompare(meta(`uk:${a}:back`) || ''));
  if (todo.length) {
    const chart = todo[0], at = meta(`uk:${chart}:back`), r = await readWeek(chart, at);
    meta(`uk:${chart}:back`, back7(r.week && r.week <= at ? r.week : at));
    out.push(`${UK[chart].label} ${r.week || at}: ${r.saved}`);
    const n = +(meta('uk:since') || 0) + 1; meta('uk:since', n);
    if (n >= 100) { await CH().summarize(); meta('uk:since', 0); meta('uk:dirty', ''); }
    const left = todo.reduce((s, c) => s + Math.max(0, Math.round((Date.parse(meta(`uk:${c}:back`)) - Date.parse(fromOf(c))) / (7 * 864e5))), 0);
    sched.progress('uk-charts', { done: 0, total: left, unit: 'weeks to go', what: `UK charts: back to ${r.week || at}` });
    return { again: +process.env.UK_CHARTS_GAP || 20e3, note: 'UK charts: ' + out.join('; ') };
  }
  if (meta('uk:dirty')) { await CH().summarize(); meta('uk:dirty', ''); }
  return { done: true, note: out.length ? 'UK charts: ' + out.join('; ') : 'UK charts: up to date' };
}

if (process.env.UK_CHARTS === '1' || (!process.env.CI && process.env.UK_CHARTS !== '0' && process.env.CHARTS !== '0')) {
  sched.add('uk-charts', step, { label: 'Charts: UK Official Singles, Albums, Independent and Vinyl Albums (weekly; back to 2001 first)', heavy: true, quiet: true, every: 24 * 3600e3, first: +process.env.UK_CHARTS_DELAY || 35 * 60e3, retry: 3600e3 });
}
module.exports = { parse, readWeek, step, UK };
