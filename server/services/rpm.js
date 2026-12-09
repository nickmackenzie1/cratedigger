'use strict';
/* RPM Canada, 1964–2000 (2026-12-05, user picked "1": read the scans on the box). Library and Archives Canada only has
   RPM's charts as scanned pages; github.com/cdrini/rpmd put all 10,534 of them on archive.org as one zip
   (archive.org/details/rpm_dataset). This reads them one page at a time, without downloading the whole 840 MB:
   - the zip's own index (its last few kilobytes, then the central directory) lists every page, named
     "1965/1965-02-15 - v1no18 - Top Singles - id7810.pdf"; the Top Singles pages are kept in rpm_pages;
   - one page is fetched by its byte range and unzipped (zlib), its text read with pdftotext, or, for a scan with no
     text in it, with tesseract on the page drawn at 300 dpi by pdftoppm (both in the image since 0.13.25);
   - the text is messy, and the layout changed many times over 36 years, so Ollama (or Claude) reads it into rows of
     position, title and artist. That's plumbing: every title and name must be found in the page's own text, or the
     row is dropped, and a page with gaps is marked "to check" with a link to the scan, so you can see the original.
   Rows go into charts.db as the chart 'rpm', next to the Billboard charts, so peaks, the Charts page and Trends
   (Canada vs US) use them like any other chart. A few pages each run, all day, until it's through (a day or two). */
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { execFile } = require('child_process');
const SK = require('../lib/songkey');
const sched = require('../lib/scheduler');

const ZIP = () => (process.env.RPM_ZIP || 'https://archive.org/download/rpm_dataset/rpm_charts_pages.zip');
const KINDS = () => (process.env.RPM_CHARTS || 'Top Singles').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
const CH = () => require('./charts');
const fake = () => !!process.env.RPM_ZIP;
const UA = 'Stereo/1 (self-hosted music app; https://github.com/nickmackenzie1/cratedigger)';

function open() {
  const d = CH().open();
  d.exec(`CREATE TABLE IF NOT EXISTS rpm_pages (name TEXT PRIMARY KEY, week TEXT NOT NULL, chart TEXT NOT NULL, id TEXT, at INTEGER, csize INTEGER, method INTEGER,
      status TEXT NOT NULL DEFAULT 'todo', how TEXT, entries INTEGER, missing INTEGER, note TEXT, text TEXT, read_at INTEGER) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS rpm_pages_status ON rpm_pages(status, week);`);
  return d;
}
const meta = (k, v) => { const d = open(); if (v === undefined) return (d.prepare('SELECT v FROM ch_meta WHERE k = ?').get(k) || {}).v ?? null; d.prepare('INSERT INTO ch_meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v').run(k, String(v)); };

// a byte range of the zip (archive.org answers ranges; a redirect to its storage server is followed)
async function range(spec, max) {
  const headers = { Range: 'bytes=' + spec, 'Accept-Encoding': 'identity', 'User-Agent': UA };
  if (fake()) { const r = await fetch(ZIP(), { headers, signal: AbortSignal.timeout(60000) }); if (r.status !== 206 && r.status !== 200) throw new Error('HTTP ' + r.status); return Buffer.from(await r.arrayBuffer()); }
  const r = await require('../lib/net').safeFetch(ZIP(), { headers, timeout: 120000 }, max);
  return r.buf;
}
// the zip's index: every page's name, where it starts and how it's packed
async function index() {
  const tail = await range('-70000', 200 * 1024);
  let e = -1; for (let i = tail.length - 22; i >= 0; i--) if (tail.readUInt32LE(i) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new Error('not a zip (no end record)');
  const count = tail.readUInt16LE(e + 10), size = tail.readUInt32LE(e + 12), at = tail.readUInt32LE(e + 16);
  const cd = await range(`${at}-${at + size - 1}`, size + 1024);
  const out = []; let p = 0;
  for (let n = 0; n < count && p + 46 <= cd.length; n++) {
    if (cd.readUInt32LE(p) !== 0x02014b50) break;
    const method = cd.readUInt16LE(p + 10), csize = cd.readUInt32LE(p + 20), nl = cd.readUInt16LE(p + 28), xl = cd.readUInt16LE(p + 30), cl = cd.readUInt16LE(p + 32), off = cd.readUInt32LE(p + 42);
    out.push({ name: cd.slice(p + 46, p + 46 + nl).toString('utf8'), method, csize, at: off });
    p += 46 + nl + xl + cl;
  }
  return out;
}
// "1965/1965-02-15 - v1no18 - Top Singles - id7810.pdf"
const parseName = n => { const m = /(\d{4}-\d\d-\d\d) - ([^/]*?) - (.+?) - id(\w+)\.pdf$/i.exec(n); return m ? { week: m[1], issue: m[2], chart: m[3].trim(), id: m[4] } : null; };
async function member(row) {
  const head = await range(`${row.at}-${row.at + 29}`, 1024);
  if (head.readUInt32LE(0) !== 0x04034b50) throw new Error('page not found in the zip');
  const start = row.at + 30 + head.readUInt16LE(26) + head.readUInt16LE(28);
  const data = await range(`${start}-${start + row.csize - 1}`, row.csize + 1024);
  return row.method === 8 ? zlib.inflateRawSync(data) : data;
}

// ---- reading a page ----
const run = (cmd, args, opts = {}) => new Promise((ok, no) => execFile(cmd, args, { maxBuffer: 32 * 1024 * 1024, timeout: 180000, ...opts }, (e, out) => (e ? no(e) : ok(String(out)))));
let toolsOk = null;
async function tools() {
  if (toolsOk !== null) return toolsOk;
  try { await run('pdftotext', ['-v']); await run('tesseract', ['--version']); await run('pdftoppm', ['-v']); toolsOk = true; } catch (e) { toolsOk = e.code !== 'ENOENT'; }
  return toolsOk;
}
const letters = t => (String(t).match(/[A-Za-z]/g) || []).length;
async function textOf(pdf) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rpm-')), f = path.join(dir, 'p.pdf');
  try {
    fs.writeFileSync(f, pdf);
    let t = ''; try { t = await run('pdftotext', ['-layout', f, '-']); } catch {}
    if (letters(t) > 400) return { text: t, how: 'text' };
    await run('pdftoppm', ['-r', '300', '-gray', '-png', f, path.join(dir, 'pg')]);
    const pngs = fs.readdirSync(dir).filter(x => x.endsWith('.png')).sort();
    const parts = []; for (const png of pngs) parts.push(await run('tesseract', [path.join(dir, png), 'stdout', '--psm', '6']));
    return { text: parts.join('\n'), how: 'ocr' };
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
// the AI's rows, kept only where the words are on the page
const words = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').match(/[a-z0-9]+/g) || [];
function onPage(value, bag) {
  const w = words(value).filter(x => x.length > 1 || /\d/.test(x)); if (!w.length) return false;
  const miss = w.filter(x => !bag.has(x)).length;
  return miss === 0 || (w.length >= 3 && miss === 1);
}
const tidy = s => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s === s.toUpperCase() && /[A-Z]{3}/.test(s) ? s.toLowerCase().replace(/(^|[\s(\-"/.&])([a-z])/g, (m, a, b) => a + b.toUpperCase()).replace(/'([A-Z])/g, (m, b) => "'" + b.toLowerCase()) : s; };
const PROMPT = `Below is the text of one page of RPM, a weekly Canadian music magazine: a chart, read from a scan, so some letters are wrong and the columns may be jumbled.
List every chart entry on the page: its position this week, the song's title and the artist.
Answer with JSON only, a list like [{"pos":1,"title":"…","artist":"…"}].
Copy each title and artist exactly as written in the text, letter for letter; don't correct spelling or add anything. Leave out headings, record labels and catalogue numbers, and last week's position or weeks on the chart.
If the page has no chart entries, answer [].

`;
async function parse(text) {
  const ai = await import(require('url').pathToFileURL(path.join(__dirname, 'radar', 'lib', 'ai.mjs')).href);
  if (!ai.hasAI()) return null;
  const bag = new Set(words(text)), lines = text.split('\n'), chunks = [];
  // long pages in halves, so the answer fits
  for (let i = 0, cur = []; i <= lines.length; i++) { if (i === lines.length || cur.join('\n').length > 7000) { if (cur.length) chunks.push(cur.join('\n')); cur = []; } if (i < lines.length) cur.push(lines[i]); }
  const rows = new Map(); let dropped = 0;
  for (const c of chunks) {
    let out; try { out = ai.parseJson(await ai.askAI(PROMPT + c, 4000, 'rpm')); } catch (e) { if (/Ollama|HTTP|fetch|ECONN|time/i.test(e.message)) throw e; out = []; }
    for (const r of Array.isArray(out) ? out : []) {
      const pos = parseInt(r && r.pos, 10);
      if (!(pos >= 1 && pos <= 120) || rows.has(pos)) continue;
      if (!onPage(r.title, bag) || !onPage(r.artist, bag)) { dropped++; continue; }
      rows.set(pos, { pos, title: tidy(r.title), artist: tidy(r.artist) });
    }
  }
  const list = [...rows.values()].sort((a, b) => a.pos - b.pos);
  try { const id = ai.last && ai.last.id; if (id) ai.kept(id, `${list.length} rows kept${dropped ? `, ${dropped} dropped (not on the page)` : ''}`); } catch {}
  return { list, dropped };
}
// gaps: the positions between the first and last found that are missing
function gaps(list) { if (!list.length) return 0; const lo = list[0].pos, hi = list[list.length - 1].pos; return hi - lo + 1 - list.length + (lo > 1 ? lo - 1 : 0); }
function save(page, list) {
  const d = open(), ins = d.prepare('INSERT OR REPLACE INTO ch_entries (chart, week, pos, title, artist, k, ak, last, peak, weeks) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL)');
  d.exec('BEGIN');
  try { for (const r of list) ins.run('rpm', page.week, r.pos, r.title, r.artist, SK.songKey(r.artist, r.title), SK.artistKey(r.artist)); d.exec('COMMIT'); }
  catch (e) { try { d.exec('ROLLBACK'); } catch {} throw e; }
}

// ---- the job ----
async function step() {
  const d = open();
  if (!(await tools())) return { done: true, note: 'RPM: needs pdftotext and tesseract (in the image from 0.13.25)' };
  if (!meta('rpm:indexed')) {
    const all = await index(), kinds = KINDS(), up = d.prepare('INSERT OR IGNORE INTO rpm_pages (name, week, chart, id, at, csize, method) VALUES (?, ?, ?, ?, ?, ?, ?)');
    let n = 0; d.exec('BEGIN');
    try { for (const e of all) { const p = parseName(e.name); if (!p || !kinds.includes(p.chart.toLowerCase())) continue; up.run(e.name, p.week, p.chart, p.id, e.at, e.csize, e.method); n++; } d.exec('COMMIT'); }
    catch (er) { try { d.exec('ROLLBACK'); } catch {} throw er; }
    meta('rpm:indexed', Date.now());
    return { again: 2000, note: `RPM: ${all.length.toLocaleString('en-CA')} pages in the archive, ${n.toLocaleString('en-CA')} of them ${kinds.join(', ')}` };
  }
  const ai = await import(require('url').pathToFileURL(path.join(__dirname, 'radar', 'lib', 'ai.mjs')).href);
  if (!ai.hasAI()) return { done: true, note: 'RPM: waits for Ollama or Claude to read the pages' };
  const per = +process.env.RPM_PER_STEP || 3, todo = d.prepare("SELECT * FROM rpm_pages WHERE status = 'todo' ORDER BY week, name LIMIT ?").all(per);
  const total = d.prepare('SELECT COUNT(*) AS n FROM rpm_pages').get().n, left = d.prepare("SELECT COUNT(*) AS n FROM rpm_pages WHERE status = 'todo'").get().n;
  if (!todo.length) {
    if (meta('rpm:dirty')) { await CH().summarize(); meta('rpm:dirty', ''); }
    return { done: true, note: `RPM: all ${total.toLocaleString('en-CA')} pages read` };
  }
  const set = d.prepare('UPDATE rpm_pages SET status = ?, how = ?, entries = ?, missing = ?, note = ?, text = ?, read_at = ? WHERE name = ?');
  const notes = [];
  for (const [i, p] of todo.entries()) {
    sched.progress('rpm', { done: total - left + i, total, unit: 'pages', what: `${p.chart}, ${p.week}` });
    let t;
    try { t = await textOf(await member(p)); } catch (e) { set.run('failed', null, 0, 0, e.message.slice(0, 200), null, Date.now(), p.name); notes.push(`${p.week}: couldn't read (${e.message})`); continue; }
    let r;                                // an AI that stops answering or is too slow: the page waits for next time
    try { r = await parse(t.text); } catch (e) { if (/Ollama|fetch|time|ECONN|UND_ERR/i.test(e.message)) return { again: 30 * 60e3, note: `RPM: Ollama was busy or too slow (${e.message.slice(0, 80)}); trying again in half an hour` }; throw e; }
    if (!r) return { done: true, note: 'RPM: waits for Ollama or Claude to read the pages' };
    const miss = gaps(r.list), check = r.list.length < 10 || miss > Math.max(3, r.list.length * 0.1);
    set.run(check ? 'check' : 'read', t.how, r.list.length, miss, r.dropped ? `${r.dropped} rows dropped (not on the page)` : null, t.text.slice(0, 60000), Date.now(), p.name);
    if (r.list.length) { save(p, r.list); meta('rpm:dirty', 1); }
    notes.push(`${p.week}: ${r.list.length} rows${miss ? `, ${miss} missing` : ''}`);
  }
  // the summary (peaks) every so often, and at the end
  const n = +(meta('rpm:since') || 0) + todo.length; meta('rpm:since', n);
  if (n >= 100) { await CH().summarize(); meta('rpm:since', 0); meta('rpm:dirty', ''); }
  return { again: +process.env.RPM_GAP_MS || 4000, note: `RPM: ${notes.join('; ')}` };
}

// ---- for the Charts page ----
const scan = name => ZIP() + '/' + name.split('/').map(encodeURIComponent).join('/');
function status() {
  const d = open(), by = Object.fromEntries(d.prepare('SELECT status, COUNT(*) AS n FROM rpm_pages GROUP BY status').all().map(r => [r.status, r.n]));
  const total = Object.values(by).reduce((a, b) => a + b, 0);
  const span = d.prepare("SELECT MIN(week) AS first, MAX(week) AS last FROM rpm_pages WHERE status IN ('read', 'check')").get() || {};
  const toCheck = d.prepare("SELECT name, week, chart, how, entries, missing, note FROM rpm_pages WHERE status IN ('check', 'failed') ORDER BY week LIMIT 200").all().map(r => ({ ...r, scan: scan(r.name) }));
  return { total, read: by.read || 0, check: by.check || 0, failed: by.failed || 0, todo: by.todo || 0, first: span.first || null, last: span.last || null, indexed: !!meta('rpm:indexed'), toCheck };
}
// the pages behind a week, with their scans
function pagesFor(week) { return open().prepare('SELECT name, status, how, entries, missing FROM rpm_pages WHERE week = ? ORDER BY name').all(String(week || '')).map(r => ({ ...r, scan: scan(r.name) })); }
// read a page again (after a better model, or when it looked wrong)
function again(name) {
  const d = open(), p = d.prepare('SELECT week FROM rpm_pages WHERE name = ?').get(String(name || '')); if (!p) return { error: 'No such page' };
  d.prepare("UPDATE rpm_pages SET status = 'todo' WHERE name = ?").run(name); return { ok: true };
}
if (process.env.RPM === '1' || (!process.env.CI && process.env.RPM !== '0')) {
  sched.add('rpm', step, { label: 'Charts: reading RPM Canada (1964–2000) from the scans, a few pages at a time', heavy: true, quiet: true, every: 6 * 3600e3, first: +process.env.RPM_DELAY || 25 * 60e3, retry: 3600e3 });
}
module.exports = { step, status, pagesFor, again, index, parseName, onPage, words, tidy, gaps };
