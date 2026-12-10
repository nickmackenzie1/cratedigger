'use strict';
/* Heard it first and Early ears (user, 2026-12-09).
   Heard it first: for a song or an artist, the day KEXP first played it (and the DJ), next to the first day each other
   station we keep played it and the first week it was on each chart. A station or chart is only compared when its
   history here starts before KEXP's first play, so a lead is never just a gap in our own records; the rest are counted.
   Early ears: songs KEXP played in the last week that none of the other stations has played and no chart has had.
   Everything comes from the saved plays and charts; nothing is estimated. */
const fs = require('fs');
const path = require('path');
const SK = require('../lib/songkey');
const K = require('./kexp-log');
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', '..', 'data');
const DAY = 86400;
const TALK = /^(kexp|various artists?|various|\(various artists\))$/i;

function ro(name) {
  const file = path.join(DATA_DIR, name); if (!fs.existsSync(file)) return null;
  const { DatabaseSync } = require('node:sqlite');
  try { const d = new DatabaseSync(file, { readOnly: true }); d.exec('PRAGMA busy_timeout = 5000'); return d; } catch { return null; }
}
const withDb = (name, fn, none) => { const d = ro(name); if (!d) return none; try { return fn(d); } catch { return none; } finally { d.close(); } };
const iso = s => new Date(s * 1000).toISOString();
const weekSec = w => Math.floor(Date.parse(w + 'T00:00:00Z') / 1000);
const stationNames = () => { try { return new Map(require('./stations').stations().list.map(s => [s.id, s.name])); } catch { return new Map(); } };
const chartNames = () => { try { return require('./charts').CHARTS; } catch { return {}; } };

// KEXP's first play of a song (by song key) or an artist (by artist key), with the show and DJ
function kexpFirst({ ak, k }) {
  const d = K.open();
  const oldest = (d.prepare('SELECT MIN(airdate) AS t FROM kexp_plays').get() || {}).t;
  if (!oldest) return null;
  // the summaries give the first time; the plays at that second give the spelling, show and DJ
  let at = k ? (d.prepare('SELECT first_at FROM kexp_songs WHERE k = ?').get(k) || {}).first_at
    : (d.prepare('SELECT first_at FROM kexp_artists WHERE key = ?').get(ak.name.toLowerCase()) || {}).first_at;
  if (at == null) {
    // no summary row (still building): the artist's plays, matched by key
    for (const r of d.prepare('SELECT airdate, artist, song FROM kexp_plays WHERE artist = ? COLLATE NOCASE ORDER BY airdate').iterate(ak.name))
      if (k ? r.song && SK.songKey(r.artist, r.song) === k : true) { at = r.airdate; break; }
  }
  if (at == null) return null;
  const rows = d.prepare('SELECT p.artist, p.song, s.program, s.hosts FROM kexp_plays p LEFT JOIN kexp_shows s ON s.id = p.show_id WHERE p.airdate = ?').all(at);
  const r = rows.find(x => k ? x.song && SK.songKey(x.artist, x.song) === k : SK.artistKey(x.artist) === ak.key) || rows[0] || {};
  return { at, first: iso(at), artist: r.artist || null, song: r.song || null, program: r.program || null, dj: r.hosts ? String(r.hosts).split(', ')[0] : null,
    // already in the playlist when our KEXP history starts: we can't say this was KEXP's first play
    fromStart: at - oldest < 30 * DAY, historyFrom: iso(oldest) };
}

// each other station's first play, and where its history here starts
function stationFirsts({ ak, k }) {
  return withDb('stations.db', d => {
    const span = new Map(d.prepare('SELECT station, first FROM st_counts').all().map(r => [r.station, r.first]));
    // the song summary once it's built; until then the plays themselves, by the name as written (2026-12-09)
    const ready = (() => { try { const m = q => (d.prepare('SELECT v FROM st_meta WHERE k = ?').get(q) || {}).v; return m('songs_keyv') === SK.V && m('songs_done') === '1'; } catch { return false; } })();
    const rows = ready ? (k ? d.prepare('SELECT station, month, artist, song FROM st_songs WHERE k = ?').all(k)
      : d.prepare('SELECT station, month, artist, song, k FROM st_songs WHERE k >= ? AND k < ?').all(ak.key + '|', ak.key + '}'))
      : d.prepare("SELECT station, strftime('%Y-%m', at, 'unixepoch') AS month, artist, song FROM st_plays WHERE artist = ? COLLATE NOCASE AND song IS NOT NULL GROUP BY station, month, song COLLATE NOCASE").all(ak.name)
        .filter(r => !k || SK.songKey(r.artist, r.song) === k);
    const best = new Map();
    for (const r of rows) { const b = best.get(r.station); if (!b || r.month < b.month) best.set(r.station, { month: r.month, names: new Set([r.artist]) }); else if (r.month === b.month) b.names.add(r.artist); }
    const out = [];
    for (const [station, b] of best) {
      // the exact first play, inside that month, by the spellings seen that month
      const from = Math.floor(Date.parse(b.month + '-01T00:00:00Z') / 1000), to = from + 32 * DAY;
      let first = null, song = null;
      for (const nm of b.names)
        for (const p of d.prepare('SELECT at, artist, song FROM st_plays WHERE artist = ? COLLATE NOCASE AND station = ? AND at >= ? AND at < ? ORDER BY at').iterate(nm, station, from, to)) {
          if (!p.song || (k ? SK.songKey(p.artist, p.song) !== k : SK.artistKey(p.artist) !== ak.key)) continue;
          if (first == null || p.at < first) { first = p.at; song = p.song; } break;
        }
      if (first == null) first = from;   // only the month is known
      out.push({ station, first, song, since: span.get(station) || null });
    }
    return { list: out, kept: span.size };
  }, { list: [], kept: 0 });
}

// each chart's first week (songs; an artist's songs and albums), and where its history here starts
function chartFirsts({ ak, k }) {
  return withDb('charts.db', d => {
    const rows = k ? d.prepare('SELECT chart, title, first_week, peak FROM ch_songs WHERE k = ?').all(k)
      : d.prepare('SELECT chart, title, first_week, peak FROM ch_songs WHERE ak = ?').all(ak.key);
    const best = new Map();
    for (const r of rows) if (r.first_week) { const b = best.get(r.chart); if (!b || r.first_week < b.first_week) best.set(r.chart, r); }
    return [...best.values()].map(r => ({ chart: r.chart, first: weekSec(r.first_week), title: r.title, peak: r.peak,
      since: weekSec((d.prepare('SELECT MIN(week) AS w FROM ch_entries WHERE chart = ?').get(r.chart) || {}).w || r.first_week) }));
  }, []);
}

function heardFirst({ artist, song } = {}) {
  const name = String(artist || '').trim(); if (!name) return { error: 'Which artist?' };
  const ak = { name, key: SK.artistKey(name) }, k = song ? SK.songKey(name, song) : null;
  if (!ak.key) return { error: 'Which artist?' };
  const kexp = kexpFirst({ ak, k }); if (!kexp) return { kexp: null, others: [], later: 0 };
  const sn = stationNames(), cn = chartNames(), st = stationFirsts({ ak, k }), ch = chartFirsts({ ak, k });
  const all = [
    ...st.list.map(s => ({ kind: 'station', id: s.station, name: sn.get(s.station) || s.station, first: s.first, song: s.song, since: s.since })),
    ...ch.map(c => ({ kind: 'chart', id: c.chart, name: (cn[c.chart] || {}).name || c.chart, first: c.first, song: c.title, peak: c.peak, since: c.since }))];
  // compared only where that history here starts before KEXP's first play
  const fair = all.filter(x => x.since != null && x.since <= kexp.at);
  const others = fair.map(x => ({ kind: x.kind, id: x.id, name: x.name, first: iso(x.first), song: x.song || null, peak: x.peak || null, days: Math.round((x.first - kexp.at) / DAY) }))
    .sort((a, b) => a.days - b.days);
  return { kexp, others, later: all.length - fair.length };
}

// Early ears: KEXP's songs of the last `days` (2 plays or more) that no other station has played and no chart has had
function earlyEars({ days = 7, limit = 30 } = {}) {
  const d = K.open(), since = Math.floor(Date.now() / 1000) - Math.max(1, Math.min(30, +days || 7)) * DAY;
  const m = new Map();
  for (const r of d.prepare('SELECT artist, song, airdate FROM kexp_plays WHERE airdate >= ? AND song IS NOT NULL AND artist IS NOT NULL').iterate(since)) {
    if (TALK.test(r.artist.trim())) continue;
    const k = SK.songKey(r.artist, r.song); if (!k || k.startsWith('|') || k.endsWith('|')) continue;
    const x = m.get(k) || { k, artist: r.artist, song: r.song, plays: 0, last: 0 }; m.set(k, x); x.plays++; if (r.airdate > x.last) x.last = r.airdate;
  }
  const cand = [...m.values()].filter(x => x.plays >= 2).sort((a, b) => b.plays - a.plays || b.last - a.last);
  const st = ro('stations.db'), ch = ro('charts.db');
  try {
    const inSt = st ? st.prepare('SELECT 1 FROM st_songs WHERE k = ? LIMIT 1') : null, inCh = ch ? ch.prepare('SELECT 1 FROM ch_songs WHERE k = ? LIMIT 1') : null;
    const stations = st ? (st.prepare('SELECT COUNT(*) AS n FROM st_counts').get() || {}).n || 0 : 0;
    const firstOf = d.prepare('SELECT first_at FROM kexp_songs WHERE k = ?');
    const list = [];
    for (const x of cand) {
      if (inSt && inSt.get(x.k)) continue; if (inCh && inCh.get(x.k)) continue;
      const f = (firstOf.get(x.k) || {}).first_at;
      list.push({ artist: x.artist, song: x.song, plays: x.plays, last: iso(x.last), first: f ? iso(f) : null });
      if (list.length >= Math.max(1, Math.min(100, +limit || 30))) break;
    }
    return { list, stations, days: Math.max(1, Math.min(30, +days || 7)) };
  } finally { if (st) st.close(); if (ch) ch.close(); }
}

// An artist's journey (user, 2026-12-09, "all of them"): every first Stereo knows about, in date order: formed or born
// (MusicBrainz), Radar first spotted them, the first blog post on Writers, KEXP's first play (and DJ), each station's
// first play, each chart they entered and how high, and the year-end lists they made. A station or chart whose history
// here starts after KEXP's first play is marked, so a later date there isn't read as "later".
async function journey(name) {
  const nm = String(name || '').trim(), ak = { name: nm, key: SK.artistKey(nm) }; if (!ak.key) return { error: 'Which artist?' };
  // date: the day, for sorting; at: the exact moment when there is one (a play, a post), shown in your own time zone
  const ev = [], add = (date, kind, text, more = {}) => { if (date) ev.push({ date: String(date).slice(0, 10), at: String(date).length > 10 ? String(date) : undefined, kind, text, ...more }); };
  try { const mb = require('./kexp-mb').forName(nm)[0], a = mb && mb.artist;
    if (a && a.born) add(a.born.length === 4 ? a.born + '-01-01' : a.born, 'begin', `${a.type === 'Person' ? 'Born' : 'Formed'}${a.begin_area ? ' in ' + a.begin_area : a.area ? ' in ' + a.area : ''}`, { exact: a.born.length >= 10 }); } catch {}
  try { const r = require('./yearlists').radarFirst(ak.key); if (r) add(r, 'radar', 'Music Radar first spotted them'); } catch {}
  try { const w = await require('./radar').writersFor(nm); const f = w.slice().sort((a, b) => a.at - b.at)[0]; if (f) add(new Date(f.at * 1000).toISOString(), 'writers', `First written about on ${f.feed}`, { url: f.url, detail: f.title }); } catch {}
  const kexp = kexpFirst({ ak, k: null });
  if (kexp) add(kexp.first, 'kexp', kexp.fromStart ? 'Already in KEXP\'s playlist when the saved history starts' : 'KEXP played them for the first time', { detail: [kexp.song, kexp.program, kexp.dj && 'with ' + kexp.dj].filter(Boolean).join(' · '), dj: kexp.dj });
  const sn = stationNames(), cn = chartNames();
  for (const s2 of stationFirsts({ ak, k: null }).list) add(iso(s2.first), 'station', `First played on ${sn.get(s2.station) || s2.station}`, { detail: s2.song, late: kexp && s2.since && s2.since > kexp.at ? true : undefined });
  for (const c of chartFirsts({ ak, k: null })) add(iso(c.first).slice(0, 10), 'chart', `Entered the ${(cn[c.chart] || {}).name || c.chart}`, { detail: `${c.title} · peaked at #${c.peak}`, late: kexp && c.since > kexp.at ? true : undefined });
  try { const L = require('./facts').listsFor('e.ak = ?', [ak.key]), by = new Map(); for (const l of L) { const x = by.get(l.year) || { n: 0, best: null, title: l.title }; x.n++; if (l.pos && (!x.best || l.pos < x.best.pos)) x.best = l; by.set(l.year, x); }
    for (const [y, x] of by) add(`${y}-12-31`, 'lists', `On ${x.n} year-end list${x.n === 1 ? '' : 's'} for ${y}`, { detail: x.best ? `best: #${x.best.pos} on ${x.best.list || x.best.site} (${x.best.title})` : x.title, exact: false }); } catch {}
  ev.sort((a, b) => (a.at || a.date).localeCompare(b.at || b.date));
  return { artist: nm, events: ev };
}
module.exports = { heardFirst, earlyEars, journey };
