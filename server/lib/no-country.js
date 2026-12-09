'use strict';
/* No country music (user, 2026-12-08: "absolutely no country music or references"). Country is kept out of every
   music page: no country station is collected, no country list is read, and anything a page is sent (charts, KEXP,
   the stations, Radar, year-end lists, trends) leaves out:
   - items tagged with a country genre (country, alt-country, bluegrass, honky tonk…);
   - stations and lists named for it ("ABC Country", "The Best Country Albums of 2026");
   - songs and records by country artists. Who counts is worked out by the 'no-country' job from what's here:
     the artists ABC Country played (most of whose plays elsewhere were there too), Pitchfork's genre for them,
     and the genres Radar has for them. Once found, an artist stays on the list (data/no-country.json), so the
     ABC Country history can be deleted afterwards.
   "Black Country, New Road" and the like are bands, not the genre, and stay. */
const fs = require('fs');
const path = require('path');
const SK = require('./songkey');
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', '..', 'data');
const FILE = () => path.join(process.env.DATA_DIR || DATA_DIR, 'no-country.json');

const GENRE = /\b(country|bluegrass|honky[\s-]?tonk|nashville sound|red dirt|western swing|countrypolitan|outlaw country|bro[\s-]country)\b/i;
const NOT_GENRE = /\bblack country\b|\bcountry of\b|\bcountry teasers\b|\bcountryside\b/i;
// words you added on the Left out page (e.g. "americana"), treated like the built-in ones
const extraWords = () => { const w = state().words || []; return w.length ? new RegExp('\\b(' + w.map(x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')\\b', 'i') : null; };
const isCountryGenre = g => { const s = String(g || ''); if (!s) return false; if (GENRE.test(s) && !NOT_GENRE.test(s)) return true; const x = extraWords(); return !!(x && x.test(s)); };
// a station's or a list's name
const isCountryName = s => isCountryGenre(s);
// KEXP's own country show (user, 2026-12-09: left out of the findings and the KEXP pages built from them)
const COUNTRY_SHOWS = new Set(["swingin' doors", 'swingin doors']);
const isCountryShow = p => !!p && (COUNTRY_SHOWS.has(String(p).trim().toLowerCase()) || isCountryName(p));

// data/no-country.json: found (by the job), added and removed (by you on the Left out page), words, names
let cache = { at: 0, mtime: 0, st: {}, set: new Set() };
function read() { try { return JSON.parse(fs.readFileSync(FILE(), 'utf8')); } catch { return {}; } }
function state() {
  if (Date.now() - cache.at < 30000) return cache.st;
  cache.at = Date.now();
  try {
    const m = fs.statSync(FILE()).mtimeMs;
    if (m !== cache.mtime) {
      const st = read(), off = new Set(st.removed || []);
      cache.st = st; cache.mtime = m;
      const fine = new Set(ALWAYS_FINE.map(n => SK.artistKey(n)).filter(k => !(st.added || []).some(a => a.k === k)));
      cache.set = new Set([...(st.artists || []).filter(k => !fine.has(k)), ...(st.added || []).map(a => a.k)].filter(k => !off.has(k)));
    }
  } catch { cache.st = {}; cache.set = new Set(); cache.mtime = 0; }
  return cache.st;
}
const artists = () => { state(); return cache.set; };
// fine whatever the data says (user, 2026-12-08: "DOLLY IS FINE"); the Left out page can still leave one out
const ALWAYS_FINE = ['Dolly Parton'];
// the whole credit only: a guest spot doesn't leave a band out (783afb0)
const isCountryArtist = name => { if (!name) return false; const s = artists(); if (!s.size) return false; const k = SK.artistKey(String(name)); return !!k && s.has(k); };
function write(st) { fs.mkdirSync(path.dirname(FILE()), { recursive: true }); fs.writeFileSync(FILE(), JSON.stringify(st)); cache.at = 0; cache.mtime = -1; }
// found by the 'no-country' job; replace: true starts the found list again (a new version of the rule), v = that version
function saveArtists(list, why, { replace = false, v } = {}) {
  const st = read(), set = new Set(replace ? [] : st.artists || []), names = st.names || {};
  for (const a of list) { const k = SK.artistKey(a); if (k) { set.add(k); if (!names[k]) names[k] = String(a).slice(0, 120); } }
  write({ ...st, at: Date.now(), why: why || st.why || null, artists: [...set].sort(), names, v: v ?? st.v ?? null });
  return set.size;
}
const listVersion = () => read().v ?? null;
// the Left out page
function leftOut() {
  const st = read(), off = new Set(st.removed || []), names = st.names || {};
  return {
    builtIn: 'country, alt-country, bluegrass, honky tonk, Nashville sound, red dirt, western swing, outlaw country',
    found: (st.artists || []).filter(k => !off.has(k) && !ALWAYS_FINE.some(n => SK.artistKey(n) === k)).map(k => ({ k, who: names[k] || k })).sort((a, b) => a.who.localeCompare(b.who)),
    fine: ALWAYS_FINE.filter(n => !(st.added || []).some(a => a.k === SK.artistKey(n))),
    added: (st.added || []).filter(a => !off.has(a.k)).map(a => ({ k: a.k, who: a.name })),
    removed: [...off].map(k => ({ k, who: names[k] || ((st.added || []).find(a => a.k === k) || {}).name || k })),
    words: st.words || [], notShows: st.notShows || [], notShowsBuiltIn: 'trivia, karaoke, bingo, pantomime, comedy, stand-up, improv, musical theatre, quizzes, workshops, markets, screenings, school programs', at: st.at || null,
  };
}
function change({ action, name, k, word } = {}) {
  const st = read(); st.added = st.added || []; st.removed = st.removed || []; st.words = st.words || []; st.names = st.names || {};
  const bad = m => { const e = new Error(m); e.code = 400; throw e; };
  if (action === 'add') { const n = String(name || '').trim().slice(0, 120), key = SK.artistKey(n); if (!key) bad('Type an artist'); st.removed = st.removed.filter(x => x !== key); if (!st.added.some(a => a.k === key) && !(st.artists || []).includes(key)) st.added.push({ k: key, name: n }); st.names[key] = st.names[key] || n; }
  else if (action === 'remove') { if (!k) bad('Which artist?'); if (st.added.some(a => a.k === k)) st.added = st.added.filter(a => a.k !== k); else if (!st.removed.includes(k)) st.removed.push(k); }
  else if (action === 'restore') st.removed = st.removed.filter(x => x !== k);
  else if (action === 'add-word') { const w = String(word || '').trim().toLowerCase().slice(0, 40); if (w.length < 3) bad('Type a word or genre (3 letters or more)'); if (!st.words.includes(w)) st.words.push(w); }
  else if (action === 'remove-word') st.words = st.words.filter(x => x !== String(word || '').toLowerCase());
  else if (action === 'add-show-word') { st.notShows = st.notShows || []; const w = String(word || '').trim().toLowerCase().slice(0, 40); if (w.length < 3) bad('Type a word (3 letters or more)'); if (!st.notShows.includes(w)) st.notShows.push(w); }
  else if (action === 'remove-show-word') st.notShows = (st.notShows || []).filter(x => x !== String(word || '').toLowerCase());
  else bad('unknown action');
  write(st);
  return leftOut();
}

// Shows that aren't music (user, 2026-12-09, Kingston Live's trivia nights, karaoke, pantomimes and school musicals):
// the built-in words, plus your own from the Left out page
const NOT_MUSIC = /\b(trivia|karaoke|bingo|pantomime|panto|comedy|comedian|stand[\s-]?up|improv|musical theatre|musical comedy|the musical|a musical|quiz|paint night|craft (fair|night|market)|workshop|market|story ?time|book launch|film screening|movie night|screening|yoga|dance class|wine tasting|auction|student[\s-]led|high school|arts program|play reading)\b/i;
const notMusic = (...texts) => { const s = texts.filter(Boolean).join(' '); if (!s) return false; if (NOT_MUSIC.test(s)) return true; const w = state().notShows || []; return w.some(x => new RegExp('\\b' + x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i').test(s)); };

// an item a page would show: a song, record, artist, station, list or genre
function isCountryItem(x) {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return false;
  for (const f of ['genre', 'genres', 'tags', 'style']) {
    const v = x[f]; if (v == null) continue;
    const vals = Array.isArray(v) ? v : typeof v === 'object' ? Object.keys(v) : String(v).split(/\s*[,;/]\s*/);
    // an artist mostly tagged otherwise keeps its place; one whose first or main tag is country doesn't
    if (vals.length && (isCountryGenre(vals[0]) || vals.filter(isCountryGenre).length * 2 > vals.length)) return true;
  }
  const a = x.artist ?? x.performer ?? (x.kind === 'artist' || x.type === 'artist' ? x.name : null);
  if (typeof a === 'string' && isCountryArtist(a)) return true;
  if (typeof x.station === 'string' && isCountryName(x.station)) return true;     // a play on a country station
  if (a == null) for (const f of ['name', 'title', 'id']) if (typeof x[f] === 'string' && isCountryName(x[f])) return true;
  return false;
}
// everything a music page is sent, with the country left out (lists shortened; nothing else changed)
function scrub(v, d = 0) {
  if (d > 12 || v == null || typeof v !== 'object') return v;
  if (Array.isArray(v)) {
    if (v.length && typeof v[0] === 'string' && v.every(s => typeof s === 'string') && v.some(isCountryGenre) && v.length < 200 && v.every(s => s.length < 60)) return v.filter(s => !isCountryGenre(s));   // a list of genres
    const out = []; for (const x of v) if (!isCountryItem(x)) out.push(scrub(x, d + 1)); return out;
  }
  if (Buffer.isBuffer(v)) return v;
  // a map of genre → weight or count (Radar's taste): the country ones go
  const o = {}; for (const [k, x] of Object.entries(v)) { if (typeof x === 'number' && k.length < 60 && isCountryGenre(k)) continue; o[k] = scrub(x, d + 1); } return o;
}
module.exports = { notMusic, isCountryShow, isCountryGenre, isCountryName, isCountryArtist, isCountryItem, scrub, artists, saveArtists, listVersion, leftOut, change, FILE };
