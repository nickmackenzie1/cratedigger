'use strict';
/* Pitchfork reviews (user, 2026-11-30: "I would love the reviews, we could credit and link back to"; personal use on
   the NAS, not shared or resold). Two public Hugging Face datasets, downloaded once by the NAS into data/pitchfork.db:
     - mattismegevand/pitchfork reviews.csv (about 25,000 reviews, 1999 on): artist, album, year, score, reviewer,
       genre, label, review date, the summary line and the review;
     - bigdata-pw/Pitchfork data.jsonl (about 14,000): adds each review's address on pitchfork.com and newer reviews.
   One review per artist and album (the first dataset's, with the second filling in what it lacks).
   Shown as Pitchfork's own words, always with the reviewer, the date and a link to the review (or a Pitchfork search
   when the dataset has no address). Nothing here is written by a model. */
const fs = require('fs');
const path = require('path');
const { DATA_DIR } = require('../config');
const sched = require('../lib/scheduler');

const FILE = path.join(DATA_DIR, 'pitchfork.db');
const CSV = () => process.env.PITCHFORK_CSV || 'https://huggingface.co/datasets/mattismegevand/pitchfork/resolve/main/reviews.csv';
const JSONL = () => process.env.PITCHFORK_JSONL || 'https://huggingface.co/datasets/bigdata-pw/Pitchfork/resolve/main/data.jsonl';

// the app's one song matcher (public/songkey.js, 2026-12-01; before, a matcher of its own): an album is matched the way
// a song is, by artist and title
const SK = require('../lib/songkey');
const norm = s => SK.artistKey(s);
const key = (artist, album) => SK.songKey(artist, album);
const KEYV = '2';   // bump when the matcher changes: the reviews are re-keyed, a batch at a time
let db = null;
function open() {
  if (db) return db;
  const { DatabaseSync } = require('node:sqlite');
  fs.mkdirSync(DATA_DIR, { recursive: true });
  db = new DatabaseSync(FILE);
  try { db.exec('PRAGMA journal_mode=WAL'); } catch {}
  db.exec(`CREATE TABLE IF NOT EXISTS pf_reviews (id INTEGER PRIMARY KEY, k TEXT NOT NULL, ak TEXT NOT NULL, artist TEXT, album TEXT, year INTEGER,
      score REAL, reviewer TEXT, genre TEXT, label TEXT, date TEXT, url TEXT, blurb TEXT, review TEXT, src TEXT);
    CREATE UNIQUE INDEX IF NOT EXISTS pf_reviews_k ON pf_reviews(k);
    CREATE INDEX IF NOT EXISTS pf_reviews_ak ON pf_reviews(ak);
    CREATE TABLE IF NOT EXISTS pf_meta (k TEXT PRIMARY KEY, v TEXT);`);
  return db;
}
const meta = (k, v) => { const d = open(); if (v === undefined) return (d.prepare('SELECT v FROM pf_meta WHERE k = ?').get(k) || {}).v ?? null; d.prepare('INSERT INTO pf_meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v').run(k, String(v)); };
const num = v => { const n = parseFloat(String(v ?? '').replace(',', '.')); return Number.isFinite(n) ? (n > 10 ? n / 10 : n) : null; };
const clip = (s, n) => (s == null || s === '' ? null : String(s).trim().slice(0, n));
const day = v => { if (!v) return null; const t = Date.parse(v); return Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : clip(v, 40); };

function upsert(rows, src) {
  const d = open(), ins = d.prepare(`INSERT INTO pf_reviews (k, ak, artist, album, year, score, reviewer, genre, label, date, url, blurb, review, src) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(k) DO UPDATE SET reviewer = COALESCE(pf_reviews.reviewer, excluded.reviewer), year = COALESCE(pf_reviews.year, excluded.year), url = COALESCE(pf_reviews.url, excluded.url), score = COALESCE(pf_reviews.score, excluded.score), date = COALESCE(pf_reviews.date, excluded.date),
      review = COALESCE(pf_reviews.review, excluded.review), blurb = COALESCE(pf_reviews.blurb, excluded.blurb), genre = COALESCE(pf_reviews.genre, excluded.genre), label = COALESCE(pf_reviews.label, excluded.label)`);
  let n = 0; d.exec('BEGIN');
  try {
    for (const r of rows) { if (!r.artist || !r.album) continue;
      ins.run(key(r.artist, r.album), norm(r.artist), clip(r.artist, 300), clip(r.album, 300), +r.year || null, r.score, clip(r.reviewer, 200), clip(r.genre, 200), clip(r.label, 200), day(r.date), clip(r.url, 500), clip(r.blurb, 2000), clip(r.review, 60000), src); n++; }
    d.exec('COMMIT');
  } catch (e) { d.exec('ROLLBACK'); throw e; }
  return n;
}
// read a piece at a time, saved in small batches with a pause between them, so the app keeps answering (2026-12-01:
// reading the whole 90 MB file and parsing it in one go froze the music side and could run it out of memory)
const { streamText, CsvParser, LineSplitter, tick } = require('../lib/stream-text');
async function importCsv() {
  const csv = new CsvParser(); let head = null, batch = [], n = 0;
  const flush = async () => { if (batch.length) { n += upsert(batch, 'mattismegevand'); batch = []; } await tick(); };
  const take = async rows => {
    for (const r of rows) {
      if (!head) { head = Object.fromEntries(r.map((h, i) => [h.trim().toLowerCase(), i])); continue; }
      const g = (...ks) => { for (const k of ks) if (head[k] != null && r[head[k]] !== '') return r[head[k]]; return null; };
      batch.push({ artist: g('artist'), album: g('album', 'title'), year: g('year_released', 'year'), score: num(g('rating', 'score')), reviewer: g('reviewer', 'author'), genre: g('genre'), label: g('label'),
        date: g('release_date', 'date', 'pub_date'), url: g('url', 'link'), blurb: g('small_text', 'abstract', 'description'), review: g('review', 'text', 'body') });
      if (batch.length >= 200) await flush();
    }
  };
  await streamText(CSV(), t => take(csv.feed(t)));
  await take(csv.end()); await flush(); return n;
}
// the JSONL: keys vary between datasets, so each field is looked for under a few names
async function importJsonl() {
  const lines = new LineSplitter(); let batch = [], n = 0;
  const pick = (o, ks) => { for (const k of ks) { const v = o[k]; if (v != null && v !== '') return Array.isArray(v) ? v.map(x => (x && x.name) || x).join(', ') : typeof v === 'object' ? v.name || v.title || null : v; } return null; };
  const flush = async () => { if (batch.length) { n += upsert(batch, 'bigdata-pw'); batch = []; } await tick(); };
  const take = async ls => {
    for (const line of ls) {
      if (!line.trim()) continue; let o; try { o = JSON.parse(line); } catch { continue; }
      let artist = pick(o, ['artist', 'artists', 'artist_name']), album = pick(o, ['album', 'album_title', 'title_album']);
      const title = pick(o, ['title', 'name', 'headline']);
      if ((!artist || !album) && title && /: /.test(title)) { const i = title.indexOf(': '); artist = artist || title.slice(0, i); album = album || title.slice(i + 2); }
      batch.push({ artist, album, year: pick(o, ['year', 'year_released', 'release_year']), score: num(pick(o, ['score', 'rating'])), reviewer: pick(o, ['author', 'authors', 'reviewer', 'byline']),
        genre: pick(o, ['genre', 'genres']), label: pick(o, ['label', 'labels']), date: pick(o, ['date', 'pub_date', 'published', 'publish_date']), url: pick(o, ['url', 'link']),
        blurb: pick(o, ['description', 'dek', 'abstract', 'small_text']), review: pick(o, ['review', 'text', 'body', 'content']) });
      if (batch.length >= 200) await flush();
    }
  };
  await streamText(JSONL(), t => take(lines.feed(t)));
  await take(lines.end()); await flush(); return n;
}
// re-key what's already saved when the matcher changes (a few thousand rows, then a pause)
async function rekey() {
  const { tick } = require('../lib/stream-text');
  const d = open(); if (meta('keyv') === KEYV) return 0;
  if (!(d.prepare('SELECT COUNT(*) AS n FROM pf_reviews').get() || {}).n) { meta('keyv', KEYV); return 0; }
  const up = d.prepare('UPDATE OR REPLACE pf_reviews SET k = ?, ak = ? WHERE id = ?'); let last = 0, n = 0;
  for (;;) {
    const rows = d.prepare('SELECT id, artist, album FROM pf_reviews WHERE id > ? ORDER BY id LIMIT 2000').all(last); if (!rows.length) break;
    d.exec('BEGIN'); try { for (const r of rows) up.run(key(r.artist, r.album), norm(r.artist), r.id); d.exec('COMMIT'); } catch (e) { d.exec('ROLLBACK'); throw e; }
    last = rows[rows.length - 1].id; n += rows.length; await tick();
  }
  meta('keyv', KEYV); return n;
}
async function importStep() {
  if (meta('keyv') !== KEYV) { const n = await rekey(); if (n) return { again: 60e3, note: `Pitchfork: ${n.toLocaleString('en-CA')} reviews matched again` }; }
  if (meta('csv') !== '1') { const n = await importCsv(); meta('csv', 1); meta('keyv', KEYV); return { again: 60e3, note: `Pitchfork: ${n.toLocaleString('en-CA')} reviews from the first dataset` }; }
  if (meta('jsonl') !== '1' && meta('jsonl') !== 'gone') {
    // the second dataset can be taken down or made sign-in only on Hugging Face (2026-12-05: HTTP 401): the first is
    // enough, so that's noted once and not tried again every few hours
    let n; try { n = await importJsonl(); } catch (e) { if (/\b(401|403|404|410)\b/.test(e.message)) { meta('jsonl', 'gone'); return { done: true, note: `Pitchfork: the second dataset isn't public any more (${e.message}); the first one is in` }; } throw e; }
    meta('jsonl', 1); return { done: true, note: `Pitchfork: ${n.toLocaleString('en-CA')} from the second (links and newer reviews)` }; }
  return { done: true, note: 'Pitchfork: in' };
}

// ---- reading ----
const link = r => r.url || `https://pitchfork.com/search/?query=${encodeURIComponent(r.artist + ' ' + r.album)}`;
const shape = (r, full) => ({ artist: r.artist, album: r.album, year: r.year, score: r.score, reviewer: r.reviewer, genre: r.genre, label: r.label, date: r.date, url: link(r), linked: !!r.url, blurb: r.blurb, ...(full ? { review: r.review } : {}) });
function forArtist(name) { return open().prepare('SELECT * FROM pf_reviews WHERE ak = ? ORDER BY date DESC').all(norm(name)).map(r => shape(r, false)); }
// the second try (lib/song-match.js): an album by a reviewed artist that the spelling rules couldn't place
const SM = require('../lib/song-match');
function askPf(artist, album) {
  const a = String(artist).split(/,\s*/)[0], cands = open().prepare('SELECT k, album FROM pf_reviews WHERE ak = ? LIMIT 40').all(norm(a));
  if (cands.length && SK.titleKey(album)) SM.ask('pf', key(a, album), { artist: a, title: String(album), candidates: cands.map(c => ({ k: c.k, title: c.album })) });
}
function forAlbum(artist, album, full = true) {
  const d = open(); let rows = d.prepare('SELECT * FROM pf_reviews WHERE k = ?').all(key(artist, album));
  if (!rows.length) { const na = SK.titleKey(album); rows = d.prepare('SELECT * FROM pf_reviews WHERE ak = ?').all(norm(String(artist).split(/,\s*/)[0])).filter(r => { const nb = SK.titleKey(r.album); return nb && na && (nb.startsWith(na) || na.startsWith(nb)); }); }
  if (!rows.length) { const got = SM.get('pf', key(String(artist).split(/,\s*/)[0], album)); if (got) rows = d.prepare('SELECT * FROM pf_reviews WHERE k = ?').all(got); else if (got === undefined) askPf(artist, album); }
  return rows.map(r => shape(r, full));
}
// many records at once (Your records, Radar): just the scores
function scores(items) {
  const d = open(), st = d.prepare('SELECT score, url, artist, album, reviewer, date FROM pf_reviews WHERE k = ? LIMIT 1'), out = {};
  for (const it of (Array.isArray(items) ? items : []).slice(0, 1000)) { const k = key(String(it.artist).split(/,\s*/)[0], it.title || it.album); let r = st.get(k); if (!r) { const got = SM.get('pf', k); if (got) r = st.get(got); } if (r) out[(it.artist + '|' + (it.title || it.album)).toLowerCase()] = { score: r.score, url: link(r), reviewer: r.reviewer, date: r.date }; }
  return out;
}
function status() { const d = open(); return { reviews: (d.prepare('SELECT COUNT(*) AS n FROM pf_reviews').get() || {}).n || 0, linked: (d.prepare('SELECT COUNT(*) AS n FROM pf_reviews WHERE url IS NOT NULL').get() || {}).n || 0, csv: meta('csv') === '1', jsonl: meta('jsonl') === '1' }; }

if (process.env.PITCHFORK === '1' || (!process.env.CI && process.env.PITCHFORK !== '0')) {
  sched.add('pitchfork', importStep, { label: 'Pitchfork reviews (downloaded once)', heavy: true, quiet: true, every: 30 * 864e5, first: 12 * 60e3, retry: 6 * 3600e3 });
}
module.exports = { rekey, importStep, forArtist, forAlbum, scores, status, norm, key };
