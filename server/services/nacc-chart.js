'use strict';
/* NACC, the North American College and Community radio chart (user, 2026-12-09): the albums college and community
   stations in the US and Canada play most, weekly. naccchart.com shows the top 30 for free (the full 200 is for paid
   subscribers, so Stereo keeps the free 30). The page holds only the current week, so the history grows from the week
   this first runs. Saved into charts.db as 'nacc', beside the other charts. */
const sched = require('../lib/scheduler');
const SK = require('../lib/songkey');
const CH = () => require('./charts');
const URL_ = () => process.env.NACC_URL || 'https://naccchart.com/charts/';
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

const ent = s => String(s || '').replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
  .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
const text = s => ent(String(s || '').replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim();
// "AVALANCHES, THE" → "THE AVALANCHES"
const turn = a => { const m = /^(.+),\s*(the|a|an)$/i.exec(a); return m ? `${m[2]} ${m[1]}` : a; };
// "WEEK ENDING DECEMBER 08" has no year: this year, or last year when that date is still ahead (a January page)
function weekOf(html, now = new Date()) {
  const m = /WEEK ENDING\s+([A-Z]+)\s+(\d{1,2})/i.exec(text(html)); if (!m) return null;
  const mo = MONTHS.indexOf(m[1].toLowerCase()); if (mo < 0) return null;
  let y = now.getUTCFullYear(); if (Date.UTC(y, mo, +m[2]) > now.getTime() + 7 * 864e5) y--;
  return `${y}-${String(mo + 1).padStart(2, '0')}-${String(+m[2]).padStart(2, '0')}`;
}
function parse(html, now) {
  const body = (/<tbody\b[^>]*>([\s\S]*?)<\/tbody>/i.exec(html) || [])[1] || '', rows = [];
  for (const tr of body.split(/<tr\b[^>]*>/i).slice(1)) {
    const td = [...tr.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(x => text(x[1]));
    if (td.length < 4 || !/^\d+$/.test(td[0])) continue;
    let artist = turn(td[2]), title = td[3];
    if (/^various( artists)?$/i.test(title)) [artist, title] = ['Various Artists', td[2]];   // a compilation: the record is in the artist column
    if (!artist || !title) continue;
    rows.push({ pos: +td[0], last: /^\d+$/.test(td[1]) ? +td[1] : null, artist, title, label: td[4] || null });
  }
  return { week: weekOf(html, now), rows };
}
async function get(url) {
  if (/^https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(url)) { const r = await fetch(url, { signal: AbortSignal.timeout(30000) }); if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); }
  const { safeFetch } = require('../lib/net');
  const r = await safeFetch(url, { headers: { 'User-Agent': 'Stereo/1 (self-hosted music app; personal use)' }, timeout: 30000 }, 4 * 1024 * 1024);
  return r.buf.toString('utf8');
}
const meta = (k, v) => { const d = CH().open(); if (v === undefined) { const r = d.prepare('SELECT v FROM ch_meta WHERE k = ?').get(k); return r ? r.v : null; } d.prepare('INSERT OR REPLACE INTO ch_meta (k, v) VALUES (?, ?)').run(k, String(v)); };
async function step() {
  const { week, rows } = parse(await get(URL_()));
  if (!week || rows.length < 10) throw new Error('NACC: no chart found on the page');
  if (meta('nacc:newest') === week) return { done: true, note: `NACC: week ending ${week} already saved` };
  const d = CH().open(), ins = d.prepare('INSERT OR REPLACE INTO ch_entries (chart, week, pos, title, artist, k, ak, last, peak, weeks) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL)');
  d.exec('BEGIN');
  try { for (const r of rows) ins.run('nacc', week, r.pos, r.title, r.artist, SK.songKey(r.artist, r.title), SK.artistKey(r.artist), r.last); d.exec('COMMIT'); }
  catch (e) { d.exec('ROLLBACK'); throw e; }
  meta('nacc:newest', week); await CH().summarize();
  return { done: true, note: `NACC: week ending ${week}, ${rows.length} albums` };
}
if (process.env.NACC === '1' || (!process.env.CI && process.env.NACC !== '0' && process.env.CHARTS !== '0')) {
  sched.add('nacc-chart', step, { label: 'Charts: NACC college and community radio, top 30 albums (weekly)', quiet: true, every: 24 * 3600e3, first: +process.env.NACC_DELAY || 45 * 60e3, retry: 6 * 3600e3 });
}
module.exports = { parse, weekOf, step };
