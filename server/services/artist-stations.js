'use strict';
/* An artist on the other stations (user, 2026-12-09: "on the artist page its only showing kexp plays and not other
   stations"): for the artist page, every station history (stations.db's song summary, matched by the shared artist key
   so "The National" and "National, The" count together) and the stations you keep from Radio (cadence.db), each with
   its plays, first and last time, and the artist's songs those stations played most. */
const SK = require('../lib/songkey');
function forArtist(name) {
  const nm = String(name || '').trim(), ak = SK.artistKey(nm); if (!ak) return { stations: [], songs: [] };
  const ST = require('./stations'), d = ST.open(), names = new Map();
  try { for (const s of ST.stations().list) names.set(s.id, s.name); } catch {}
  const per = new Map(), songs = new Map();
  for (const r of d.prepare('SELECT k, station, month, song, plays FROM st_songs WHERE k >= ? AND k < ?').all(ak + '|', ak + '}')) {
    const s = per.get(r.station) || { id: r.station, name: names.get(r.station) || r.station, plays: 0, first: r.month, last: r.month }; per.set(r.station, s);
    s.plays += r.plays; if (r.month < s.first) s.first = r.month; if (r.month > s.last) s.last = r.month;
    const g = songs.get(r.k) || { song: r.song, plays: 0, stations: new Set() }; songs.set(r.k, g); g.plays += r.plays; g.stations.add(s.name);
  }
  const out = [...per.values()].map(s => ({ ...s, kind: 'history' }));
  // the stations you keep from Radio: exact name (any case), as each play was written down
  try {
    const R = require('./radio');
    for (const r of R.keptForArtist(nm)) out.push({ id: r.id, name: r.name, plays: r.plays, first: r.first, last: r.last, kind: 'kept' });
  } catch {}
  out.sort((a, b) => b.plays - a.plays);
  const byName = new Map(out.map(s => [s.name, s.plays]));   // a song's stations, the ones that play the artist most first
  return { stations: out, songs: [...songs.values()].sort((a, b) => b.plays - a.plays).slice(0, 6).map(g => ({ song: g.song, plays: g.plays, stations: [...g.stations].sort((a, b) => (byName.get(b) || 0) - (byName.get(a) || 0)).slice(0, 4) })) };
}
module.exports = { forArtist };
