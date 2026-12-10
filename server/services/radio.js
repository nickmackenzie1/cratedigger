'use strict';
/* Radio (user, 2026-11-15): live stations in the same player as Podcasts.
   Stream addresses come from Radio Browser (radio-browser.info: free, no key) and are looked up here on the NAS,
   so a station that moves its stream keeps working without a code change. KEXP's own API gives "now playing".
   The browser can't play an http:// stream on the https NAS page (mixed content), so those are relayed here. */
const http = require('http'), https = require('https');
const fs = require('fs'), path = require('path');
const { safeFetch, guardedLookup, assertPublic } = require('../lib/net');

const DATA = process.env.DATA_DIR || path.join(__dirname, '..', '..', 'data');
const CACHE_FILE = path.join(DATA, 'radio-cache.json');
const RB = ['https://de1.api.radio-browser.info', 'https://nl1.api.radio-browser.info', 'https://at1.api.radio-browser.info', 'https://de2.api.radio-browser.info'];
const WEEK = 7 * 864e5, DAY = 864e5, BUDGET = process.env.RADIO_LOOKUP_MS != null ? +process.env.RADIO_LOOKUP_MS : 300;

// Indie, college and community stations. `url` when the station publishes one; otherwise `find` is searched in Radio Browser.
const PRESETS = [
  { id: 'kexp', name: 'KEXP 90.3', place: 'Seattle', about: 'DJ-picked indie, the best early signal there is', url: 'https://kexp.streamguys1.com/kexp160.aac', home: 'https://www.kexp.org', now: 'kexp' },
  { id: 'cjai', name: 'Amherst Island Radio', place: 'Amherst Island, ON', about: 'Volunteer-run community radio from a milk house in Stella', find: ['Amherst Island', 'CJAI'], home: 'https://www.cjai.ca' },
  { id: 'cfrc', name: 'CFRC 101.9', place: 'Kingston, ON', about: "Queen's campus radio", find: ['CFRC'], home: 'https://www.cfrc.ca', url: 'https://streams.radiomast.io/e5ebc530-289b-4105-9840-364a792d625f', live: 'radiomast', show: /^CFRC\b/i },
  { id: 'ciut', name: 'CIUT 89.5', place: 'Toronto', about: 'University of Toronto community radio', find: ['CIUT'], home: 'https://ciut.fm' },
  { id: 'cjru', name: 'CJRU 1280', place: 'Toronto', about: 'The Scope at TMU, campus radio', find: ['CJRU', 'The Scope'], home: 'https://www.cjru.ca' },
  { id: 'chry', name: 'CHRY 105.5', place: 'Toronto', about: 'VIBE 105, community radio at York', find: ['CHRY', 'VIBE 105'], home: 'https://www.vibe105.ca' },
  { id: 'ckut', name: 'CKUT 90.3', place: 'Montreal', about: 'Campus-community radio at McGill', find: ['CKUT'], home: 'https://ckut.ca' },
  { id: 'wfmu', name: 'WFMU 91.1', place: 'Jersey City', about: 'Freeform, gloriously weird', find: ['WFMU'], home: 'https://wfmu.org' },
  { id: 'wxyc', name: 'WXYC 89.3', place: 'Chapel Hill, NC', about: "UNC's student-run freeform radio, streaming since 1994", find: ['WXYC 89.3', 'WXYC'], home: 'https://wxyc.org', playlist: 'wxyc' },
  { id: 'wfuv', name: 'WFUV 90.7', place: 'New York', about: "Fordham's public radio, New York's music discovery", find: ['WFUV 90.7 Fordham', 'WFUV 90.7', 'WFUV'], home: 'https://wfuv.org', playlist: 'wfuv' },
  { id: 'ksua', name: 'KSUA 91.5', place: 'Fairbanks, AK', about: 'Student radio at the University of Alaska Fairbanks', find: ['KSUA 91.5', 'KSUA'], home: 'https://www.ksuaradio.com' },   // its Spinitron playlist page is gone (404, 2026-12-09); the stream still plays
  { id: 'nts1', name: 'NTS 1', place: 'London', about: 'Underground everything, live from the studio', find: ['NTS Radio 1', 'NTS 1'], home: 'https://www.nts.live' },
  { id: 'dublab', name: 'dublab', place: 'Los Angeles', about: 'Listener-supported future roots radio', find: ['dublab'], home: 'https://www.dublab.com' },
  { id: 'kcrw', name: 'KCRW Eclectic24', place: 'Santa Monica', about: 'Eclectic music, around the clock', find: ['KCRW Eclectic24', 'Eclectic 24'], home: 'https://www.kcrw.com' },
  { id: 'somaindie', name: 'SomaFM Indie Pop Rocks!', place: 'San Francisco', about: 'New and classic indie pop, no ads', find: ['Indie Pop Rocks'], home: 'https://somafm.com/indiepop/' },
  { id: 'rp', name: 'Radio Paradise', place: 'California', about: 'Hand-mixed eclectic, no ads', find: ['Radio Paradise Main Mix', 'Radio Paradise'], home: 'https://radioparadise.com' },
];

let cache = {};
try { cache = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8')) || {}; } catch { cache = {}; }
const saveCache = () => { try { fs.writeFileSync(CACHE_FILE, JSON.stringify(cache)); } catch (e) { console.warn('radio cache', e.message); } };

async function rb(pathAndQuery) {
  let last;
  for (const host of RB) {
    try { const r = await safeFetch(host + pathAndQuery, { headers: { 'User-Agent': 'CrateDigger/1 (self-hosted music app)' }, timeout: 4000 }, 1024 * 1024); return JSON.parse(r.buf.toString('utf8')); }
    catch (e) { last = e; }
  }
  throw new Error('Radio Browser unreachable: ' + (last && last.message));
}
// a Radio Browser station in the shape the app uses; HLS needs Safari, so it's skipped unless nothing else exists
const shape = s => ({
  id: 'rb:' + s.stationuuid, name: String(s.name || '').trim().slice(0, 80), place: [s.state, s.country].filter(Boolean).join(', ').slice(0, 80),
  about: String(s.tags || '').split(',').map(t => t.trim()).filter(Boolean).slice(0, 4).join(', '),
  url: s.url_resolved || s.url, home: s.homepage || null, art: s.favicon || null, codec: s.codec || null, bitrate: +s.bitrate || null, hls: !!s.hls, ok: s.lastcheckok === 1, votes: +s.votes || 0,
});
const best = list => list.filter(s => s.url && !s.hls).sort((a, b) => (b.ok - a.ok) || (/^https:/.test(b.url) - /^https:/.test(a.url)) || (b.votes - a.votes))[0] || null;

async function search(q, limit = 25) {
  q = String(q || '').trim().slice(0, 80); if (q.length < 2) return [];
  const list = await rb(`/json/stations/search?name=${encodeURIComponent(q)}&hidebroken=true&order=votes&reverse=true&limit=${limit}`);
  return (Array.isArray(list) ? list : []).map(shape).filter(s => s.url && !s.hls);
}

// Looking up a preset's stream in Radio Browser. Kept a week when found and a day when not (so a station that isn't
// listed doesn't cost a search every time Radio opens). One lookup per station at a time.
const inflight = new Map();
function lookup(p) {
  if (inflight.has(p.id)) return inflight.get(p.id);
  const job = (async () => {
    for (const name of p.find || [p.name]) {
      const hit = best(await search(name, 10));
      if (hit) { cache[p.id] = { url: hit.url, art: hit.art, at: Date.now() }; saveCache(); return cache[p.id]; }
    }
    cache[p.id] = { url: null, miss: true, at: Date.now() }; saveCache(); return cache[p.id];
  })().finally(() => inflight.delete(p.id));
  inflight.set(p.id, job);
  return job;
}
// the stream for a preset: its own address, else what we know (refreshed in the background when it's old), else a
// fresh lookup that gets BUDGET ms (300) before the list goes out without it: the page shows the station as "looking"
// and asks again a few seconds later. A lookup that failed (directory unreachable) is remembered 10 minutes, so it
// doesn't hold up every visit.
const failed = new Map();
async function resolve(p) {
  if (p.url) return { url: p.url };
  const c = cache[p.id], age = c ? Date.now() - c.at : Infinity;
  if (c && age < (c.miss ? DAY : WEEK)) return c;
  const f = failed.get(p.id);
  if (!c && f && Date.now() - f < 10 * 60e3) return { url: null, pending: false, failed: true };
  const job = lookup(p).catch(e => { failed.set(p.id, Date.now()); if (c) return c; throw e; });   // directory down: last known address beats nothing
  if (c) { job.catch(() => {}); return c; }
  const timeout = new Promise(r => setTimeout(() => r({ url: null, pending: true }), BUDGET).unref());
  return Promise.race([job, timeout]);
}

async function stations() {
  return Promise.all(PRESETS.map(async p => {
    const { find, ...pub } = p;
    try { const r = await resolve(p); return { ...pub, url: r.url || null, art: r.art || null, missing: !r.url && !r.pending, pending: !!r.pending }; }
    catch (e) { return { ...pub, url: null, missing: true, error: e.message }; }
  }));
}

// KEXP: what's on right now (cached 20 s so every open tab doesn't ask)
let kexpNow = { at: 0, v: null };
async function nowPlaying(id, u) {
  if (id !== 'kexp') return id ? stationNow(String(id), u) : null;
  if (Date.now() - kexpNow.at < 20000) return kexpNow.v;
  const r = await safeFetch('https://api.kexp.org/v2/plays/?format=json&limit=1', {}, 256 * 1024);
  const p = (JSON.parse(r.buf.toString('utf8')).results || [])[0] || null;
  const show = p && p.show ? await kexpShow(p.show).catch(() => null) : null;
  kexpNow = { at: Date.now(), v: p ? { ...(p.play_type === 'trackplay'
    ? { artist: p.artist, song: p.song, album: p.album, art: p.thumbnail_uri || p.image_uri || null, at: p.airdate }
    : { airbreak: true, at: p.airdate }), ...(show ? { show } : {}) } : null };
  return kexpNow.v;
}
// the show on air and its DJs, with their photos (for the KEXP live theme); a show is asked about once
const kexpShows = new Map();
async function kexpShow(id) {
  if (kexpShows.has(id)) return kexpShows.get(id);
  const r = await safeFetch(`https://api.kexp.org/v2/shows/${encodeURIComponent(id)}/?format=json`, {}, 256 * 1024), s = JSON.parse(r.buf.toString('utf8'));
  let faces = {}; try { faces = await require('./kexp-log').hosts(); } catch {}
  const names = (s.host_names || []).filter(Boolean);
  const v = { id, program: s.program_name || null, tagline: s.tagline || null, image: s.program_image_uri || s.image_uri || null,
    hosts: names.map(n => ({ name: n, image: (faces[n] && faces[n].image) || null })) };
  kexpShows.set(id, v); if (kexpShows.size > 50) kexpShows.delete(kexpShows.keys().next().value);
  return v;
}

// ---- now playing from a station's own playlist (2026-11-19), for stations that don't put titles in the stream ----
// WXYC: the flowsheet JSON their own apps read. KSUA: Spinitron's public now-playing widget. WFUV: their on-air playlist
// page. Each gives artist and song (WXYC also album and cover). An entry older than 20 minutes means talk, a break or
// automation, so it isn't shown as playing now. Anything that fails falls back to the title in the stream.
const OLD = 20 * 60e3;
const unent = t => String(t || '').replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&#0?39;|&apos;|&#x27;/g, "'").replace(/&quot;/g, '"')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/\s+/g, ' ').trim();
const fresh = (at, now) => now === null || !at || !isFinite(at) || now - at < OLD;   // now === null: any age (the service check)
// { entries: [{ id, add_time, entry_type, artist_name, track_title, album_title, artwork_url }], on_air: { dj_name } | null }
function parseWxyc(j, now = Date.now()) {
  const e = (j && Array.isArray(j.entries) ? j.entries : []).filter(x => x && (x.entry_type || 'track') === 'track' && x.artist_name && x.track_title)
    .sort((a, b) => (+b.id || 0) - (+a.id || 0))[0];
  if (!e) return null;
  const at = Date.parse(e.add_time);
  if (!fresh(at, now)) return null;
  return { artist: String(e.artist_name).trim(), song: String(e.track_title).trim(), album: e.album_title || null, label: e.record_label || null,
    art: /^https:\/\//.test(e.artwork_url || '') ? e.artwork_url : null, at: isFinite(at) ? new Date(at).toISOString() : null,
    dj: j.on_air && j.on_air.dj_name ? String(j.on_air.dj_name).slice(0, 80) : null };
}
// Spinitron's widget markup: the newest spin first, with <span class="artist">, "song", "release" and a <time> or
// "spin-time" (a cover <img> sometimes)
function parseSpinitron(html, now = Date.now()) {
  html = String(html || '');
  const pick = cls => { const m = html.match(new RegExp(`<[a-z]+[^>]*class="[^"]*\\b${cls}\\b[^"]*"[^>]*>([\\s\\S]*?)</[a-z]+>`, 'i')); return m ? unent(m[1]) : ''; };
  const artist = pick('artist'), song = pick('song');
  if (!artist || !song) return null;
  const dt = (html.match(/<time[^>]*datetime="([^"]+)"/i) || [])[1], at = dt ? Date.parse(dt) : NaN;
  if (!fresh(at, now)) return null;
  const img = (html.match(/<img[^>]*src="(https:\/\/[^"]+)"/i) || [])[1] || null;
  return { artist, song, album: pick('release') || null, art: img && !/placeholder|default/i.test(img) ? img : null, at: isFinite(at) ? new Date(at).toISOString() : null };
}
// a wall-clock time in New York → epoch ms (WFUV's page says "11/19, 1:35am" in New York time)
function nyTime(mon, day, h, min, now = Date.now()) {
  let y = new Date(now).getUTCFullYear();
  const guess = yy => Date.UTC(yy, mon - 1, day, h, min);
  const off = t => { const p = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(new Date(t));
    const g = k => +p.find(x => x.type === k).value; return Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute')) - t; };
  let t = guess(y); t -= off(t);
  if (t - now > 2 * 864e5) { t = guess(y - 1); t -= off(t); }   // late December looking at early January
  return t;
}
// WFUV's on-air playlist table: rows of Time | Song Title | Artist, newest first
function parseWfuv(html, now = Date.now()) {
  for (const row of String(html || '').match(/<tr[\s\S]*?<\/tr>/gi) || []) {
    const td = (row.match(/<td[\s\S]*?<\/td>/gi) || []).map(unent);
    if (td.length < 3 || !td[1] || !td[2]) continue;
    const m = td[0].match(/(\d{1,2})\/(\d{1,2}),?\s*(\d{1,2}):(\d{2})\s*([ap])\.?m/i);
    const at = m ? nyTime(+m[1], +m[2], (+m[3] % 12) + (/p/i.test(m[5]) ? 12 : 0), +m[4], now ?? Date.now()) : NaN;
    if (!fresh(at, now)) return null;
    return { artist: td[2], song: td[1], album: td[3] || null, at: isFinite(at) ? new Date(at).toISOString() : null };
  }
  return null;
}
const PLAYLIST_URL = {
  wxyc: () => process.env.WXYC_API || 'https://api.wxyc.org/flowsheet',
  wfuv: () => process.env.WFUV_PLAYLIST || 'https://wfuv.org/playlist',
  spinitron: st => `${process.env.SPINITRON_WIDGETS || 'https://widgets.spinitron.com'}/widget/now-playing-v2?station=${encodeURIComponent(st.toLowerCase())}&num=1&cover=1`,
};
async function playlistNow(src) {
  const [kind, arg] = String(src).split(':');
  const url = PLAYLIST_URL[kind] && PLAYLIST_URL[kind](arg || '');
  if (!url) return null;
  const r = await safeFetch(url, { headers: { 'User-Agent': 'CrateDigger/1 (self-hosted music app)', Accept: kind === 'wxyc' ? 'application/json' : 'text/html' }, timeout: 5000 }, 1024 * 1024);
  const body = r.buf.toString('utf8');
  const v = kind === 'wxyc' ? parseWxyc(JSON.parse(body)) : kind === 'wfuv' ? parseWfuv(body) : parseSpinitron(body);
  return v ? { ...v, raw: `${v.artist} - ${v.song}`, from: 'playlist' } : null;
}
// ---- now playing for any station: the song title carried inside the stream (ICY / SHOUTcast metadata) ----
// Ask with "Icy-MetaData: 1"; the server says how many audio bytes come between titles (icy-metaint); read that much,
// then one length byte (×16) and "StreamTitle='Artist - Song';". About 8–64 KB per look, then hang up.
function parseIcy(block) {
  const raw = block.toString('utf8').includes('\uFFFD') ? block.toString('latin1') : block.toString('utf8');
  const m = raw.match(/StreamTitle='([\s\S]*?)';/); if (!m) return null;
  const t = m[1].replace(/\0+$/, '').trim(); return t || null;
}
function splitTitle(t) {
  if (!t) return null;
  const m = t.match(/^(.{1,150}?)\s+[-–—]\s+(.{1,250})$/);
  return m ? { artist: m[1].trim(), song: m[2].trim(), raw: t } : { artist: null, song: t, raw: t };
}
async function icyTitle(url) {
  const { res, req } = await openStream(url, { 'Icy-MetaData': '1' });
  return readIcy(res, req);
}
// the part that reads a response (separate so tests can hand it a local stream)
function readIcy(res, req) {
  const every = +res.headers['icy-metaint'];
  if (!every || every > 512 * 1024) { req.destroy(); return { none: true }; }
  return new Promise((done, fail) => {
    let buf = Buffer.alloc(0); const stop = (v, e) => { clearTimeout(timer); try { req.destroy(); } catch {} e ? fail(e) : done(v); };
    const timer = setTimeout(() => stop(null, new Error('the station took too long to send a title')), 12000);
    res.on('data', c => {
      buf = Buffer.concat([buf, c]);
      if (buf.length <= every) return;
      const len = buf[every] * 16;
      if (len === 0) return stop({ title: null });                 // nothing this time: the station isn't sending a title now
      if (buf.length >= every + 1 + len) stop({ title: parseIcy(buf.subarray(every + 1, every + 1 + len)) });
    });
    res.on('error', e => stop(null, e)); res.on('end', () => stop({ title: null }));
  });
}

// what each station played: saved when the title changes (cadence.db, table radio_plays)
let hdb = null;
function hist() {
  if (hdb) return hdb;
  const { DatabaseSync } = require('node:sqlite');
  hdb = new DatabaseSync(path.join(DATA, 'cadence.db'));
  require('../lib/sqlite-tune').tune(hdb, { cacheMB: 8, mmapMB: 64 });
  hdb.exec(`CREATE TABLE IF NOT EXISTS radio_plays (id INTEGER PRIMARY KEY AUTOINCREMENT, station TEXT NOT NULL, at INTEGER NOT NULL, artist TEXT, song TEXT, raw TEXT);
    CREATE INDEX IF NOT EXISTS radio_plays_station ON radio_plays(station, at);
    CREATE TABLE IF NOT EXISTS radio_follow (station TEXT PRIMARY KEY, name TEXT, url TEXT, since INTEGER);
    CREATE TABLE IF NOT EXISTS radio_names (raw TEXT PRIMARY KEY, kind TEXT, artist TEXT, song TEXT, by TEXT, at INTEGER);
    CREATE TABLE IF NOT EXISTS radio_names_meta (k TEXT PRIMARY KEY, v);
    CREATE INDEX IF NOT EXISTS radio_plays_raw ON radio_plays(raw);
    CREATE INDEX IF NOT EXISTS radio_plays_artist ON radio_plays(artist COLLATE NOCASE);   -- the artist page (2026-12-09)
    CREATE INDEX IF NOT EXISTS radio_names_at ON radio_names(at);`);
  for (const c of ['hint TEXT', 'note TEXT']) { try { hdb.exec('ALTER TABLE radio_names ADD COLUMN ' + c); } catch { /* already there */ } }
  return hdb;
}
function remember(station, n) {
  if (!n || !n.raw) return;
  try {
    n = named(n);
    const dec = (() => { try { return hist().prepare('SELECT kind FROM radio_names WHERE raw = ?').get(n.raw); } catch { return null; } })();
    const nm = n.artist && !(dec && dec.kind) && notMusic(n.raw, n.artist, station);   // a text you undid or fixed stays as you left it
    if (nm) { try { hist().prepare('INSERT OR IGNORE INTO radio_names (raw, hint) VALUES (?, ?)').run(n.raw, nm); } catch {} }   // checked first: is it a real artist? (namesStep)
    const d = hist(), last = d.prepare('SELECT raw FROM radio_plays WHERE station = ? ORDER BY at DESC, id DESC LIMIT 1').get(station);
    if (!last || last.raw !== n.raw) d.prepare('INSERT INTO radio_plays (station, at, artist, song, raw) VALUES (?, ?, ?, ?, ?)').run(station, Math.round(Date.now() / 1000), n.artist, n.song, n.raw);
  } catch (e) { console.warn('radio history', e.message); }
}
/* Tidier names (user, 2026-12-04: "point Radar at Ollama… what else can we do with Ollama"). Stations send messy
   now-playing text ("ARTIST / Song (live in studio)", "CFRC 101.9fm - Frisson Radio", "Song by Artist"). The rules split
   on " - "; a text the rules aren't sure about is asked about once, by Ollama (or Claude, Radar's AI settings), and the
   answer is kept in radio_names and used for every play with that text, old and new. The AI may only pick words out of
   the text: an artist or song that isn't in it is thrown away, so nothing it invents reaches a page. What isn't a
   song (a show, the station's name, an ad) keeps its text but no artist, so it isn't counted as a play of anyone. */
/* Not music at all (user, 2026-12-05: Radar's Canada list showed "Met Radio 1280 AM", "Airtime" and "RCHKR
   CZWARTEK.2026" as artists): a station's own name, call letters or frequency where the artist goes, the playout
   software's idle text, or an all-capitals code with a year (a show or ad label). Decided by these rules straight
   away (no AI), kept in radio_names as by 'rules', so they show on AI corrections and can be undone. */
const PLAYOUT = /^(airtime|libretime|rivendell|azuracast|radio ?dj|station ?id|unknown( artist)?|various( artists)?|n\/?a|none|untitled|stream(ing)?|offline|off ?air|on ?air|test)$/i;
const GENERIC = new Set(['radio', 'the', 'fm', 'am', 'community', 'campus', 'island', 'music']);
const reEsc = x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function notMusic(raw, artist, station) {
  const a = String(artist || '').trim(), t = String(raw || '').trim();
  if (PLAYOUT.test(a) || PLAYOUT.test(t)) return 'station';
  if (!a) return null;
  const p = PRESETS.find(x => x.id === station);
  const marks = p ? [...(p.find || []), ...String(p.name).split(/\s+/)].map(m => String(m).toLowerCase()).filter(m => m.length >= 3 && !GENERIC.has(m)) : [];
  if (marks.some(m => new RegExp('(^|[^a-z0-9.])' + reEsc(m) + '([^a-z0-9.]|$)').test(a.toLowerCase()))) return 'station';
  if (/\b\d{2,4}(\.\d)?\s*(fm|am)\b|\b(fm|am)\s*\d{2,4}\b|\bradio\b.*\b\d{2,4}(\.\d)?\b/i.test(a)) return 'station';
  if (!/[a-z]/.test(a) && /[A-Z]{3,}/.test(a) && /[._-]\d{4}\b|\b20\d\d$/.test(a)) return 'other';
  return null;
}
// how often a text has to come round before it can be dropped as not music (RADIO_NOT_MUSIC_PLAYS / _DAYS)
const NOT_MUSIC_MIN = { plays: Math.max(1, +process.env.RADIO_NOT_MUSIC_PLAYS || 5), days: Math.max(1, +process.env.RADIO_NOT_MUSIC_DAYS || 2) };
const REPEATED = "(SELECT COUNT(*) FROM radio_plays p WHERE p.raw = n.raw) >= ? AND (SELECT COUNT(DISTINCT p.at / 86400) FROM radio_plays p WHERE p.raw = n.raw) >= ?";
const SEP = /\s[-–—]\s/g;
function doubtful(raw, artist) {
  const t = String(raw || '');
  if (!artist || (t.match(SEP) || []).length !== 1 || artist.length > 60) return true;
  return /[\/|"“”]|\bby\b|\bnow playing\b|\b(live|in studio|session|fm|radio|show|hour|presents|podcast|news|weather|station)\b/i.test(t);
}
const squash = x => String(x || '').toLowerCase().replace(/\s+/g, ' ').trim();
// a decided text's answer for a new play (unchanged when nothing is decided yet)
function named(n) {
  try {
    const r = hist().prepare('SELECT kind, artist, song FROM radio_names WHERE raw = ? AND kind IS NOT NULL').get(n.raw);
    if (!r || r.kind === 'kept' || r.kind === 'undone') return n;   // kept: the AI's answer didn't hold up; undone: you took it back. The rules' split stands
    return r.kind === 'song' ? { ...n, artist: r.artist, song: r.song } : { ...n, artist: null, song: n.raw };
  } catch { return n; }
}
const NAMES_PROMPT = 'Each numbered line is the now-playing text a radio station sent. Say what each one is and split it, copying words '
  + 'exactly from the text: never add, translate or correct anything. kind is "song" for a piece of music, "show" for a programme or DJ, '
  + '"station" for the station\'s own name or slogan, "ad" for an advert, "other" for anything else. For a song, artist and song are the '
  + 'performer and the title as written, leaving out extras like "(live in studio)", "now playing" or the show\'s name. '
  + 'Reply with JSON only: [{"i":0,"kind":"song","artist":"…","song":"…"}]\n\n';
async function namesStep() {
  const ai = await import('./radar/lib/ai.mjs'), { knownArtist } = require('../lib/known-artist');
  const d = hist(), meta = (k, v) => v === undefined ? ((d.prepare('SELECT v FROM radio_names_meta WHERE k = ?').get(k) || {}).v ?? null) : d.prepare('INSERT OR REPLACE INTO radio_names_meta (k, v) VALUES (?, ?)').run(k, v);
  const rule = raw => splitTitle(raw), restore = d.prepare('UPDATE radio_plays SET artist = ?, song = ? WHERE raw = ?'), clear = d.prepare('UPDATE radio_plays SET artist = NULL, song = raw WHERE raw = ?');
  // 0. (once) the rules' first calls, made before the real-artist check, are checked again: plays back as they were
  if ((+meta('rulesV') || 0) < 3) {
    d.exec('BEGIN'); try {
      for (const r of d.prepare("SELECT raw, kind FROM radio_names WHERE by = 'rules' AND note IS NULL AND kind IS NOT NULL").all()) {
        d.prepare('UPDATE radio_names SET hint = ?, kind = NULL, by = NULL, at = NULL WHERE raw = ?').run(r.kind, r.raw);
        const x = rule(r.raw); restore.run(x.artist, x.song, r.raw);
      }
      meta('cursor', 0); meta('rulesV', 3); d.exec('COMMIT');
    } catch (e) { d.exec('ROLLBACK'); throw e; }
  }
  // 1. queue the texts the rules aren't sure about, and the ones they think aren't music (a few thousand plays at a time)
  const cur = +meta('cursor') || 0, rows = d.prepare('SELECT id, raw, artist, station FROM radio_plays WHERE id > ? ORDER BY id LIMIT 5000').all(cur);
  const sched = require('../lib/scheduler'), prog = what => { const c = d.prepare('SELECT SUM(kind IS NOT NULL OR hint IS NULL) AS total, SUM(kind IS NOT NULL) AS done FROM radio_names').get(); sched.progress('radio-names', { done: c.done || 0, total: c.total || 0, unit: 'names', what }); };
  if (rows.length) { const max = (d.prepare('SELECT MAX(id) AS m FROM radio_plays').get() || {}).m || 0; prog(`looking through plays (up to #${rows[rows.length - 1].id.toLocaleString('en')} of ${max.toLocaleString('en')})`); }
  if (rows.length) {
    const q = d.prepare('INSERT OR IGNORE INTO radio_names (raw) VALUES (?)');
    const hint = d.prepare('INSERT INTO radio_names (raw, hint) VALUES (?, ?) ON CONFLICT (raw) DO UPDATE SET hint = excluded.hint WHERE radio_names.kind IS NULL');
    d.exec('BEGIN'); try {
      for (const r of rows) {
        if (!r.raw) continue;
        const nm = r.artist && notMusic(r.raw, r.artist, r.station);
        if (nm) hint.run(r.raw, nm); else if (doubtful(r.raw, r.artist)) q.run(r.raw);
      }
      meta('cursor', rows[rows.length - 1].id); d.exec('COMMIT');
    } catch (e) { d.exec('ROLLBACK'); throw e; }
  }
  // 2. what the rules think isn't music: only if the name isn't an artist anywhere (KEXP, the station histories,
  // MusicBrainz, Deezer). An artist found anywhere stays a play (user, 2026-12-05: "afraid of obscure stuff getting missed")
  // and only once it has repeated (user, 2026-12-05: "maybe do a threshold?"): station names and show codes come round
  // again and again; a small band played once or twice keeps its plays while it waits
  let ruled = 0;
  for (const r of d.prepare(`SELECT raw, hint FROM radio_names n WHERE kind IS NULL AND hint IS NOT NULL AND ${REPEATED} LIMIT 40`).all(NOT_MUSIC_MIN.plays, NOT_MUSIC_MIN.days)) {
    const x = rule(r.raw), name = x.artist || r.raw, k = await knownArtist(name), now = Math.round(Date.now() / 1000);
    if (k.known) { d.prepare("UPDATE radio_names SET kind = 'kept', by = 'rules', at = ?, note = ? WHERE raw = ?").run(now, `kept: ${name} is an artist (${k.where})`, r.raw); restore.run(x.artist, x.song, r.raw); }
    else { d.prepare("UPDATE radio_names SET kind = ?, by = 'rules', at = ?, note = ? WHERE raw = ?").run(r.hint, now, `${name}: not found as an artist on KEXP, the station histories, MusicBrainz or Deezer`, r.raw); clear.run(r.raw); }
    ruled++;
  }
  if (ruled) prog(`checked ${ruled} the rules flagged as not music`);
  if (!ai.hasAI()) { const more = rows.length === 5000 || d.prepare(`SELECT 1 FROM radio_names n WHERE kind IS NULL AND hint IS NOT NULL AND ${REPEATED}`).get(NOT_MUSIC_MIN.plays, NOT_MUSIC_MIN.days); prog('the rules did their part; the rest waits for Ollama or Claude'); return more ? { again: 60e3 } : { again: 3600e3 }; }
  // 3. ask the AI about some of the queue
  const per = ai.usesOllama() ? 20 : 40, todo = d.prepare('SELECT raw FROM radio_names WHERE kind IS NULL AND hint IS NULL LIMIT ?').all(per * 3).map(r => r.raw);
  let done = 0;
  for (let i = 0; i < todo.length; i += per) {
    const batch = todo.slice(i, i + per);
    let ans; try { ans = await ai.askAI(NAMES_PROMPT + batch.map((t, k) => `${k}. ${t}`).join("\n"), 3000, "radio-names"); } catch (e) { if (!done) throw e; break; }
    // an answer that can't be read at all: those texts keep the rules' reading (and can be asked again on AI corrections)
    let out; try { out = ai.parseJson(ans); } catch { out = []; }
    const logId = ai.last.id, keptL = [], by = ai.aiName(), now = Math.round(Date.now() / 1000);
    // decide first (the real-artist check is a lookup), then write it all at once
    const dec = [];
    for (const [k, raw] of batch.entries()) {
      const a = (Array.isArray(out) ? out : []).find(x => x && +x.i === k);
      const kind = a && ['song', 'show', 'station', 'ad', 'other'].includes(a.kind) ? a.kind : 'kept';
      const inText = x => x && squash(raw).includes(squash(x));
      if (kind === 'song' && inText(a.artist) && inText(a.song)) dec.push({ raw, kind: 'song', artist: String(a.artist).trim(), song: String(a.song).trim(), line: `${raw}  →  ${String(a.artist).trim()} / ${String(a.song).trim()}` });
      else if (kind !== 'song' && kind !== 'kept') {
        const x = rule(raw), kn = x.artist ? await knownArtist(x.artist) : { known: false };
        const rep = d.prepare('SELECT COUNT(*) AS n, COUNT(DISTINCT at / 86400) AS days FROM radio_plays WHERE raw = ?').get(raw);
        if (kn.known) dec.push({ raw, kind: 'kept', note: `kept: the AI said ${kind}, but ${x.artist} is an artist (${kn.where})`, line: `${raw}  →  kept (${x.artist} is an artist on ${kn.where})` });
        else if (rep.n < NOT_MUSIC_MIN.plays || rep.days < NOT_MUSIC_MIN.days) dec.push({ raw, kind: null, hint: kind, line: `${raw}  →  maybe not a song (${kind}); waits until it comes round ${NOT_MUSIC_MIN.plays} times` });
        else dec.push({ raw, kind, line: `${raw}  →  not a song (${kind})` });
      } else dec.push({ raw, kind: 'kept', line: `${raw}  →  left as it was${a ? ' (the answer used words not in the text)' : ' (no answer for it)'}` });   // an answer with words that aren't in the text: the rules' split stays
    }
    const up = d.prepare('UPDATE radio_names SET kind = ?, artist = ?, song = ?, by = ?, at = ?, note = ? WHERE raw = ?');
    d.exec('BEGIN');
    try {
      for (const x of dec) {
        if (x.hint) { d.prepare('UPDATE radio_names SET hint = ? WHERE raw = ?').run(x.hint, x.raw); keptL.push(x.line); done++; continue; }
        up.run(x.kind, x.artist || null, x.song || null, by, now, x.note || null, x.raw);
        if (x.kind === 'song') restore.run(x.artist, x.song, x.raw); else if (x.kind !== 'kept') clear.run(x.raw);
        keptL.push(x.line); done++;
      }
      d.exec('COMMIT');
    } catch (e) { d.exec('ROLLBACK'); throw e; }
    ai.kept(logId, keptL.join('\n'));
    prog(`sorted ${batch.length} names, e.g. "${String(batch[0]).slice(0, 50)}"`);
  }
  if (!todo.length && !ruled) prog('nothing waiting');
  const left = d.prepare(`SELECT COUNT(*) AS n FROM radio_names n WHERE kind IS NULL AND (hint IS NULL OR (${REPEATED}))`).get(NOT_MUSIC_MIN.plays, NOT_MUSIC_MIN.days).n;
  return left || rows.length === 5000 ? { again: 60e3, note: `${done + ruled} names sorted, ${left} to go` } : { note: done + ruled ? `${done + ruled} names sorted` : 'nothing new to sort' };
}
/* AI corrections (user, 2026-12-05: "a screen where you look at the corrections to monitor and roll back if needed"):
   every text the AI sorted, what the rules made of it, what it became, how many plays that changed. Undo puts the plays
   back to the rules' split and keeps it that way (never asked again); Fix is your own artist and song; Ask again puts
   it back in the queue. */
const NAME_KINDS = { changed: "kind = 'song'", notsong: "kind IN ('show', 'station', 'ad', 'other')", kept: "kind = 'kept'", undone: "kind = 'undone'", yours: "by = 'you'", waiting: 'kind IS NULL' };
function names({ kind = 'all', q = '', limit = 50, before = null } = {}) {
  const d = hist(), w = [kind === 'all' ? 'kind IS NOT NULL' : NAME_KINDS[kind] || 'kind IS NOT NULL'], a = [];
  if (q) { w.push('(raw LIKE ? OR artist LIKE ? OR song LIKE ?)'); const l = '%' + String(q).slice(0, 80) + '%'; a.push(l, l, l); }
  if (before) { w.push('COALESCE(at, 0) < ?'); a.push(+before); }
  const rows = d.prepare(`SELECT raw, kind, artist, song, by, at, note, hint FROM radio_names WHERE ${w.join(' AND ')} ORDER BY COALESCE(at, 0) DESC, raw LIMIT ?`).all(...a, Math.min(200, +limit || 50));
  const plays = d.prepare('SELECT COUNT(*) AS n, GROUP_CONCAT(DISTINCT station) AS st FROM radio_plays WHERE raw = ?');
  const counts = Object.fromEntries(Object.entries(NAME_KINDS).map(([k, c]) => [k, d.prepare(`SELECT COUNT(*) AS n FROM radio_names WHERE ${c}`).get().n]));
  const days = d.prepare('SELECT COUNT(DISTINCT at / 86400) AS n FROM radio_plays WHERE raw = ?');
  return { counts, min: NOT_MUSIC_MIN, rows: rows.map(r => { const p = plays.get(r.raw), rule = splitTitle(r.raw);
    if (r.kind == null && r.hint) r.note = `maybe not music (${r.hint}): waits until it has come round ${NOT_MUSIC_MIN.plays} times on ${NOT_MUSIC_MIN.days} days (${p.n} play${p.n === 1 ? '' : 's'} on ${days.get(r.raw).n} day${days.get(r.raw).n === 1 ? '' : 's'} so far), and is checked against KEXP, MusicBrainz and Deezer first`; return { ...r, plays: p.n, stations: p.st ? p.st.split(',').slice(0, 4) : [], rule: { artist: rule.artist, song: rule.song } }; }) };
}
function setName(raw, { kind, artist = null, song = null, by }) {
  const d = hist(), r = d.prepare('SELECT raw FROM radio_names WHERE raw = ?').get(String(raw || ''));
  if (!r) { const e = new Error('not found'); e.code = 404; throw e; }
  const now = Math.round(Date.now() / 1000);
  d.exec('BEGIN');
  try {
    d.prepare('UPDATE radio_names SET kind = ?, artist = ?, song = ?, by = ?, at = ? WHERE raw = ?').run(kind, artist, song, by, kind == null ? null : now, r.raw);
    const rule = splitTitle(r.raw), use = kind === 'song' ? { artist, song } : ['show', 'station', 'ad', 'other'].includes(kind) ? { artist: null, song: r.raw } : { artist: rule.artist, song: rule.song };
    d.prepare('UPDATE radio_plays SET artist = ?, song = ? WHERE raw = ?').run(use.artist, use.song, r.raw);
    d.exec('COMMIT');
  } catch (e) { d.exec('ROLLBACK'); throw e; }
  return { ok: true };
}
const undoName = raw => setName(raw, { kind: 'undone', by: 'you' });
const askAgain = raw => setName(raw, { kind: null, by: null });
function fixName(raw, artist, song) {
  artist = String(artist || '').trim().slice(0, 150); song = String(song || '').trim().slice(0, 250);
  if (!artist || !song) { const e = new Error('an artist and a song, please'); e.code = 400; throw e; }
  return setName(raw, { kind: 'song', artist, song, by: 'you' });
}
require('../lib/scheduler').add('radio-names', namesStep, { label: 'Radio: tidier song names (Ollama or Claude, once per text)', quiet: true, every: 30 * 60e3, first: +process.env.RADIO_NAMES_DELAY || 5 * 60e3, retry: 30 * 60e3 });

// station id → its stream: a preset (looked up), or a saved station whose address the page sends along
async function streamFor(id, u) {
  const p = PRESETS.find(x => x.id === id);
  if (p) { const r = await resolve(p); return r.url || null; }
  if (u && /^https?:\/\//i.test(u)) return String(u).slice(0, 2000);
  try { const f = hist().prepare('SELECT url FROM radio_follow WHERE station = ?').get(id); return f ? f.url : null; } catch { return null; }
}
const nowCache = new Map(), nowInflight = new Map();
async function stationNow(id, u) {
  const c = nowCache.get(id); if (c && Date.now() - c.at < 20000) return c.v;
  if (nowInflight.has(id)) return nowInflight.get(id);
  const job = (async () => {
    const p = PRESETS.find(x => x.id === id);
    let v = null;
    const lv = LIVE_PUB[id]; if (lv && lv.v && Date.now() - lv.at < 30 * 60e3) { nowCache.set(id, { at: Date.now(), v: lv.v }); return lv.v; }   // the live feed below
    if (p && p.playlist) { try { v = await playlistNow(p.playlist); } catch { v = null; } }
    if (v) { remember(id, v); nowCache.set(id, { at: Date.now(), v }); return v; }
    const url = await streamFor(id, u); if (!url) return null;
    try { const r = await icyTitle(url); v = r.none ? { none: true } : r.title ? { ...splitTitle(r.title), at: new Date().toISOString() } : { quiet: true }; }
    catch (e) { v = { error: e.message.slice(0, 120) }; }
    if (v && v.raw) remember(id, v);
    nowCache.set(id, { at: Date.now(), v }); return v;
  })().finally(() => nowInflight.delete(id));
  nowInflight.set(id, job); return job;
}
// SomaFM (user, 2026-11-16, from their API list): ~40 listener-supported channels, no ads, each with what's playing.
// Their channel list is public JSON; kept 10 minutes. Streams are .pls playlists, which the NAS relay opens.
let somaCache = { at: 0, v: null };
async function soma() {
  if (somaCache.v && Date.now() - somaCache.at < 10 * 60e3) return somaCache.v;
  const base = (process.env.SOMAFM_API || 'https://somafm.com').replace(/\/$/, '');
  const r = await safeFetch(base + '/channels.json', { headers: { Accept: 'application/json' }, timeout: 8000 }, 2 * 1024 * 1024);
  const j = JSON.parse(r.buf.toString('utf8'));
  const pick = c => { const l = (c.playlists || []).filter(p => p && p.url); return (l.find(p => p.format === 'mp3' && p.quality === 'highest') || l.find(p => p.format === 'mp3') || l.find(p => /aac/.test(p.format || '')) || l[0] || {}).url || null; };
  const v = (j.channels || []).map(c => ({ id: 'soma:' + String(c.id || '').replace(/[^a-z0-9_-]/gi, ''), name: String(c.title || c.id || '').slice(0, 80), place: String(c.genre || '').replace(/\|/g, ', ').slice(0, 80),
    about: String(c.description || '').slice(0, 200), now: c.lastPlaying ? String(c.lastPlaying).slice(0, 160) : null, listeners: +c.listeners || 0,
    art: c.largeimage || c.xlimage || c.image || null, home: `https://somafm.com/${encodeURIComponent(c.id || '')}/`, url: pick(c) }))
    .filter(c => c.url && c.id !== 'soma:').sort((a, b) => b.listeners - a.listeners);
  somaCache = { at: Date.now(), v }; return v;
}
// who these stations played lately, most first (Music Radar's Close to home)
function artistCounts(stations, sinceSec, limit = 300) {
  try {
    return hist().prepare(`SELECT MIN(artist) AS artist, station, COUNT(*) AS n FROM radio_plays WHERE station IN (${stations.map(() => '?').join(',')}) AND at > ? AND artist IS NOT NULL AND artist != '' GROUP BY artist COLLATE NOCASE, station ORDER BY n DESC LIMIT ?`).all(...stations, Math.floor(sinceSec), limit);
  } catch (e) { return []; }
}
// a Radio station whose plays Station histories also collects (stations.db), by its id there (2026-12-04: picking
// Radio Paradise on Radio showed "nothing saved yet" while Station histories had weeks of its plays)
const ARCHIVE_ID = { rp: 'rp:main', somaindie: 'soma:indiepop' };
const archiveId = id => ARCHIVE_ID[id] || (/^soma:[a-z0-9_-]+$/i.test(id) ? id : /^(abc|bbc|mpr):/.test(id) ? id : null);
function history(id, limit = 50) {
  const n = Math.max(1, Math.min(500, +limit || 50));
  let list = [];
  if (id === 'kexp') { try { list = require('./kexp-log').recent({ limit: n }).map(p => ({ at: p.at, artist: p.artist, song: p.song, album: p.album })); } catch { list = []; } }
  else {
    list = hist().prepare('SELECT at, artist, song, raw FROM radio_plays WHERE station = ? ORDER BY at DESC, id DESC LIMIT ?').all(String(id), n).map(r => ({ ...r, at: new Date(r.at * 1000).toISOString() }));
    const aid = archiveId(String(id));
    if (aid) try {
      // both, newest first; the same song within two minutes is one play
      const more = require('./stations').plays(aid, { limit: n }), seen = new Set(list.map(p => (p.song || p.raw || '').toLowerCase() + '|' + Math.round(Date.parse(p.at) / 120000)));
      for (const p of more) { const k = (p.song || '').toLowerCase() + '|' + Math.round(Date.parse(p.at) / 120000); if (!seen.has(k)) { seen.add(k); list.push({ at: p.at, artist: p.artist, song: p.song, album: p.album }); } }
      list.sort((a, b) => (a.at < b.at ? 1 : -1)); list = list.slice(0, n);
    } catch { /* Station histories off or not ready: just this station's own */ }
  }
  const f = id === 'kexp' ? null : hist().prepare('SELECT since FROM radio_follow WHERE station = ?').get(String(id));
  return { station: id, follow: id === 'kexp' ? 'kexp' : !!f, since: f ? new Date(f.since * 1000).toISOString() : null, plays: list };
}
// followed artists: plays on stations whose history the NAS keeps (or that you listened to), since a time
function playsFor(name, sinceSec, limit = 20) {
  try {
    return hist().prepare(`SELECT p.station, p.at, p.song, f.name FROM radio_plays p LEFT JOIN radio_follow f ON f.station = p.station
      WHERE p.artist = ? COLLATE NOCASE AND p.at > ? ORDER BY p.at DESC LIMIT ?`).all(String(name), Math.floor(sinceSec), limit)
      .map(r => ({ ...r, name: r.name || (PRESETS.find(x => x.id === r.station) || {}).name || r.station }));
  } catch (e) { return []; }
}
// "Keep a history": the NAS looks every couple of minutes, even when nobody is listening
function follow({ id, name, url, on }) {
  if (!id || id === 'kexp') throw Object.assign(new Error('Which station?'), { code: 400 });
  const d = hist();
  if (on) d.prepare('INSERT OR REPLACE INTO radio_follow (station, name, url, since) VALUES (?, ?, ?, COALESCE((SELECT since FROM radio_follow WHERE station = ?), ?))')
    .run(String(id), String(name || id).slice(0, 120), url && /^https?:\/\//i.test(url) ? String(url).slice(0, 2000) : null, String(id), Math.round(Date.now() / 1000));
  else d.prepare('DELETE FROM radio_follow WHERE station = ?').run(String(id));
  return history(id, 20);
}
// ---- live now-playing feeds, logged as each track starts (user, 2026-11-30: CFRC "grab the playing constantly and
// log it") ----
// Radiomast (CFRC's stream host) pushes each new title on <stream>/metadata as Server-Sent Events: data: {"metadata":
// "Artist - Title", …}. One connection per station stays open on the music side, reconnecting after a drop (5 s,
// doubling to 5 minutes) and when it's been silent for 20 minutes. Show names between songs ("CFRC 101.9fm - Frisson
// Radio (Syndicated)") are kept as the current show, not as plays. These stations are always kept (radio_follow).
const LIVE = new Map();
// what the pages see (the listener runs in the background work process since 2026-12-01; lib/jobs-link.js copies this)
const LIVE_PUB = require('../lib/jobs-link').share('radio-live', {});
const pub = (id, st) => { LIVE_PUB[id] = { v: st.v, show: st.show, at: st.at, connected: !!st.req }; };
function parseSse(chunk, carry) {
  const text = carry + chunk, events = text.split(/\r?\n\r?\n/), rest = events.pop(), out = [];
  for (const ev of events) { const data = ev.split(/\r?\n/).filter(l => l.startsWith('data:')).map(l => l.slice(5).replace(/^ /, '')).join('\n'); if (data) out.push(data); }
  return { out, rest: rest.length > 64 * 1024 ? '' : rest };
}
function liveTitle(p, data) {
  let t = data; try { const j = JSON.parse(data); t = j.metadata ?? j.title ?? j.StreamTitle ?? (j.artist && j.title ? j.artist + ' - ' + j.title : null); } catch {}
  t = String(t || '').trim(); if (!t) return null;
  const v = splitTitle(t); if (!v) return null;
  if ((p.show && (p.show.test(v.artist || '') || p.show.test(t))) || !v.artist) return { show: t };
  return { ...v, at: new Date().toISOString() };
}
function listen(p) {
  const st = LIVE.get(p.id) || { at: 0, v: null, show: null, wait: 5000, req: null }; LIVE.set(p.id, st);
  if (st.req) return;   // already connected
  let carry = '', watchdog = null, over = false;
  // once per connection: a drop fires 'end' and 'error' (and the watchdog destroys the request, which fires them too),
  // and reconnecting for each doubled the connections every drop (2026-12-01)
  const again = () => { if (over) return; over = true; clearTimeout(watchdog); try { st.req && st.req.destroy(); } catch {} st.req = null; pub(p.id, st); setTimeout(() => listen(p), st.wait).unref(); st.wait = Math.min(st.wait * 2, 5 * 60e3); };
  const feed = (process.env.RADIO_LIVE_BASE ? process.env.RADIO_LIVE_BASE.replace(/\/$/, '') + '/' + p.id : p.url.replace(/\/$/, '')) + '/metadata';
  // (tests point RADIO_LIVE_BASE at a local fake, which the public-address guard in openStream would refuse)
  const opener = process.env.RADIO_LIVE_BASE ? u => new Promise((ok, no) => { const req = http.get(u, { headers: { Accept: 'text/event-stream' } }, res => ok({ res, req })); req.on('error', no); }) : u => openStream(u, { Accept: 'text/event-stream', 'Cache-Control': 'no-cache' });
  opener(feed).then(({ res, req }) => {
    st.req = req; pub(p.id, st);
    if (res.statusCode !== 200) { res.resume(); return again(); }
    req.setTimeout(0); if (req.socket) req.socket.setTimeout(0);
    const quiet = () => { clearTimeout(watchdog); watchdog = setTimeout(again, +process.env.RADIO_LIVE_QUIET || 20 * 60e3); watchdog.unref(); };
    quiet(); st.wait = 5000;
    res.setEncoding('utf8');
    res.on('data', c => { quiet(); const r = parseSse(c, carry); carry = r.rest;
      for (const d of r.out) { const v = liveTitle(p, d); if (!v) continue;
        if (v.show) { st.show = v.show; pub(p.id, st); continue; }
        if (st.v && st.v.raw === v.raw) continue;
        st.v = v; st.at = Date.now(); remember(p.id, v); nowCache.set(p.id, { at: Date.now(), v }); pub(p.id, st); } });
    res.on('end', again); res.on('error', again); res.on('close', again); req.on('error', again);
  }, again);
}
function startLive() {
  for (const p of PRESETS.filter(x => x.live === 'radiomast')) {
    try { hist().prepare('INSERT OR IGNORE INTO radio_follow (station, name, url, since) VALUES (?, ?, ?, ?)').run(p.id, p.name, p.url, Math.round(Date.now() / 1000)); } catch (e) { console.warn('radio live', e.message); }
    listen(p);
  }
}
// the stations you keep a history of, for Station histories (2026-12-04, user: "is station history showing the radio
// stations we choose to save also"): each with how many plays are kept and since when
function kept() {
  try {
    return hist().prepare(`SELECT f.station AS id, f.name, f.since, COUNT(p.id) AS plays, MIN(p.at) AS first, MAX(p.at) AS last FROM radio_follow f
      LEFT JOIN radio_plays p ON p.station = f.station GROUP BY f.station ORDER BY f.name COLLATE NOCASE`).all()
      .map(r => ({ id: r.id, name: r.name || r.id, plays: r.plays, first: r.first ? new Date(r.first * 1000).toISOString() : null, last: r.last ? new Date(r.last * 1000).toISOString() : null, since: r.since ? new Date(r.since * 1000).toISOString() : null }));
  } catch { return []; }
}
// one artist on the stations you keep (the artist page, 2026-12-09)
function keptForArtist(name) {
  try {
    return hist().prepare(`SELECT p.station AS id, MIN(f.name) AS name, COUNT(*) AS plays, MIN(p.at) AS first, MAX(p.at) AS last FROM radio_plays p
      LEFT JOIN radio_follow f ON f.station = p.station WHERE p.artist = ? COLLATE NOCASE GROUP BY p.station`).all(String(name || ''))
      .map(r => ({ id: r.id, name: r.name || r.id, plays: r.plays, first: new Date(r.first * 1000).toISOString().slice(0, 7), last: new Date(r.last * 1000).toISOString().slice(0, 7) }));
  } catch { return []; }
}
function keptForSong(artist, song) {
  try {
    return hist().prepare(`SELECT p.station AS id, MIN(f.name) AS name, COUNT(*) AS plays, MIN(p.at) AS first, MAX(p.at) AS last FROM radio_plays p
      LEFT JOIN radio_follow f ON f.station = p.station WHERE p.artist = ? COLLATE NOCASE AND p.song = ? COLLATE NOCASE GROUP BY p.station`).all(String(artist || ''), String(song || ''))
      .map(r => ({ id: r.id, name: r.name || r.id, plays: r.plays, first: new Date(r.first * 1000).toISOString().slice(0, 7), last: new Date(r.last * 1000).toISOString().slice(0, 7) }));
  } catch { return []; }
}
function keptPlays(id, { limit = 60, before = null } = {}) {
  const n = Math.max(1, Math.min(500, +limit || 60));
  const rows = before ? hist().prepare('SELECT at, artist, song, raw FROM radio_plays WHERE station = ? AND at < ? ORDER BY at DESC, id DESC LIMIT ?').all(String(id), +before, n)
    : hist().prepare('SELECT at, artist, song, raw FROM radio_plays WHERE station = ? ORDER BY at DESC, id DESC LIMIT ?').all(String(id), n);
  return rows.map(r => ({ at: new Date(r.at * 1000).toISOString(), artist: r.artist, song: r.song || (!r.artist ? r.raw : null) }));
}
function keptTop(id, { days = 30, limit = 30 } = {}) {
  const since = Math.floor(Date.now() / 1000) - Math.max(1, Math.min(36500, +days || 30)) * 86400;
  return hist().prepare(`SELECT MIN(artist) AS artist, COUNT(*) AS plays FROM radio_plays WHERE station = ? AND at >= ? AND artist IS NOT NULL AND artist != '' GROUP BY artist COLLATE NOCASE ORDER BY plays DESC LIMIT ?`).all(String(id), since, Math.max(1, Math.min(100, +limit || 30)));
}
// bringing the kept-station history over from another machine (2026-12-04, moving from the NAS to the box): copy the
// old machine's cadence.db (and its -wal, if there is one) into data/ as old-cadence.db; its kept stations and their
// plays are added once (nothing twice, nothing on this machine replaced), then the file is renamed .imported.
function importOld() {
  const fs = require('fs'), f = path.join(DATA, 'old-cadence.db');
  if (!fs.existsSync(f)) return { done: true };
  const d = hist(); d.exec(`ATTACH DATABASE '${f.replace(/'/g, "''")}' AS old`);
  try {
    const has = t => !!d.prepare("SELECT 1 FROM old.sqlite_master WHERE type = 'table' AND name = ?").get(t);
    let follows = 0, playsN = 0;
    d.exec('BEGIN');
    try {
      if (has('radio_follow')) follows = d.prepare(`INSERT INTO radio_follow (station, name, url, since) SELECT station, name, url, since FROM old.radio_follow WHERE true
        ON CONFLICT(station) DO UPDATE SET since = MIN(COALESCE(since, excluded.since), COALESCE(excluded.since, since)), url = COALESCE(url, excluded.url)`).run().changes;
      if (has('radio_plays')) playsN = d.prepare(`INSERT INTO radio_plays (station, at, artist, song, raw) SELECT o.station, o.at, o.artist, o.song, o.raw FROM old.radio_plays o
        WHERE NOT EXISTS (SELECT 1 FROM radio_plays p WHERE p.station = o.station AND p.at = o.at AND p.raw IS o.raw) ORDER BY o.at`).run().changes;
      d.exec('COMMIT');
    } catch (e) { d.exec('ROLLBACK'); throw e; }
    d.exec('DETACH DATABASE old');
    for (const x of ['', '-wal', '-shm']) try { if (fs.existsSync(f + x)) fs.renameSync(f + x, f + '.imported' + x); } catch {}
    return { done: true, note: `brought over ${follows} kept stations and ${playsN.toLocaleString('en-CA')} of their plays from old-cadence.db` };
  } catch (e) { try { d.exec('DETACH DATABASE old'); } catch {} throw e; }
}
// checks every minute until the file shows up (then it's done for good)
require('../lib/scheduler').add('radio-import', () => (require('fs').existsSync(path.join(DATA, 'old-cadence.db')) ? importOld() : { again: 60e3 }), { label: 'Radio: bringing kept-station history over from old-cadence.db', every: 60e3, first: 20e3, retry: 600e3 });
const liveStatus = () => Object.entries(LIVE_PUB).map(([id, s]) => ({ id, now: s.v, show: s.show, at: s.at ? new Date(s.at).toISOString() : null, connected: !!s.connected }));
const FOLLOW_EVERY = +process.env.RADIO_FOLLOW_EVERY || 120e3;
if (process.env.RADIO_HISTORY === '1' || (!process.env.CI && process.env.RADIO_HISTORY !== '0')) {
  const tick = async () => { try { for (const f of hist().prepare('SELECT station, url FROM radio_follow').all()) await stationNow(f.station, f.url).catch(() => {}); } catch (e) { console.warn('radio follow', e.message); } };
  if (require('../lib/scheduler').mine({})) startLive();   // one listener, in the background work process
  require('../lib/scheduler').add('radio-follow', tick, { label: "Radio: what your kept stations are playing", every: FOLLOW_EVERY, first: +process.env.RADIO_FOLLOW_DELAY || 30000 });
}

// ---- relay an http:// stream (only public addresses; follows a few redirects; .pls/.m3u resolved to their first entry) ----
const PLAYLIST = /(audio\/x-scpls|audio\/x-mpegurl|audio\/mpegurl|application\/pls)/i;
function open(url, hops = 0, extra = {}) {
  return new Promise((resolveP, reject) => {
    const u = new URL(url), mod = u.protocol === 'https:' ? https : http;
    const req = mod.request(u, { method: 'GET', lookup: guardedLookup, agent: false, headers: { 'User-Agent': 'CrateDigger/1', Accept: '*/*', ...extra }, timeout: 10000 }, res => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && hops < 4) { res.resume(); return open(new URL(res.headers.location, url).href, hops + 1, extra).then(resolveP, reject); }
      resolveP({ res, req });
    });
    req.on('timeout', () => req.destroy(new Error('timeout'))); req.on('error', reject); req.end();
  });
}
// open a stream address (public addresses only); a playlist file (.pls/.m3u) opens its first stream instead
async function openStream(url, extra = {}) {
  if (!/^https?:\/\//i.test(url)) throw Object.assign(new Error('not a stream address'), { code: 400 });
  await assertPublic(url);
  let { res, req } = await open(url, 0, extra);
  if (PLAYLIST.test(res.headers['content-type'] || '') || /\.(pls|m3u8?)$/i.test(new URL(url).pathname)) {
    let text = ''; for await (const c of res) { text += c; if (text.length > 64 * 1024) break; } req.destroy();
    const first = (text.match(/(?:^|\n)\s*(?:File\d+=)?(https?:\/\/[^\s]+)/i) || [])[1];
    if (!first) throw Object.assign(new Error('empty playlist'), { code: 502 });
    await assertPublic(first); ({ res, req } = await open(first, 0, extra));
  }
  return { res, req };
}
// Also the player's relay for anything it plays while a visualizer is on (2026-11-16): a browser can only analyse sound
// from its own server. Seeking passes through (Range → 206), so podcasts can still jump around.
async function relay(url, clientReq, clientRes) {
  const range = clientReq.headers.range && /^bytes=\d*-\d*$/.test(clientReq.headers.range) ? { Range: clientReq.headers.range } : {};
  let { res, req } = await openStream(url, range);
  const type = String(res.headers['content-type'] || '');
  if ((res.statusCode !== 200 && res.statusCode !== 206) || !/^(audio\/|application\/ogg|application\/octet-stream|binary\/octet-stream|video\/mp2t|video\/mp4)/i.test(type)) { req.destroy(); throw Object.assign(new Error('not an audio stream (' + (res.statusCode || '?') + ' ' + type + ')'), { code: 502 }); }
  const h = { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
  for (const k of ['content-length', 'content-range', 'accept-ranges']) if (res.headers[k]) h[k.replace(/(^|-)\w/g, m => m.toUpperCase())] = res.headers[k];
  clientRes.writeHead(res.statusCode, h);
  res.pipe(clientRes);
  const stop = () => { try { req.destroy(); } catch {} };
  clientReq.on('close', stop); clientRes.on('close', stop); res.on('error', stop);
}

// look the presets up shortly after the NAS starts, so the first visit to Radio doesn't wait
if (!process.env.CI && process.env.RADIO_WARM !== '0' && process.env.CADENCE_PROC !== 'jobs') setTimeout(() => { stations().catch(() => {}); }, 20000).unref();

module.exports = { keptForArtist, keptForSong, notMusic, names, undoName, fixName, askAgain, namesStep, doubtful, kept, keptPlays, keptTop, importOld, archiveId, somaCached: () => somaCache.v, liveStatus, liveTitle, parseSse, startLive, parseWxyc, parseSpinitron, parseWfuv, nyTime, soma, artistCounts, PRESETS, stations, search, nowPlaying, history, follow, playsFor, relay, resolve, shape, best, parseIcy, splitTitle, readIcy };
