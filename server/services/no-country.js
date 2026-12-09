'use strict';
/* The 'no-country' job (user, 2026-12-08: "absolutely no country music"; the filter itself is lib/no-country.js).
   Works out the country artists from what's here: the ones ABC Country played at least 3 times, when most of their
   plays (here, on the other stations and on KEXP) were on ABC Country; and the ones whose main genre in Radar is a
   country one. Kept in data/no-country.json. Then (user, 2026-12-08: "remove those country plays and remove all
   together") ABC Country's history is deleted from stations.db, 20,000 plays at a time, with its song summary and
   counts. The weekly stations backup (backups/stations-*.db) still has it for a couple of weeks. */
const sched = require('../lib/scheduler');
const NC = require('../lib/no-country');
const ST = () => require('./stations');
const tick = () => new Promise(r => setImmediate(r));
const ID = 'abc:country';

async function step() {
  const d = ST().open();
  const meta = (k, v) => v === undefined ? (d.prepare('SELECT v FROM st_meta WHERE k = ?').get(k) || {}).v : d.prepare('INSERT OR REPLACE INTO st_meta (k, v) VALUES (?, ?)').run(k, String(v));
  // the artists first (they're worked out from these plays), then the plays go
  if (meta('nocountry:found') && d.prepare('SELECT 1 FROM st_plays WHERE station = ? LIMIT 1').get(ID)) {
    const n = d.prepare('DELETE FROM st_plays WHERE id IN (SELECT id FROM st_plays WHERE station = ? LIMIT 20000)').run(ID).changes;
    sched.progress('no-country', { what: 'deleting ABC Country plays' });
    return { again: 2000, note: `No country: ${n.toLocaleString('en-CA')} ABC Country plays deleted` };
  }
  if (meta('nocountry:found')) {
    d.prepare('DELETE FROM st_songs WHERE station = ?').run(ID); d.prepare('DELETE FROM st_counts WHERE station = ?').run(ID);
    d.prepare("DELETE FROM st_meta WHERE k LIKE 'abc:country%'").run();
  }
  const found = [];
  const abc = d.prepare('SELECT MIN(artist) AS artist, COUNT(*) AS n FROM st_plays WHERE station = ? AND artist IS NOT NULL GROUP BY artist COLLATE NOCASE HAVING n >= 3').all(ID);
  if (abc.length) {
    const other = d.prepare('SELECT COUNT(*) AS n FROM st_plays WHERE artist = ? COLLATE NOCASE AND station != ?');
    let kx = null; try { kx = require('./kexp-log').open().prepare('SELECT plays FROM kexp_artists WHERE key = ?'); } catch {}
    for (const [i, a] of abc.entries()) {
      const o = other.get(a.artist, ID).n, k = kx ? ((kx.get(String(a.artist).trim().toLowerCase()) || {}).plays || 0) : 0;
      if (a.n >= 0.6 * (a.n + o + k)) found.push(a.artist);
      if (i % 100 === 99) { sched.progress('no-country', { done: i, total: abc.length, unit: 'artists', what: 'ABC Country' }); await tick(); }
    }
  }
  // Radar's genres, where the artist's main genre is a country one
  try {
    const path = require('path'), fs = require('fs'), f = process.env.RADAR_DB || path.join(process.env.DATA_DIR || path.join(__dirname, '..', '..', 'data'), 'cadence.db');
    if (fs.existsSync(f)) {
      const { DatabaseSync } = require('node:sqlite'), rd = new DatabaseSync(f, { readOnly: true });
      try { for (const r of rd.prepare("SELECT name, genres FROM radar_artists WHERE genres IS NOT NULL AND genres != ''").iterate()) if (NC.isCountryItem({ genres: String(r.genres).split(/\s*,\s*/) })) found.push(r.name); } finally { rd.close(); }
    }
  } catch {}
  const n = NC.saveArtists(found, 'ABC Country plays and Radar genres');
  const first = !meta('nocountry:found'); meta('nocountry:found', Date.now());
  if (first && abc.length) return { again: 2000, note: `No country: ${n} country artists found; now deleting ABC Country's history` };
  return { done: true, note: `No country: ${n} country artists left out of the pages` };
}
if (process.env.NO_COUNTRY === '1' || (process.env.NO_COUNTRY !== '0' && process.env.STATIONS !== '0')) {
  sched.add('no-country', step, { label: 'No country: finding the country artists to leave out', heavy: true, quiet: true, every: 7 * 864e5, first: +process.env.NO_COUNTRY_DELAY || 3 * 60e3, retry: 3600e3 });
}
module.exports = { step };
