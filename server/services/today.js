'use strict';
/* Today, the front door (user, 2026-12-10: "rock it", on "a home page that tells today's story from what's already
   collected"). One screen built only from saved data, each part with where it came from:
   - new on Radar: this week's strongest picks and the artists climbing fastest
   - your wantlist: records for sale under the top price you set
   - KEXP played yours: songs KEXP played in the last day that are in your music (Navidrome, Downloads) or your records
   - out this week: new releases from artists you follow or saved
   - this week in years past: the #1s on the Billboard charts, and KEXP's most played song that week
   A part with nothing to say is left out. Nothing is estimated or written by a model. */
const SK = require('../lib/songkey');

const DAY = 86400e3;
// the day at home, not in UTC (2026-12-10: after 7 p.m. in Ontario, UTC is already tomorrow); HOME_TZ to change it
const TZ = process.env.HOME_TZ || 'America/Toronto';
const iso = t => { try { return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t)); } catch { return new Date(t).toISOString().slice(0, 10); } };
const weekday = t => { try { return new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'short' }).format(new Date(t)); } catch { return ''; } };
const safe = async (f, none) => { try { return await f(); } catch (e) { return none; } };

async function radar() {
  const R = require('./radar'), d = await R.data();
  // records Radar heard about from more than one place first, then songs with two or more sources behind them
  const albums = (d.albums || []).filter(a => a.artist && a.album && (a.subs || []).length >= 2).sort((a, b) => (b.score || 0) - (a.score || 0)).slice(0, 4)
    .map(a => ({ artist: a.artist, title: a.album, type: 'album', subs: (a.subs || []).slice(0, 3), link: a.link || null }));
  const songs = (d.picks || []).filter(p => p.artist && p.song && (p.subs || []).length >= 2).sort((a, b) => (b.score || 0) - (a.score || 0)).slice(0, 6 - albums.length)
    .map(p => ({ artist: p.artist, title: p.song, type: 'song', subs: (p.subs || []).slice(0, 3), link: p.link || null }));
  const picks = [...albums, ...songs];
  const risers = ((d.rise && d.rise.risers) || []).filter(r => r.status === 'climbing' || r.delta > 0).slice(0, 4).map(r => ({ artist: r.artist, sources: (r.sources || []).slice(0, 3) }));
  return { picks, risers };
}
async function wantlist() {
  const W = await require('./records').wants(); if (!W || !W.list) return [];
  return W.list.filter(w => w.top != null && w.lowest != null && w.lowest <= w.top)
    .sort((a, b) => (a.lowest / a.top) - (b.lowest / b.top)).slice(0, 6)
    .map(w => ({ artist: w.artist, title: w.title, rid: w.rid, lowest: w.lowest, top: w.top, curr: w.curr || W.curr, forSale: w.forSale, year: w.year || null }));
}
// KEXP in the last day, against what you have: your Navidrome library, what Downloads fetched, your Discogs shelf
async function kexpYours(now) {
  const K = require('./kexp-log'); if (!K.isOn || !K.isOn()) return [];
  const rows = K.open().prepare("SELECT airdate, artist, song, album FROM kexp_plays WHERE airdate > ? AND artist IS NOT NULL AND artist != '' AND song IS NOT NULL ORDER BY airdate DESC LIMIT 600").all(Math.floor((now - DAY) / 1000));
  if (!rows.length) return [];
  const ND = require('./navidrome'), nd = ND.on() && await safe(() => ND.ready(), false);
  const got = await safe(() => require('./getmusic').owned(rows.map(r => ({ artist: r.artist, title: r.song }))), {});
  const own = await safe(async () => new Set((await require('./radar').discogsIndex()).own), new Set());
  const norm = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
  const out = [], seen = new Set();
  for (const r of rows) {
    const k = SK.songKey(r.artist, r.song); if (seen.has(k)) continue;
    const where = nd && ND.find(r.artist, r.song) ? 'in your library' : got[norm(r.artist) + '|' + norm(r.song)] ? 'in your music (Downloads)' : r.album && own.has(SK.songKey(r.artist, r.album)) ? `you have ${r.album} on your shelf` : null;
    if (!where) continue;
    seen.add(k); out.push({ at: new Date(r.airdate * 1000).toISOString(), artist: r.artist, title: r.song, album: r.album || null, where });
    if (out.length >= 8) break;
  }
  return out;
}
async function released(now) {
  const R = await require('./radar').releases(); const today = iso(now);
  return ((R && R.thisWeek) || []).filter(x => x.artist && x.title && x.date && x.date <= today).slice(0, 6).map(x => ({ artist: x.artist, title: x.title, date: x.date, why: x.why || null, type: x.type || 'album' }));
}
// the same week, 5, 10, 15… years ago: the charts' #1s (when Stereo has that week) and KEXP's most played song then
function pastWeeks(now) {
  const C = require('./charts'), out = [], y0 = new Date(now).getUTCFullYear();
  let kx = null; try { const K = require('./kexp-log'); if (K.isOn()) kx = K.open(); } catch {}
  for (const back of [5, 10, 15, 20, 25, 30, 40, 50, 60]) {
    const d = new Date(now); d.setUTCFullYear(y0 - back); const day = iso(d), item = { year: y0 - back, back, charts: [], kexp: null };
    for (const c of ['bb200', 'hot100', 'uk_albums']) {
      let v = null; try { v = C.week(c, day); } catch {}
      if (v && v.week && Math.abs(Date.parse(v.week) - Date.parse(day)) <= 7 * DAY && v.list[0]) item.charts.push({ chart: v.name, kind: v.kind, week: v.week, artist: v.list[0].artist, title: v.list[0].title, weeks: v.list[0].weeks || null });
    }
    if (kx) {
      const from = Math.floor((Date.parse(day) - 3.5 * DAY) / 1000), to = Math.floor((Date.parse(day) + 3.5 * DAY) / 1000);
      const r = kx.prepare("SELECT artist, song, COUNT(*) AS n FROM kexp_plays WHERE airdate BETWEEN ? AND ? AND artist IS NOT NULL AND artist != '' AND song IS NOT NULL GROUP BY artist COLLATE NOCASE, song COLLATE NOCASE ORDER BY n DESC LIMIT 1").get(from, to);
      if (r && r.n >= 3) item.kexp = { artist: r.artist, title: r.song, plays: r.n };
    }
    if (item.charts.length || item.kexp) out.push(item);
    if (out.length >= 4) break;
  }
  return out;
}
async function today({ now = Date.now() } = {}) {
  const [rd, wl, ky, rel] = await Promise.all([safe(radar, null), safe(wantlist, []), safe(() => kexpYours(now), []), safe(() => released(now), [])]);
  const past = (() => { try { return pastWeeks(now); } catch { return []; } })();
  return { day: iso(now), friday: weekday(now) === 'Fri', radar: rd, wantlist: wl, kexp: ky, released: rel, past };
}
module.exports = { today, _test: { pastWeeks, kexpYours } };
