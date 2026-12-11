'use strict';
/* Year-end lists (user, 2026-12-08: "all these websites are releasing top 10s for end of year… I would like it all"):
   every best-of list a site publishes, gathered whole, then checked against what this app already knows.
   - Sites: a few built in (Stereogum's year-in-review category, Arctic Drones, KCRW) and any you add. Each site's
     index pages are read for links to lists ("best", "top 50", "favourite", "albums you might have missed", with the
     year), and every list found is read once.
   - Reading a list, in order: its headings and list items ("10. Artist – Album (Label)"); the data the page carries
     for scripts (JSON-LD, Next.js), for pages built by script; and only then the AI, as plumbing: every artist and
     title it gives must be in the page's own words, or the row is dropped. A page with nothing readable is "not a list".
   - Nothing rewritten: each pick is shown as the site printed it, with the site's name and a link to the list.
   - Checked against: when KEXP first played the artist and the record or song, the other stations, Billboard,
     when Radar first spotted the artist, and whether it's in your music folder or Navidrome. */
const fs = require('fs');
const path = require('path');
const SK = require('../lib/songkey');
const sched = require('../lib/scheduler');
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', '..', 'data');
const FILE = path.join(DATA_DIR, 'yearlists.db');
// a season or a month ("The Best Albums of Spring 2026"): not a year-end list
const MONTH = /\b(january|february|march|april|may|june|july|august|september|october|november|december|winter|spring|summer)\b/i;
const UA = 'Stereo/1 (self-hosted music app; https://github.com/nickmackenzie1/cratedigger)';

// the year being gathered: this year from June on, last year before that (January still has last year's lists)
const thisYear = () => { if (+process.env.YL_YEAR) return +process.env.YL_YEAR; const d = new Date(); return d.getUTCMonth() >= 5 ? d.getUTCFullYear() : d.getUTCFullYear() - 1; };
const BUILT_IN = [
  { id: 'stereogum.com', name: 'Stereogum', start: ['https://stereogum.com/category/lists/year-in-review/{year}-in-review'] },
  { id: 'arcticdrones.net', name: 'Arctic Drones', start: ['https://arcticdrones.net/{year}/', 'https://arcticdrones.net/'] },
  { id: 'kcrw.com', name: 'KCRW', start: ['https://www.kcrw.com/pages/music-best-of-{year}'] },
  // added 2026-12-08 (user: "add those")
  { id: 'pitchfork.com', name: 'Pitchfork', start: ['https://pitchfork.com/features/lists-and-guides/'] },
  { id: 'npr.org', name: 'NPR Music', start: ['https://www.npr.org/music/'] },   // was /sections/music/ (404 by 2026-12-09)
  { id: 'thequietus.com', name: 'The Quietus', start: ['https://thequietus.com/columns/tq-charts/albums-of-the-year'] },
  { id: 'daily.bandcamp.com', name: 'Bandcamp Daily', start: ['https://daily.bandcamp.com/best-of-{year}'] },
  { id: 'kexp.org', name: 'KEXP', start: ['https://www.kexp.org/read/', 'https://www.kexp.org/countdowns/best-albums-of-{year}/'] },
  { id: 'exclaim.ca', name: 'Exclaim!', start: ['https://exclaim.ca/music'] },
  { id: 'cbc.ca', name: 'CBC Music', start: ['https://www.cbc.ca/music'] },
  // added 2026-12-09 (user). "list:" marks a start page that is itself a list (read even when it links to others)
  { id: 'thediscovertab.substack.com', name: 'The Discover Tab', start: ['list:https://thediscovertab.substack.com/p/year-end-list-{year}', 'https://thediscovertab.substack.com/archive'] },
  { id: 'post-trash.com', name: 'Post-Trash', start: ['list:https://post-trash.com/news/{year}/11/3/post-trashs-year-in-review-the-best-of-{year}', 'https://post-trash.com/news'] },
  // Album of the Year's own ranking of every publication's list (its summary page only, read the ordinary way; if
  // Cloudflare asks for a browser check, Stereo stops there: it doesn't get around a site's protection)
  { id: 'albumoftheyear.org', name: 'Album of the Year (all the lists combined)', start: ['list:https://www.albumoftheyear.org/list/summary/{year}/', 'https://www.albumoftheyear.org/lists.php?y={year}'] },   // + every publication's list (2026-12-09)
  { id: 'toosweetreviews.com', name: 'Too Sweet Reviews', start: ['list:https://www.toosweetreviews.com/yearinreview/songs{year}', 'list:https://www.toosweetreviews.com/yearinreview/albums{year}', 'https://www.toosweetreviews.com/yearinreview'] },
];

let db = null;
function open() {
  if (db) return db;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const { DatabaseSync } = require('node:sqlite');
  db = new DatabaseSync(FILE);
  try { db.exec('PRAGMA journal_mode=WAL'); } catch {}
  db.exec(`CREATE TABLE IF NOT EXISTS yl_sites (id TEXT PRIMARY KEY, name TEXT NOT NULL, start TEXT NOT NULL, mine INTEGER NOT NULL DEFAULT 0, off INTEGER NOT NULL DEFAULT 0, last INTEGER, note TEXT);
    CREATE TABLE IF NOT EXISTS yl_pages (url TEXT PRIMARY KEY, site TEXT NOT NULL, year INTEGER NOT NULL, title TEXT, kind TEXT, status TEXT NOT NULL DEFAULT 'todo', how TEXT,
      entries INTEGER, ranked INTEGER, dropped INTEGER, found INTEGER, read_at INTEGER, note TEXT);
    CREATE INDEX IF NOT EXISTS yl_pages_todo ON yl_pages(status, found);
    CREATE TABLE IF NOT EXISTS yl_entries (url TEXT NOT NULL, n INTEGER NOT NULL, pos INTEGER, artist TEXT NOT NULL, title TEXT NOT NULL, extra TEXT, kind TEXT,
      ak TEXT, k TEXT, PRIMARY KEY (url, n)) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS yl_entries_k ON yl_entries(k);
    CREATE TABLE IF NOT EXISTS canon (k TEXT PRIMARY KEY, ak TEXT, artist TEXT NOT NULL, title TEXT NOT NULL, year INTEGER, n INTEGER, lists TEXT NOT NULL) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS canon_ak ON canon(ak);`);
  const add = db.prepare('INSERT OR IGNORE INTO yl_sites (id, name, start) VALUES (?, ?, ?)');
  if (process.env.YL_BUILTIN !== '0') {
    const upd = db.prepare('UPDATE yl_sites SET start = ? WHERE id = ? AND mine = 0');
    for (const s of BUILT_IN) { add.run(s.id, s.name, JSON.stringify(s.start)); upd.run(JSON.stringify(s.start), s.id); }
  }
  // 2026-12-09: the stacked reader (Bandcamp, NPR) and the self-link fix: read again what gave no list, once
  try {
    if ((db.prepare('PRAGMA user_version').get() || {}).user_version < 1) {
      db.exec("DELETE FROM yl_pages WHERE status != 'read' AND (url LIKE '%?all-nav' OR url GLOB 'https://daily.bandcamp.com/best-of-[0-9][0-9][0-9][0-9]')");
      db.exec("UPDATE yl_pages SET status = 'todo', note = NULL WHERE status IN ('none', 'failed') AND COALESCE(note, '') NOT LIKE 'a season%' AND COALESCE(note, '') NOT LIKE 'left out%'");
      db.exec('PRAGMA user_version = 1');
    }
  } catch {}
  // lists for a season or a month already read before they were left out (2026-12-09) go too
  try {
    const off = db.prepare("UPDATE yl_pages SET status = 'none', note = 'a season or a month, not the year' WHERE url = ?");
    for (const r of db.prepare("SELECT url, title FROM yl_pages WHERE status = 'read'").all()) if (MONTH.test(String(r.title || '')) && !/\b(of the year|so far)\b/i.test(String(r.title))) off.run(r.url);
  } catch {}
  return db;
}

// ---- fetching (public sites through safeFetch; a test site on this machine only when the tests set it) ----
// a bot check (Cloudflare's "Just a moment…"): read through FlareSolverr on the box when it's set up (lib/browser-fetch.js,
// user 2026-12-09); without it, a plain note. A paid gate (402) is never read either way.
const BLOCKED = 'the site asks for a browser check (Cloudflare) before showing the page: set up FlareSolverr (Settings → keys) and Stereo reads it the way your browser would';
const challenged = html => /<title>\s*Just a moment|cf-chl-|challenges\.cloudflare\.com|cf_chl_opt/i.test(String(html).slice(0, 20000));
async function get(url) {
  const BF = require('../lib/browser-fetch');
  const viaBrowser = async why => { if (!BF.on()) { BF.note({ at: Date.now(), url, host: (() => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } })(), why: 'Year-end lists', ok: false, skipped: true, error: 'asked for a browser check; FlareSolverr isn\'t set up' }); throw new Error(why); } const r = await BF.get(url, { why: 'Year-end lists' }); if (challenged(r.html)) throw new Error('the browser check didn\'t clear (FlareSolverr)'); return r; };
  let r;
  try { r = await get1(url); }
  catch (e) { if (/\b(403|503)\b/.test(e.message) && !/browser check/.test(e.message)) return viaBrowser(`${e.message}: ${BLOCKED}`); throw e; }
  return challenged(r.html) ? viaBrowser(BLOCKED) : r;
}
async function get1(url) {
  const test = (process.env.YL_TEST_ORIGIN || '').split(',').filter(Boolean).find(o => url.startsWith(o));
  if (test) { const r = await fetch(url, { signal: AbortSignal.timeout(15000) }); if (!r.ok) throw new Error('HTTP ' + r.status); return { url: r.url || url, html: await r.text() }; }
  const r = await require('../lib/net').safeFetch(url, { headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml' }, timeout: 20000 }, 4 * 1024 * 1024);
  return { url: r.url, html: r.buf.toString('utf8') };
}

// ---- HTML to text, without a parser ----
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“' };
const unent = s => String(s || '').replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) => e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1)) : (ENT[e.toLowerCase()] ?? m));
const strip = s => unent(String(s || '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
const noScripts = html => String(html).replace(/<(script|style|noscript|svg)\b[\s\S]*?<\/\1>/gi, ' ');
function titleOf(html) {
  const og = /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)/i.exec(html) || /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title/i.exec(html);
  const h1 = /<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(html), t = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  return strip((og && og[1]) || (h1 && h1[1]) || (t && t[1]) || '').slice(0, 200);
}
// the page's visible text, one block per line (for the AI and for "is it on the page")
function textOf(html) {
  return unent(noScripts(html).replace(/<(br|\/p|\/li|\/h\d|\/div|\/tr|\/blockquote)\b[^>]*>/gi, '\n').replace(/<[^>]*>/g, ' '))
    .split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
}
// the lines a list entry is usually written in: headings, list items, bold lines
function blocks(html) {
  const out = [], re = /<(h[2-5]|li|strong|b|dt)\b[^>]*>([\s\S]*?)<\/\1>/gi; let m;
  const body = noScripts(html);
  while ((m = re.exec(body))) { const t = strip(m[2]); if (t && t.length < 300) out.push(t); }
  return out;
}
// tables (KEXP's lists: rank | artist | album | label), one line per row in the same shape as a heading
function tableLines(html) {
  const out = [], re = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi; let m;
  while ((m = re.exec(noScripts(html)))) {
    if (/<th\b/i.test(m[1]) && !/<td\b/i.test(m[1])) continue;
    const cells = [...m[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(c => strip(c[1]));
    if (cells.length < 2 || /^(rank|#|artist)$/i.test(cells[0])) continue;
    const num = /^\d{1,3}\.?$/.test(cells[0]), [pos, artist, title, extra] = num ? [parseInt(cells[0], 10), cells[1], cells[2], cells[3]] : [null, cells[0], cells[1], cells[2]];
    if (artist && title) out.push(`${pos != null ? pos + '. ' : ''}${artist} – ${title}${extra ? ` (${extra})` : ''}`);
  }
  return out;
}
// "stacked" entries (2026-12-09): one short block split by line breaks, an optional number, the artist, then the title
// in italics. Bandcamp Daily: <h3>Artist<br><a><em>Album</em></a></h3>; NPR: <p><strong>1.</strong><br><strong>Artist</strong><br><em>Album</em></p>.
// NPR's songs: the title in quotes. Only blocks whose last part is in italics or quotes, so ordinary paragraphs with a line break aren't read as picks.
function stackedLines(html) {
  const out = [], re = /<(p|h[2-5]|li|div)\b[^>]*>((?:(?!<\/?\1\b)[\s\S]){1,600}?)<\/\1>/gi; let m;
  while ((m = re.exec(noScripts(html)))) {
    const parts = m[2].split(/<br\s*\/?>/i).map(x => x.trim()).filter(x => strip(x));
    if (parts.length < 2 || parts.length > 3) continue;
    const last = parts[parts.length - 1]; if (!/<(em|i)\b/i.test(last) && !/^["“][^"“”]{1,140}["”]$/.test(strip(last))) continue;   // an album in italics, a song in quotes
    const txt = parts.map(strip); if (txt.some(t => t.length > 140)) continue;
    let pos = null; if (txt.length === 3) { const n = /^#?(\d{1,3})\.?$/.exec(txt[0]); if (!n) continue; pos = +n[1]; txt.shift(); }
    if (/^\d+\.?$/.test(txt[0])) continue;
    out.push(`${pos != null ? pos + '. ' : ''}${txt[0]} – ${txt[1]}`);
  }
  return out;
}
// the number on its own line just before each heading (2026-12-10, Stereogum's genre lists: "10" then
// <h2>Artist - Album (Label)</h2>), so the places come with the picks instead of the page order
function numberedHeadings(html) {
  const out = [], re = /<(p|div|span|strong)\b[^>]*>\s*(?:<[^>]+>\s*)*#?(\d{1,3})\.?\s*(?:<\/[^>]+>\s*)*<\/\1>\s*(?:<[^h][^>]*>\s*)*<(h[2-4])\b[^>]*>([\s\S]{1,400}?)<\/\3>/gi; let m;
  const body = noScripts(html);
  while ((m = re.exec(body))) { const t = strip(m[4]); if (t && t.length < 300 && !/^\d+\.?\s/.test(t)) out.push(`${m[2]}. ${t}`); }
  return out.length >= 5 ? out : [];
}
// the strings a page built by script carries for itself (JSON-LD, __NEXT_DATA__ and the like)
function scriptStrings(html) {
  const out = [], re = /<script\b[^>]*>([\s\S]*?)<\/script>/gi; let m;
  const walk = (v, d = 0) => { if (d > 40 || out.length > 20000) return; if (typeof v === 'string') { if (v.length < 2000) out.push(...strip(v).split(/\n/)); } else if (Array.isArray(v)) v.forEach(x => walk(x, d + 1)); else if (v && typeof v === 'object') Object.values(v).forEach(x => walk(x, d + 1)); };
  while ((m = re.exec(html))) {
    const s = m[1].trim(); if (!s || s.length > 3e6) continue;
    const j = s[0] === '{' || s[0] === '[' ? s : (/=\s*(\{[\s\S]*\})\s*;?\s*$/.exec(s) || [])[1];
    if (!j) continue; try { walk(JSON.parse(j)); } catch {}
  }
  return out.map(x => x.replace(/\s+/g, ' ').trim()).filter(x => x && x.length < 300);
}

// ---- one line → an entry: "10. Artist – Album (Label)", "#3 Artist — “Song”", "Artist - Album" ----
const HEADER = /\b(best|top\s?\d+|favou?rite|greatest)\b[^–—]*\b(albums?|songs?|records?|tracks?|20\d\d)\b/i;
const NAV = /^(read more|related( stories| posts)?|comments?|share|subscribe|newsletter|listen|playlist|honou?rable mentions?|sign up|log in|advertisement|menu|search|previous|next)$/i;
const unq = s => String(s || '').trim().replace(/^["“”'‘’]+|["“”'‘’]+$/g, '').trim();
function lineEntry(line) {
  let s = String(line || '').replace(/\s+/g, ' ').trim(); if (!s || s.length > 200 || HEADER.test(s)) return null;
  let pos = null; const r = /^#?\s*(\d{1,3})\s*[.):\-–—]?\s+(?=\S)/.exec(s);
  if (r && +r[1] >= 1 && +r[1] <= 500) { pos = +r[1]; s = s.slice(r[0].length); }
  const parts = s.split(/\s+[–—-]\s+|\s*[–—]\s*/); if (parts.length < 2) return null;
  const artist = unq(parts[0]); let title = unq(parts.slice(1).join(' – ')), extra = null;
  const lab = /\s*[([]([^()[\]]{2,60})[)\]]\s*$/.exec(title); if (lab) { extra = lab[1].trim(); title = unq(title.slice(0, lab.index)); }
  if (!artist || !title || artist.length > 100 || title.length > 140) return null;
  if (NAV.test(artist) || NAV.test(title) || /^\d+$/.test(artist) || /^(by|via|from|and)$/i.test(artist)) return null;
  if (/https?:|www\.|@/.test(artist + title)) return null;
  if (!/\p{L}/u.test(artist)) return null;   // prices and counts ("$50 – $25") are page furniture, not an artist (2026-12-09)
  return { pos, artist, title, extra };
}
function fromLines(lines) {
  const seen = new Set(), out = [];
  for (const l of lines) { const e = lineEntry(l); if (!e) continue; const k = (e.artist + '|' + e.title).toLowerCase(); if (seen.has(k)) continue; seen.add(k); out.push(e); }
  // numbered lists: the numbered rows, when most of them are
  const numbered = out.filter(e => e.pos != null);
  return numbered.length >= 5 && numbered.length >= out.length * 0.6 ? numbered : out;
}
const kindOf = (title, url) => { const s = (title + ' ' + url).toLowerCase(); return /\b(songs?|tracks?|singles?)\b/.test(s) ? 'songs' : /\b(albums?|records?|lps?|eps?|releases?)\b/.test(s) ? 'albums' : 'mixed'; };

// ---- the AI, last: rows kept only where the words are on the page ----
const PROMPT = `Below is the text of a web page from a music site. If it is a best-of list (best albums, songs or records of a year), list every pick on it: the artist and the album or song title, and its number on the list if it has one.
Answer with JSON only, a list like [{"pos":1,"artist":"…","title":"…","kind":"album"}], kind "album" or "song". Copy names exactly as written on the page. Leave out anything that isn't one of the picks (honourable mentions too).
If the page isn't a best-of list, answer [].

`;
async function byAI(text) {
  const ai = await import(require('url').pathToFileURL(path.join(__dirname, 'radar', 'lib', 'ai.mjs')).href);
  if (!ai.hasAI()) return null;
  const rpm = require('./rpm'), bag = new Set(rpm.words(text)), out = new Map(); let dropped = 0;
  const lines = text.split('\n'), chunks = [];
  for (let i = 0, cur = []; i <= lines.length; i++) { if (i === lines.length || cur.join('\n').length > 7000) { if (cur.length) chunks.push(cur.join('\n')); cur = []; } if (i < lines.length) cur.push(lines[i]); }
  for (const c of chunks.slice(0, 8)) {
    let rows; try { rows = ai.parseJson(await ai.askAI(PROMPT + c, 4000, 'year-lists')); } catch (e) { if (/Ollama|HTTP|fetch|ECONN|time/i.test(e.message)) throw e; rows = []; }
    for (const r of Array.isArray(rows) ? rows : []) {
      if (!r || !r.artist || !r.title) continue;
      if (!rpm.onPage(r.artist, bag) || !rpm.onPage(r.title, bag)) { dropped++; continue; }
      const k = (r.artist + '|' + r.title).toLowerCase(); if (out.has(k)) continue;
      const pos = parseInt(r.pos, 10);
      out.set(k, { pos: pos >= 1 && pos <= 500 ? pos : null, artist: String(r.artist).trim(), title: String(r.title).trim(), extra: null, kind: r.kind === 'song' ? 'songs' : r.kind === 'album' ? 'albums' : null });
    }
  }
  try { const id = ai.last && ai.last.id; if (id) ai.kept(id, `${out.size} picks kept${dropped ? `, ${dropped} dropped (not on the page)` : ''}`); } catch {}
  return { list: [...out.values()], dropped };
}

// ---- reading one list page ----
async function readList(url) { const { html } = await get(url); return readHtml(html, url); }
async function readHtml(html, url = '') {
  const title = titleOf(html), kind = kindOf(title, url);
  let list = fromLines([...numberedHeadings(html), ...stackedLines(html), ...blocks(html), ...tableLines(html)]), how = 'page', dropped = 0;
  if (list.length < 5) { const j = fromLines(scriptStrings(html)); if (j.length > list.length) { list = j; how = 'page data'; } }
  if (list.length < 5) {
    const text = [textOf(html), list.length ? '' : scriptStrings(html).join('\n')].join('\n').slice(0, 60000);
    const a = await byAI(text);
    if (a && a.list.length > list.length) { list = a.list; how = 'AI, checked against the page'; dropped = a.dropped; }
    else if (!a && !list.length) return { title, kind, list: [], how: null, waiting: true };
  }
  return { title, kind, list, how, dropped };
}

// ---- finding the lists on a site ----
const NC = require('../lib/no-country');
const LISTY = /\b(year\s?in\s?review|year[\s-]?end|yearinreview\w*|best|top[\s-]?\d+|favou?rites?|greatest|essential|of the year|year[\s-]in[\s-]review|might have missed|picks|great\b.*\balbums?|end[\s-]of[\s-]year)\b/i;
function links(html, base) {
  const out = [], re = /<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi; let m;
  while ((m = re.exec(html))) { try { const u = new URL(unent(m[1]), base); if (!/^https?:$/.test(u.protocol)) continue; u.hash = ''; out.push({ url: u.href, text: strip(m[2]).slice(0, 200) }); } catch {} }
  return out;
}
const host = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
function listLinks(html, base, year) {
  const h = host(base), y = String(year), seen = new Set(), lists = [], more = [];
  for (const l of links(html, base)) {
    if (host(l.url) !== h || seen.has(l.url)) continue; seen.add(l.url);
    if (l.url.split(/[?#]/)[0].replace(/\/$/, '') === String(base).split(/[?#]/)[0].replace(/\/$/, '')) continue;   // the page itself (2026-12-09)
    const s = l.url + ' ' + l.text;
    if (/\/(page\/\d+|\?page=\d+)\/?$/.test(l.url)) { more.push(l.url); continue; }
    if (/\/(user|users|member|profile)s?\//i.test(new URL(l.url).pathname)) continue;   // readers' own lists, not publications'
    if (/\/(tag|author|category|feed|wp-json|comment)s?\//i.test(l.url) && !/year[\s-]in[\s-]review/i.test(l.url)) continue;
    const words = s.replace(/[-_/]/g, ' ');
    if (NC.isCountryName(words)) continue;                                        // no country lists (user, 2026-12-08)
    if (MONTH.test(l.text + ' ' + l.url.split('/').pop().replace(/[-_]/g, ' ')) && !/\b(of the year|so far)\b/i.test(l.text)) continue;    // "Best of Spring 2026", "Best metal, October 2026": a season or month, not the year
    if (s.includes(y) && LISTY.test(words)) lists.push(l.url);
  }
  return { lists, more };
}
async function crawlSite(site, year) {
  const d = open(), add = d.prepare('INSERT OR IGNORE INTO yl_pages (url, site, year, found) VALUES (?, ?, ?, ?)');
  const all = JSON.parse(site.start || '[]').map(u => u.replace(/\{year\}/g, year));
  // "list:" pages are lists themselves: straight onto the reading list (a page that isn't there just fails, quietly)
  for (const u of all.filter(u => u.startsWith('list:'))) if (add.run(u.slice(5), site.id, year, Date.now()).changes) found++;
  const starts = all.filter(u => !u.startsWith('list:'));
  let found = 0, read = 0; const notes = [];
  const queue = starts.map(u => ({ url: u, depth: 0 })), done = new Set();
  while (queue.length && read < 6) {
    const { url, depth } = queue.shift(); if (done.has(url)) continue; done.add(url); read++;
    let page; try { page = await get(url); } catch (e) { notes.push(`${url}: ${/HTTP 404/.test(e.message) && url.includes(String(year)) ? `not posted yet for ${year}` : e.message}`); continue; }
    // a start page can be a list itself
    const { lists, more } = listLinks(page.html, page.url, year);
    // a start page that links to no lists may be a list itself (one you added, or a "best of" page)
    if (depth === 0 && !lists.length && (site.mine || /best[-_]of|top[-_]?\d+/i.test(url)) && add.run(url, site.id, year, Date.now()).changes) found++;
    for (const l of lists) if (add.run(l, site.id, year, Date.now()).changes) found++;
    if (depth < 2) for (const m of more.slice(0, 3)) queue.push({ url: m, depth: depth + 1 });
  }
  d.prepare('UPDATE yl_sites SET last = ?, note = ? WHERE id = ?').run(Date.now(), notes.length && !found ? notes[0].slice(0, 200) : null, site.id);
  return { found, notes };
}

// ---- the job: look for new lists on each site once a day; read the lists a few at a time ----
const meta = new Map();
// ---- a list you bring in (2026-12-10): pasted, or a page you saved from a site that won't let Stereo read it ----
// Credited to the publication you name (a site of its own on Sites, "added by you"), counted once like any other.
async function bring({ year = thisYear(), pub, title, url, kind, text, html } = {}) {
  const bad = m => { const e = new Error(m); e.code = 400; throw e; };
  pub = String(pub || '').trim().slice(0, 80); title = String(title || '').trim().slice(0, 200);
  if (!pub) bad('Which publication is it from?');
  let link = String(url || '').trim(); if (link) { try { const u = new URL(link); if (!/^https?:$/.test(u.protocol)) throw 0; link = u.href; } catch { bad("The link doesn't look like a web address"); } }
  let r;
  if (html && String(html).trim()) r = await readHtml(String(html).slice(0, 4e6), link);
  else if (text && String(text).trim()) {
    const lines = String(text).slice(0, 200000).split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    let list = fromLines(lines), how = 'pasted', dropped = 0;
    // "Artist" on one line and "Album" on the next (how many sites print them): paired up when the lines don't read alone
    if (list.length < 3) { const paired = []; for (let i = 0; i + 1 < lines.length; i += 2) paired.push(`${lines[i].replace(/^#?\s*(\d{1,3})[.)]?\s+/, '$1. ')} – ${lines[i + 1]}`); const p2 = fromLines(paired); if (p2.length > list.length) list = p2; }
    if (list.length < 3) { const a = await byAI(lines.join('\n')); if (a && a.list.length > list.length) { list = a.list; how = 'pasted, read with the AI, checked against the text'; dropped = a.dropped; } }
    r = { title, kind: kind || kindOf(title, ''), list, how, dropped };
  } else bad('Paste the list, or choose a saved page');
  if (!r.list || r.list.length < 3) bad("Couldn't find at least three picks in it. Each pick on its own line, like “Artist – Album”, works best.");
  if (title) r.title = title; if (kind === 'albums' || kind === 'songs') r.kind = kind; else if (!r.kind) r.kind = 'mixed';
  if (NC.isCountryName(r.title)) bad('That looks like a country list; those are left out.');
  const d = open(), id = 'mine:' + pub.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  if (!d.prepare('SELECT 1 FROM yl_sites WHERE id = ?').get(id)) d.prepare('INSERT INTO yl_sites (id, name, start, mine) VALUES (?, ?, ?, 1)').run(id, pub, '[]');
  const key = link || `brought:${id}:${r.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}:${year}`;
  d.prepare('INSERT OR REPLACE INTO yl_pages (url, site, year, status, found) VALUES (?, ?, ?, ?, ?)').run(key, id, +year, 'todo', Date.now());
  save(key, r);
  return { ok: true, url: key, picks: r.list.length, how: r.how, dropped: r.dropped || 0, title: r.title };
}
function save(url, r) {
  const d = open(), ins = d.prepare('INSERT OR REPLACE INTO yl_entries (url, n, pos, artist, title, extra, kind, ak, k) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
  d.exec('BEGIN');
  try {
    d.prepare('DELETE FROM yl_entries WHERE url = ?').run(url);
    r.list.forEach((e, i) => ins.run(url, i + 1, e.pos, e.artist, e.title, e.extra || null, e.kind || r.kind, SK.artistKey(e.artist), SK.songKey(e.artist, e.title)));
    d.prepare('UPDATE yl_pages SET title = ?, kind = ?, status = ?, how = ?, entries = ?, ranked = ?, dropped = ?, read_at = ?, note = NULL WHERE url = ?')
      .run(r.title || null, r.kind, r.list.length >= 3 ? 'read' : 'none', r.how, r.list.length, r.list.some(e => e.pos != null) ? 1 : 0, r.dropped || 0, Date.now(), url);
    d.exec('COMMIT');
  } catch (e) { try { d.exec('ROLLBACK'); } catch {} throw e; }
  for (const k of [...meta.keys()]) if (k.startsWith('view')) meta.delete(k);
}
async function step({ year = thisYear(), per = +process.env.YL_PER_STEP || 3 } = {}) {
  const d = open(), notes = [];
  const sites = d.prepare('SELECT * FROM yl_sites WHERE off = 0').all();
  const day = 20 * 3600e3, due = sites.filter(s => !s.last || Date.now() - s.last > day || meta.get('force'));
  if (due.length) {
    meta.delete('force');
    for (const s of due) { sched.progress('year-lists', { what: `looking for lists on ${s.name}` }); const r = await crawlSite(s, year); notes.push(`${s.name}: ${r.found} new list${r.found === 1 ? '' : 's'}`); }
    return { again: 2000, note: 'Year-end lists: ' + notes.join('; ') };
  }
  const todo = d.prepare("SELECT * FROM yl_pages WHERE status = 'todo' AND year = ? ORDER BY found LIMIT ?").all(year, per);
  if (!todo.length) {
    const n = d.prepare("SELECT COUNT(*) AS n FROM yl_pages WHERE status = 'read' AND year = ?").get(year).n;
    return { done: true, note: `Year-end lists: ${n} list${n === 1 ? '' : 's'} read for ${year}` };
  }
  const left = d.prepare("SELECT COUNT(*) AS n FROM yl_pages WHERE status = 'todo' AND year = ?").get(year).n;
  const fail = d.prepare("UPDATE yl_pages SET status = 'failed', note = ?, read_at = ? WHERE url = ?");
  for (const [i, p] of todo.entries()) {
    sched.progress('year-lists', { done: i, total: left, unit: 'lists', what: p.url });
    let r; try { r = await readList(p.url); } catch (e) { if (/Ollama|ECONNREFUSED.*11434/i.test(e.message)) throw e; fail.run(e.message.slice(0, 200), Date.now(), p.url); notes.push(`couldn't read ${p.url} (${e.message})`); continue; }
    if (r.waiting) return { done: true, note: 'Year-end lists: some pages wait for Ollama or Claude to read them' };
    if (NC.isCountryName(r.title)) { fail.run('left out (country)', Date.now(), p.url); d.prepare("UPDATE yl_pages SET status = 'none' WHERE url = ?").run(p.url); continue; }
    save(p.url, r); notes.push(`${r.title || p.url}: ${r.list.length} picks`);
  }
  return { again: +process.env.YL_GAP_MS || 5000, note: 'Year-end lists: ' + notes.join('; ') };
}

// ---- sites ----
function sites() {
  const d = open();
  return d.prepare(`SELECT s.*, (SELECT COUNT(*) FROM yl_pages p WHERE p.site = s.id AND p.status = 'read') AS lists,
      (SELECT COUNT(*) FROM yl_pages p WHERE p.site = s.id AND p.status = 'todo') AS todo FROM yl_sites s ORDER BY s.mine, s.name COLLATE NOCASE`).all()
    .map(s => ({ ...s, start: JSON.parse(s.start || '[]'), mine: !!s.mine, off: !!s.off }));
}
function addSite(url, name) {
  let u; try { u = new URL(String(url || '').trim()); } catch { const e = new Error('That doesn\'t look like a web address'); e.code = 400; throw e; }
  if (!/^https?:$/.test(u.protocol)) { const e = new Error('Only web pages (http or https)'); e.code = 400; throw e; }
  const id = host(u.href), d = open(), have = d.prepare('SELECT * FROM yl_sites WHERE id = ?').get(id);
  if (have) { const start = JSON.parse(have.start || '[]'); if (!start.includes(u.href)) start.push(u.href); d.prepare('UPDATE yl_sites SET start = ?, off = 0, last = NULL WHERE id = ?').run(JSON.stringify(start), id); }
  else d.prepare('INSERT INTO yl_sites (id, name, start, mine) VALUES (?, ?, ?, 1)').run(id, String(name || '').trim() || id, JSON.stringify([u.href]));
  return { ok: true, id };
}
function setSite(id, { off } = {}) { open().prepare('UPDATE yl_sites SET off = ? WHERE id = ?').run(off ? 1 : 0, String(id || '')); for (const k of [...meta.keys()]) if (k.startsWith('view')) meta.delete(k); return { ok: true }; }
// a site you added, gone with the lists read from it (the built-in ones can only be left out)
function removeSite(id) {
  const d = open(), s = d.prepare('SELECT * FROM yl_sites WHERE id = ?').get(String(id || ''));
  if (!s) return { ok: true };
  if (!s.mine) { const e = new Error('A built-in site can be left out, not removed'); e.code = 400; throw e; }
  d.exec('BEGIN');
  try { d.prepare('DELETE FROM yl_entries WHERE url IN (SELECT url FROM yl_pages WHERE site = ?)').run(s.id); d.prepare('DELETE FROM yl_pages WHERE site = ?').run(s.id); d.prepare('DELETE FROM yl_sites WHERE id = ?').run(s.id); d.exec('COMMIT'); }
  catch (e) { try { d.exec('ROLLBACK'); } catch {} throw e; }
  for (const k of [...meta.keys()]) if (k.startsWith('view')) meta.delete(k);
  return { ok: true };
}
function lookAgain() { open().prepare('UPDATE yl_sites SET last = NULL').run(); meta.set('force', 1); return { ok: true }; }
function readAgain(url) { open().prepare("UPDATE yl_pages SET status = 'todo' WHERE url = ?").run(String(url || '')); return { ok: true }; }

// ---- the lists, as printed ----
const CHROME = /\b(main menu|menu \d|sign(ing)? in|log ?in|subscribe|newsletter|ai can make mistakes|try another location|no results|save stories|recipes?|cookie (policy|settings)|privacy policy|terms of (use|service)|all rights reserved)\b/i;
function lists(year = thisYear()) {
  const d = open(), on = new Set(d.prepare('SELECT id FROM yl_sites WHERE off = 0').all().map(s => s.id)), names = Object.fromEntries(d.prepare('SELECT id, name FROM yl_sites').all().map(s => [s.id, s.name]));
  const pages = d.prepare("SELECT * FROM yl_pages WHERE year = ? AND status = 'read' ORDER BY site, title").all(+year).filter(p => on.has(p.site));
  const rows = d.prepare('SELECT e.* FROM yl_entries e JOIN yl_pages p ON p.url = e.url WHERE p.year = ? AND p.status = \'read\' ORDER BY e.url, e.n').all(+year);
  // page furniture (2026-12-09: menus, prices and paywall boxes read as picks: "Menu 1 – Main Menu" on Stereogum,
  // "$50 – $25" and "check ingredients meet dietary needs – AI can make mistakes" on all 9 Pitchfork lists): not a pick
  // when it's on 80% or more of one site's lists (3 or more lists), or its words are a site's own
  const siteOf = new Map(pages.map(p => [p.url, p.site])), perSite = new Map(), seenOn = new Map();
  for (const p of pages) perSite.set(p.site, (perSite.get(p.site) || 0) + 1);
  for (const r of rows) { const site = siteOf.get(r.url); if (!site) continue; const k = site + '\u0000' + r.k; if (!seenOn.has(k)) seenOn.set(k, new Set()); seenOn.get(k).add(r.url); }
  const furniture = r => { const site = siteOf.get(r.url), n = perSite.get(site) || 0, on = (seenOn.get(site + '\u0000' + r.k) || new Set()).size; return (n >= 3 && on >= Math.max(3, n * 0.8)) || CHROME.test(r.artist) || CHROME.test(r.title); };
  const by = new Map(); for (const r of rows) { if (furniture(r) || !/\p{L}/u.test(r.artist)) continue; if (!by.has(r.url)) by.set(r.url, []); by.get(r.url).push({ pos: r.pos, artist: r.artist, title: r.title, extra: r.extra, kind: r.kind }); }
  const other = d.prepare("SELECT url, site, status, note, title FROM yl_pages WHERE year = ? AND status IN ('none', 'failed', 'todo') ORDER BY site").all(+year).filter(p => on.has(p.site));
  return { year: +year, lists: pages.map(p => ({ url: p.url, site: p.site, siteName: names[p.site] || p.site, title: p.title, kind: p.kind, how: p.how, ranked: !!p.ranked, dropped: p.dropped || 0, picks: by.get(p.url) || [] })), other: other.map(p => ({ ...p, siteName: names[p.site] || p.site })) };
}

// ---- everything together: one row per record or song, with where it was listed ----
const day = t => (t ? new Date(t * 1000).toISOString().slice(0, 10) : null);
const tick = () => new Promise(r => setImmediate(r));
const loose = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/\s*[([].*?(deluxe|edition|remaster|version|expanded|anniversary|bonus).*?[)\]]/g, '').replace(/^the\s+/, '').replace(/[^a-z0-9]+/g, '');
async function kexpFor(artist, title, kind) {
  const K = require('./kexp-log');
  let rows = [];
  try { rows = await K.query('SELECT artist, album, song, MIN(airdate) AS first, COUNT(*) AS n FROM kexp_plays WHERE artist = ? COLLATE NOCASE GROUP BY album, song', [artist]); } catch { return null; }
  if (!rows.length) return { artistFirst: null, plays: 0, first: null, n: 0 };
  const t = loose(title), match = r => { const x = loose(kind === 'songs' ? r.song : r.album); return x && t && (x === t || (t.length >= 4 && (x.startsWith(t) || t.startsWith(x)))); };
  let artistFirst = Infinity, plays = 0, first = Infinity, n = 0;
  for (const r of rows) {
    if (r.first < artistFirst) artistFirst = r.first; plays += r.n;
    if (kind === 'mixed' ? (match(r) || loose(r.song) === t) : match(r)) { n += r.n; if (r.first < first) first = r.first; }
  }
  // the DJ who played it first (Who called it, 2026-12-10)
  let dj = null;
  if (first !== Infinity) try { const h = await K.query('SELECT s.hosts FROM kexp_plays p LEFT JOIN kexp_shows s ON s.id = p.show_id WHERE p.artist = ? COLLATE NOCASE AND p.airdate = ? LIMIT 1', [artist, first]); dj = h[0] && h[0].hosts ? String(h[0].hosts).split(', ')[0] : null; } catch {}
  return { artistFirst: day(artistFirst), plays, first: first === Infinity ? null : day(first), firstAt: first === Infinity ? null : first, n, dj };
}
// a station's name as people know it ("89.3 The Current", not "mpr:current")
let stNames = null;
function stationName(id) {
  if (!stNames) { stNames = new Map(); try { for (const x of require('./stations').stations().list) stNames.set(x.id, x.name); } catch {} }
  return stNames.get(id) || id;
}
function stationsFor(artist, title, kind) {
  try {
    const ST = require('./stations');
    if (kind === 'songs') {
      const k = SK.songKey(artist, title);
      const r = ST.open().prepare('SELECT station, MIN(month) AS month, SUM(plays) AS plays FROM st_songs WHERE k = ? GROUP BY station ORDER BY month LIMIT 12').all(k);
      return r.length ? { first: r[0].month, station: stationName(r[0].station), stations: r.length, plays: r.reduce((a, b) => a + b.plays, 0), song: true } : null;
    }
    const r = ST.artistPlays(artist); if (!r.length) return null;
    const f = r.reduce((a, b) => (b.first < a.first ? b : a));
    return { first: f.first.slice(0, 10), station: stationName(f.station), stations: r.length, plays: r.reduce((a, b) => a + b.plays, 0), song: false };
  } catch { return null; }
}
// each station's first play of this exact record: the song, or a song from the album (the stations' plays name it)
function recordStations(artist, title, kind) {
  try {
    const d = require('./stations').open(), col = kind === 'songs' ? 'song' : 'album';
    return d.prepare(`SELECT station, MIN(at) AS first FROM st_plays WHERE artist = ? COLLATE NOCASE AND ${col} = ? COLLATE NOCASE GROUP BY station ORDER BY first`).all(artist, title)
      .map(r => ({ who: stationName(r.station), where: 'station', at: r.first }));
  } catch { return []; }
}
// Who called it (user, 2026-12-09, "all of them"): for each record on two or more lists, who played or charted that exact
// record first — a KEXP DJ, a station, a chart (college radio's NACC among them) — and by how long; and a tally.
// Only what Stereo has saved: a station or chart whose history here starts later can't be first.
function whoCalled(picks) {
  const out = [], tally = new Map();
  for (const g of picks) {
    const c = [];
    if (g.kexp && g.kexp.firstAt) c.push({ who: g.kexp.dj || 'KEXP', where: g.kexp.dj ? 'KEXP DJ' : 'KEXP', at: g.kexp.firstAt });
    for (const x of recordStations(g.artist, g.title, g.kind)) c.push(x);
    for (const ch of [g.chart, ...(g.charts || [])].filter(x => x && x.first)) c.push({ who: ch.chart, where: 'chart', at: Math.floor(Date.parse(ch.first + 'T12:00:00Z') / 1000) });
    if (!c.length) continue;
    c.sort((a, b) => a.at - b.at);
    const first = c[0], next = c.find(x => x.who !== first.who);
    out.push({ artist: g.artist, title: g.title, kind: g.kind, sites: g.on.length, first: { who: first.who, where: first.where, date: day(first.at) }, next: next ? { who: next.who, date: day(next.at), days: Math.round((next.at - first.at) / 86400) } : null });
    const t = tally.get(first.who) || { who: first.who, where: first.where, n: 0, picks: [] }; t.n++; if (t.picks.length < 4) t.picks.push(g.title); tally.set(first.who, t);
  }
  return { picks: out, board: [...tally.values()].sort((a, b) => b.n - a.n).slice(0, 15) };
}
function chartFor(artist, title, kind) {
  try { const CH = require('./charts'), c = kind === 'songs' ? CH.song(artist, title) : kind === 'albums' ? CH.album(artist, title) : (CH.album(artist, title) || CH.song(artist, title)); return c ? { chart: c.name, first: c.first, peak: c.peak } : null; } catch { return null; }
}
// every other chart it made (UK, the indie and vinyl charts, Spotify, college radio), best peak first (2026-12-09)
function chartsFor(artist, title, kind) {
  try { const rows = require('./facts').chartsFor([[SK.songKey(artist, title), kind]]).filter(c => !['hot100', 'bb200', 'rpm'].includes(c.chart) && (!kind || kind === 'mixed' || c.kind === (kind === 'songs' ? 'song' : 'album')));
    return rows.sort((a, b) => a.peak - b.peak).map(c => ({ chart: c.name, peak: c.peak, first: c.first })); } catch { return []; }
}
// Pitchfork's score for an album pick
function pitchforkFor(artist, title, kind) {
  if (kind === 'songs') return null;
  try { const r = require('./pitchfork').forAlbum(artist, title, false)[0]; return r ? { score: r.score, url: r.url || null } : null; } catch { return null; }
}
let radarSeen = null;
function radarFirst(ak) {
  if (!radarSeen || Date.now() - radarSeen.at > 3600e3) {
    const m = new Map();
    try {
      const { DatabaseSync } = require('node:sqlite'), f = process.env.RADAR_DB || path.join(DATA_DIR, 'cadence.db');
      if (fs.existsSync(f)) { const rd = new DatabaseSync(f, { readOnly: true }); try { for (const r of rd.prepare('SELECT name, first_seen FROM radar_artists WHERE first_seen IS NOT NULL').iterate()) { const k = SK.artistKey(r.name), t = r.first_seen > 1e12 ? r.first_seen : r.first_seen * 1000; if (!m.has(k) || t < m.get(k)) m.set(k, t); } } finally { rd.close(); } }
    } catch {}
    radarSeen = { at: Date.now(), m };
  }
  const t = radarSeen.m.get(ak); return t ? new Date(t).toISOString().slice(0, 10) : null;
}
// Rankings, not lists (user, 2026-12-09): Album of the Year's combined ranking is made from everyone else's lists, so
// it isn't counted as one more list; it shows beside each pick ("Album of the Year #4") and has its own ordering.
const isRanking = (R, l) => R.has(l.site) && !/\/list\/\d+-/.test(l.url);   // AOTY's summary; its copies of publications' lists count as those publications'
const RANKINGS = () => new Set((process.env.YL_RANKING_SITES || 'albumoftheyear.org').split(',').map(s => s.trim()).filter(Boolean));
// Each publication counts once: a list that came through a site that collects other people's lists (an AOTY copy of
// Pitchfork's) is credited to the publication, and the same publication's list with the same name is read once.
const AGGREGATORS = new Set(['albumoftheyear.org', 'megalist']);
function publication(l) {
  if (l.site === 'megalist') { const m = /[#&]list=([^&]+)/.exec(l.url); if (m) return decodeURIComponent(m[1]); }
  if (!AGGREGATORS.has(l.site)) return l.siteName;
  const m = /\/list\/\d+-([a-z0-9-]+?)-(?:the-)?(?:\d+-)?(?:best|top|favou?rite)/i.exec(l.url);
  return m ? m[1].replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase()) : (String(l.title || '').split(/[:'’|–—-]/)[0].trim() || l.siteName);
}
const pubKey = s => String(s || '').toLowerCase().replace(/^the\s+/, '').replace(/[^a-z0-9]+/g, '');
const listKey = l => pubKey(l.pub) + '|' + String(l.title || '').toLowerCase().replace(/\b(the|of|best|top|\d+)\b/g, '').replace(/[^a-z]+/g, '');
async function enrich(g) {
  if (g.kexp !== undefined) return g;
  g.kexp = await kexpFor(g.artist, g.title, g.kind);
  g.stations = stationsFor(g.artist, g.title, g.kind);
  g.chart = chartFor(g.artist, g.title, g.kind);
  g.charts = chartsFor(g.artist, g.title, g.kind);
  g.pitchfork = pitchforkFor(g.artist, g.title, g.kind);
  g.radar = radarFirst(SK.artistKey(g.artist));
  return g;
}
async function view(year = thisYear(), { limit = 400 } = {}) {
  const key = 'view' + year, had = meta.get(key); if (had && Date.now() - had.at < 10 * 60e3) return had.v;
  const L = lists(year), groups = new Map(), R = RANKINGS();
  // the rankings: each record's place
  const ranking = new Map(), rankLists = L.lists.filter(l => isRanking(R, l));
  for (const l of rankLists) l.picks.forEach((p, i) => { const k = SK.songKey(p.artist, p.title); if (k && !ranking.has(k)) ranking.set(k, { pos: p.pos ?? i + 1, url: l.url, name: l.siteName, artist: p.artist, title: p.title, kind: p.kind || l.kind, extra: p.extra }); });
  // the lists: one per publication and name
  const seenList = new Map(), counted = [];
  for (const l of L.lists.filter(l => !isRanking(R, l))) {
    l.pub = publication(l); const lk = listKey(l);
    if (seenList.has(lk)) { const keep = seenList.get(lk); if (!AGGREGATORS.has(keep.site) || AGGREGATORS.has(l.site)) continue; counted.splice(counted.indexOf(keep), 1); }   // the publication's own copy wins
    seenList.set(lk, l); counted.push(l);
  }
  for (const l of counted) for (const p of l.picks) {
    const k = SK.songKey(p.artist, p.title); if (!k) continue;
    const g = groups.get(k) || { artist: p.artist, title: p.title, kind: p.kind || l.kind, extra: p.extra, on: [] }; groups.set(k, g);
    if (!g.on.some(o => o.url === l.url)) g.on.push({ site: l.site, siteName: l.pub, list: l.title, url: l.url, pos: p.pos });
    if (g.kind === 'mixed' && p.kind && p.kind !== 'mixed') g.kind = p.kind;
  }
  const rankOf = k => { const r = ranking.get(k); return r ? { pos: r.pos, url: r.url, name: r.name } : null; };
  const all = [...groups.entries()].map(([k, g]) => ({ ...g, k, sites: new Set(g.on.map(o => pubKey(o.siteName))).size, best: Math.min(...g.on.map(o => o.pos ?? 999)), rank: rankOf(k) }))
    .sort((a, b) => b.sites - a.sites || b.on.length - a.on.length || (a.rank ? a.rank.pos : 999) - (b.rank ? b.rank.pos : 999) || a.best - b.best || a.artist.localeCompare(b.artist));
  const top = all.slice(0, +limit || 400);
  for (const [i, g] of top.entries()) { await enrich(g); if (i % 20 === 19) await tick(); }
  // the ranking's own order, with the lists each record is on
  const byGroup = new Map(all.map(g => [g.k, g])), byRank = [];
  for (const [k, r] of [...ranking.entries()].sort((a, b) => a[1].pos - b[1].pos).slice(0, 100)) {
    const g = byGroup.get(k) || { k, artist: r.artist, title: r.title, kind: r.kind, extra: r.extra, on: [], sites: 0, rank: rankOf(k) };
    await enrich(g); byRank.push(g); if (byRank.length % 20 === 0) await tick();
  }
  const ys = String(year), earlier = (a, b) => a && (!b || a < b);
  const v = {
    year: +year, lists: counted.length, sites: new Set(counted.map(l => pubKey(l.pub))).size, picks: all.length,
    rankings: rankLists.map(l => ({ name: l.siteName, url: l.url, n: l.picks.length })), byRank,
    consensus: top.filter(g => g.on.length >= 2).slice(0, 100),        // on more than one list (most sites first)
    // KEXP before the year the lists are about (or before any other station we track)
    whoCalled: whoCalled(top.filter(g => g.on.length >= 2).slice(0, 100)),
    calledIt: top.filter(g => g.kexp && (g.kexp.first || g.kexp.artistFirst) && (earlier(g.kexp.first || g.kexp.artistFirst, ys) || (g.stations && earlier(g.kexp.first || g.kexp.artistFirst, g.stations.first))))
      .sort((a, b) => String(a.kexp.first || a.kexp.artistFirst).localeCompare(String(b.kexp.first || b.kexp.artistFirst))).slice(0, 100),
    radarFirst: top.filter(g => g.radar && earlier(g.radar, g.kexp && (g.kexp.first || g.kexp.artistFirst))).slice(0, 60),
    // critics' picks the radio never played (none of KEXP or the stations), and the ones it did
    unplayed: top.filter(g => !(g.kexp && g.kexp.plays) && !g.stations).slice(0, 100),
    charted: top.filter(g => g.chart || (g.charts && g.charts.length)).slice(0, 60),   // any chart Stereo keeps (2026-12-09)
    all: top,
  };
  meta.set(key, { at: Date.now(), v });
  return v;
}
// which picks are in your music folder or Navidrome (asked for by the page, so the view stays quick)
const norm = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
async function owned(items = []) {
  const GM = require('./getmusic'), out = {};
  const songs = items.filter(x => x.kind === 'songs'), albums = items.filter(x => x.kind !== 'songs');
  // getmusic keys its answer its own way (norm(artist)|norm(title)); given back keyed with the song key the page uses
  try { const got = await GM.owned(songs.map(x => ({ artist: x.artist, title: x.title }))); for (const x of songs) { const v = got[norm(x.artist) + '|' + norm(x.title)]; if (v) out[SK.songKey(x.artist, x.title)] = v; } } catch {}
  try { const got = await GM.ownedAlbums(albums.map(a => ({ artist: a.artist, title: a.title }))); for (const a of albums) if (got[norm(a.artist) + '|' + norm(a.title)]) out[SK.songKey(a.artist, a.title)] = { album: true }; } catch {}
  // how often you've played each one in Navidrome (2026-12-10, "close the loop"): a record's songs together
  try { const ND = require('./navidrome'); if (ND.on() && await ND.ready()) for (const x of items) {
    const k = SK.songKey(x.artist, x.title), p = x.kind === 'songs' ? (ND.find(x.artist, x.title) || {}).plays : (ND.albumPlays(x.artist, x.title) || {}).plays;
    if (p) out[k] = { ...(out[k] || { album: x.kind !== 'songs' }), plays: p }; } } catch {}
  return out;
}

if (process.env.YL === '1' || (!process.env.CI && process.env.YL !== '0')) {
  sched.add('year-lists', step, { label: 'Year-end lists: looking for best-of lists on the sites and reading them', quiet: true, every: 6 * 3600e3, first: +process.env.YL_DELAY || 15 * 60e3, retry: 3600e3 });
}
// The Top Albums Mega List (user, 2026-12-10): a public Google Sheet that gathers dozens of publications' year-end album
// lists into one grid, a tab per year (2023, 2024, 2025 so far), each column one publication's ranks. Each column comes in
// as that publication's list for that year, credited to the sheet and linked to it, so the counts and "Who called it"
// see every publication. A publication whose own list Stereo already read for that year is kept from its own page.
// Rows are "Album - Artist". Looked at once a week (new tabs, late additions).
const MEGA = () => process.env.YL_MEGALIST === '0' ? null : (process.env.YL_MEGALIST || '1kNeK3w055Q1T4s4d42_G8uuUD8fa_-Go9UxIG802NM8');
const MEGA_BASE = () => (process.env.YL_MEGALIST_BASE || 'https://docs.google.com').replace(/\/$/, '');
function csvRows(t) {
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < t.length; i++) { const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true; else if (c === ',') { row.push(f); f = ''; } else if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; } else if (c !== '\r') f += c; }
  if (f || row.length) { row.push(f); rows.push(row); }
  return rows;
}
// one tab → { year, lists: [{ pub, picks: [{ pos, artist, title }] }] }
function megaParse(csv, year) {
  const rows = csvRows(csv), head = rows[0] || [], ai = head.findIndex(h => /^album$/i.test(String(h).trim()));
  if (ai < 0) return { year, lists: [] };
  const pubs = head.map((h, i) => i > ai && String(h).trim() ? { i, pub: String(h).trim() } : null).filter(Boolean), lists = pubs.map(p => ({ pub: p.pub, picks: [] }));
  for (const r of rows.slice(1)) {
    const cell = String(r[ai] || '').trim(), cut = cell.lastIndexOf(' - '); if (cut < 1) continue;
    const title = cell.slice(0, cut).trim(), artist = cell.slice(cut + 3).trim(); if (!title || !artist) continue;
    pubs.forEach((p, j) => { const v = String(r[p.i] || '').trim(); if (/^\d{1,3}$/.test(v)) lists[j].picks.push({ pos: +v, artist, title }); });
  }
  for (const l of lists) l.picks.sort((a, b) => a.pos - b.pos);
  return { year, lists: lists.filter(l => l.picks.length >= 3) };
}
async function megaGet(url) {
  if (/^https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(url)) { const r = await fetch(url, { signal: AbortSignal.timeout(30000) }); if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); }
  const { safeFetch } = require('../lib/net'); const r = await safeFetch(url, { timeout: 30000 }, 8 * 1024 * 1024); return r.buf.toString('utf8');
}
async function megaStep() {
  const id = MEGA(); if (!id) return { done: true, note: 'Mega List: off' };
  const html = await megaGet(`${MEGA_BASE()}/spreadsheets/d/${id}/htmlview`);
  const tabs = [...html.matchAll(/\{name:\s*"([^"]+)",[^}]*?gid:\s*"(\d+)"/g)].map(m => ({ name: m[1], gid: m[2] })).filter(t => /^(19|20)\d\d$/.test(t.name));
  if (!tabs.length) throw new Error('Mega List: no year tabs found on the sheet');
  const d = open(), notes = [];
  d.prepare('INSERT OR IGNORE INTO yl_sites (id, name, start) VALUES (?, ?, ?)').run('megalist', 'Top Albums Mega List (a Google Sheet gathering the year-end lists)', '[]');
  for (const [ti, t] of tabs.entries()) {
    sched.progress('yl-megalist', { done: ti, total: tabs.length, unit: 'years', what: `reading the ${t.name} tab` });
    const year = +t.name, { lists: L } = megaParse(await megaGet(`${MEGA_BASE()}/spreadsheets/d/${id}/gviz/tq?tqx=out:csv&gid=${t.gid}`), year);
    // publications Stereo reads from their own pages for this year
    const own = new Set(d.prepare("SELECT s.name, p.site FROM yl_pages p JOIN yl_sites s ON s.id = p.site WHERE p.year = ? AND p.status = 'read' AND p.site NOT IN ('megalist', 'albumoftheyear.org')").all(year).map(r => pubKey(r.name)));
    let n = 0;
    for (const l of L) {
      if (own.has(pubKey(l.pub))) continue;
      const url = `${MEGA_BASE()}/spreadsheets/d/${id}/htmlview#gid=${t.gid}&list=${encodeURIComponent(l.pub)}`;
      d.prepare("INSERT OR IGNORE INTO yl_pages (url, site, year, title, kind, status, found) VALUES (?, 'megalist', ?, ?, 'albums', 'todo', ?)").run(url, year, `Best albums of ${year}`, Date.now());
      save(url, { list: l.picks.map(p => ({ ...p, kind: 'albums' })), kind: 'albums', title: `Best albums of ${year}`, how: 'sheet' }); n++;
    }
    notes.push(`${year}: ${n} publication${n === 1 ? '' : 's'}`);
  }
  d.prepare('UPDATE yl_sites SET last = ? WHERE id = ?').run(Date.now(), 'megalist');
  return { done: true, note: 'Mega List: ' + notes.join('; ') };
}
if (process.env.YL !== '0' && !process.env.CI || process.env.YL_MEGALIST_RUN === '1') sched.add('yl-megalist', megaStep, { label: 'Year-end lists: the Top Albums Mega List (dozens of publications, from a Google Sheet)', quiet: true, every: 7 * 24 * 3600e3, first: +process.env.YL_MEGALIST_DELAY || 20 * 60e3, retry: 6 * 3600e3 });
// The all-time canon (user, 2026-12-10): the "Album List of Lists" Google Sheet, made by Reddit's u/PMc1579, which puts
// the great all-time album lists side by side, one row per album, one column per list. The ranked lists give a place;
// the "before you die" books only number their albums, so they count as being on the list with no place shown. The
// sheet's own "# of Lists" is the count shown; the order is that count, then how high the ranked lists put it.
// The sheet doesn't change often: read once a month.
const CANON_ID = () => process.env.YL_CANON === '0' ? null : (process.env.YL_CANON || '14djrNHZ0rR25H1k3TvpMDJsA5YmA1WvLm00bMJMAvtw');
const CANON_URL = () => `https://docs.google.com/spreadsheets/d/${CANON_ID()}/htmlview`;
const CANON_LISTS = [
  [/^RS\b/, 'rs', "Rolling Stone's 500 Greatest Albums of All Time", 2020, true],
  [/^NME\b/, 'nme', "NME's 500 Greatest Albums of All Time", 2013, true],
  [/^Dimery\b/, 'dimery', "1001 Albums You Must Hear Before You Die (Robert Dimery)", 2016, false],
  [/^Moon\b/, 'moon', "1,000 Recordings to Hear Before You Die (Tom Moon)", 2008, false],
  [/^Guardian\b/, 'guardian', "The Guardian's 1000 Albums to Hear Before You Die", 2007, false],
  [/^Larkin '94/, 'larkin94', "Colin Larkin's All Time Top 1000 Albums (1994)", 1994, true],
  [/^Larkin '98/, 'larkin98', "Colin Larkin's All Time Top 1000 Albums (1998)", 1998, true],
  [/^Larkin '00 -/, 'larkin00', "Colin Larkin's All Time Top 1000 Albums (2000)", 2000, true],
  [/^Larkin '00 genres/, 'larkinGenre', "Colin Larkin's genre lists (2000)", 2000, true],
];
function canonParse(csv) {
  const rows = csvRows(csv), head = (rows[0] || []).map(h => String(h).trim()), col = re => head.findIndex(h => re.test(h));
  const ai = col(/^Album$/i), ri = col(/^Artist$/i), yi = col(/^Year$/i), ni = col(/^# of Lists$/i);
  if (ai < 0 || ri < 0) throw new Error("The canon sheet's columns have changed (no Album or Artist column)");
  const lists = CANON_LISTS.map(([re, id, name, year, ranked]) => ({ i: col(re), id, name, year, ranked })).filter(l => l.i >= 0), out = [];
  for (const r of rows.slice(1)) {
    const title = String(r[ai] || '').trim(), artist = String(r[ri] || '').trim(); if (!title || !artist) continue;
    const on = [];
    for (const l of lists) { const v = String(r[l.i] || '').trim(); if (!v) continue;
      const m = /^(?:(.*?)\s+)?(\d{1,4})$/.exec(v); if (!m) continue;
      on.push({ id: l.id, list: m[1] && /^larkin/.test(l.id) ? `Colin Larkin's ${m[1]} list (${l.year})` : l.name, year: l.year, pos: l.ranked ? +m[2] : null }); }
    if (!on.length) continue;
    out.push({ artist, title, year: /^\d{4}$/.test(String(r[yi] || '').trim()) ? +r[yi] : null, n: /^\d+$/.test(String(r[ni] || '').trim()) ? +r[ni] : on.length, lists: on });
  }
  return out;
}
async function canonStep() {
  const id = CANON_ID(); if (!id) return { done: true, note: 'All-time lists: off' };
  sched.progress('yl-canon', { what: 'reading the sheet (about 3,900 albums)' });
  const rows = canonParse(await megaGet(`${MEGA_BASE()}/spreadsheets/d/${id}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent('The List')}`));
  if (rows.length < 100) throw new Error(`The all-time sheet gave only ${rows.length} albums; kept what was there`);
  const d = open(), ins = d.prepare('INSERT OR REPLACE INTO canon (k, ak, artist, title, year, n, lists) VALUES (?, ?, ?, ?, ?, ?, ?)');
  d.exec('BEGIN'); try { d.exec('DELETE FROM canon'); for (const r of rows) ins.run(SK.songKey(r.artist, r.title), SK.artistKey(r.artist), r.artist, r.title, r.year, r.n, JSON.stringify(r.lists)); d.exec('COMMIT'); } catch (e) { d.exec('ROLLBACK'); throw e; }
  d.prepare("INSERT OR REPLACE INTO yl_sites (id, name, start, off, last) VALUES ('canon', 'Album List of Lists (all-time lists, a Google Sheet by u/PMc1579)', '[]', 1, ?)").run(Date.now());
  return { done: true, note: `All-time lists: ${rows.length.toLocaleString('en-CA')} albums` };
}
const canonRow = r => ({ artist: r.artist, title: r.title, year: r.year, n: r.n, lists: JSON.parse(r.lists) });
// how high the ranked lists put it: for each ranked list it's on, 1 for first down to nearly 0 for last (each list's
// length is its longest place in the sheet). Only used to order albums on the same number of lists.
function canonAll() {
  const rows = open().prepare('SELECT * FROM canon').all().map(canonRow), size = {};
  for (const r of rows) for (const l of r.lists) if (l.pos != null) size[l.list] = Math.max(size[l.list] || 0, l.pos);
  for (const r of rows) r.points = r.lists.reduce((t, l) => t + (l.pos != null ? (size[l.list] + 1 - l.pos) / size[l.list] : 0), 0);
  return rows.sort((a, b) => b.n - a.n || b.points - a.points || a.title.localeCompare(b.title));
}
function canonView({ decade = null, limit = 500 } = {}) {
  const all = canonAll(); all.forEach((r, i) => { r.place = i + 1; delete r.points; });
  const site = open().prepare("SELECT last FROM yl_sites WHERE id = 'canon'").get();
  const rows = decade ? all.filter(r => r.year && Math.floor(r.year / 10) * 10 === +decade) : all;
  return { rows: rows.slice(0, limit), total: all.length, shown: rows.length, read: site ? site.last : null, url: CANON_URL(), credit: 'Album List of Lists, a Google Sheet by Reddit user u/PMc1579',
    decades: [...new Set(all.map(r => r.year && Math.floor(r.year / 10) * 10).filter(Boolean))].sort() };
}
// the all-time lists one album (or an artist's albums) is on, shaped like listsFor's rows
function canonFor(where, arg) {
  const out = [];
  for (const r of open().prepare(`SELECT * FROM canon WHERE ${where} = ?`).all(arg).map(canonRow))
    for (const l of r.lists) out.push({ pos: l.pos, title: r.title, kind: 'albums', list: l.list, url: CANON_URL(), site: 'All-time lists (via the Album List of Lists)', year: l.year, canon: true });
  return out;
}
if (process.env.YL !== '0' && !process.env.CI || process.env.YL_CANON_RUN === '1') sched.add('yl-canon', canonStep, { label: 'All-time album lists: the Album List of Lists sheet (Rolling Stone, NME, Larkin, the 1001 Albums books)', quiet: true, every: 30 * 24 * 3600e3, first: +process.env.YL_CANON_DELAY || 25 * 60e3, retry: 12 * 3600e3 });
module.exports = { bring, readHtml, canonStep, canonParse, canonView, canonFor, megaStep, megaParse, csvRows, radarFirst, stackedLines, numberedHeadings, step, sites, addSite, setSite, removeSite, lookAgain, readAgain, lists, view, owned, thisYear, readList, lineEntry, fromLines, listLinks, FILE, open };
