'use strict';
/* The 'no-country' job (user, 2026-12-08: "absolutely no country music"; the filter itself is lib/no-country.js).
   Works out the country artists from what's here: the ones ABC Country played at least 3 times, when most of their
   plays (here, on the other stations and on KEXP) were on ABC Country; and the ones whose main genre in Radar is a
   country one. Kept in data/no-country.json. Then (user, 2026-12-08: "remove those country plays and remove all
   together") ABC Country's history is deleted from stations.db, 20,000 plays at a time, with its song summary and
   counts. The weekly stations backup (backups/stations-*.db) still has it for a couple of weeks. */
const fs = require('fs');
const path = require('path');
const sched = require('../lib/scheduler');
const NC = require('../lib/no-country');
const SK = require('../lib/songkey');
const ST = () => require('./stations');
const tick = () => new Promise(r => setImmediate(r));
const ID = 'abc:country';
const V = 2;   // how the list was worked out: 2 = every spelling of a name counted together (2026-12-09)

/* The rule, version 2 (2026-12-09). Version 1 counted each exact spelling on its own, so a rare spelling or a guest
   spot looked like a country act: "Mercury Rev feat. Margo Price" (3 ABC Country plays) left out Mercury Rev, and
   Whitney and Mark Ronson went the same way. Now every spelling of a name (SK.artistKey: case, accents, "&"/"and",
   "feat." dropped) is added up before the 60% test: ABC Country plays >= 3 and >= 60% of the name's plays on ABC
   Country, the other stations and KEXP together. */
function countryFrom(d) {
  const abc = new Map();
  for (const r of d.prepare('SELECT artist, COUNT(*) AS n FROM st_plays WHERE station = ? AND artist IS NOT NULL GROUP BY artist').iterate(ID)) {
    const k = SK.artistKey(r.artist); if (!k) continue;
    const c = abc.get(k) || { n: 0, name: r.artist, top: 0 }; c.n += r.n; if (r.n > c.top) { c.top = r.n; c.name = r.artist; } abc.set(k, c);
  }
  const want = new Map([...abc].filter(([, c]) => c.n >= 3));
  if (!want.size) return [];
  const elsewhere = new Map();
  for (const r of d.prepare('SELECT artist, COUNT(*) AS n FROM st_plays WHERE station != ? AND artist IS NOT NULL GROUP BY artist').iterate(ID)) {
    const k = SK.artistKey(r.artist); if (want.has(k)) elsewhere.set(k, (elsewhere.get(k) || 0) + r.n);
  }
  try {
    for (const r of require('./kexp-log').open().prepare('SELECT artist, plays FROM kexp_artists').iterate()) {
      const k = SK.artistKey(r.artist); if (want.has(k)) elsewhere.set(k, (elsewhere.get(k) || 0) + r.plays);
    }
  } catch {}
  return [...want].filter(([k, c]) => c.n >= 0.6 * (c.n + (elsewhere.get(k) || 0))).map(([, c]) => c.name);
}
// where ABC Country's plays still are: stations.db itself, or (once deleted) the newest weekly backup that has them
function abcSource(d) {
  if (d.prepare('SELECT 1 FROM st_plays WHERE station = ? LIMIT 1').get(ID)) return { db: d, close() {} };
  const dir = path.join(path.dirname(ST().FILE), 'backups');
  let files = []; try { files = fs.readdirSync(dir).filter(f => /^stations-.*\.db$/.test(f)).sort().reverse(); } catch {}
  const { DatabaseSync } = require('node:sqlite');
  for (const f of files) {
    let b; try { b = new DatabaseSync(path.join(dir, f), { readOnly: true }); if (b.prepare('SELECT 1 FROM st_plays WHERE station = ? LIMIT 1').get(ID)) return { db: b, close: () => b.close(), from: f }; b.close(); } catch { try { b && b.close(); } catch {} }
  }
  return null;
}
// Radar's genres, where the artist's main genre is a country one
// KEXP artists whose main genre on MusicBrainz is a country one (services/kexp-mb.js, 2026-12-09)
function mbCountry() { try { return require('./kexp-mb').countryArtists(); } catch { return []; } }
function radarCountry() {
  const found = [];
  try {
    const f = process.env.RADAR_DB || path.join(process.env.DATA_DIR || path.join(__dirname, '..', '..', 'data'), 'cadence.db');
    if (fs.existsSync(f)) {
      const { DatabaseSync } = require('node:sqlite'), rd = new DatabaseSync(f, { readOnly: true });
      try { for (const r of rd.prepare("SELECT name, genres FROM radar_artists WHERE genres IS NOT NULL AND genres != ''").iterate()) if (NC.isCountryItem({ genres: String(r.genres).split(/\s*,\s*/) })) found.push(r.name); } finally { rd.close(); }
    }
  } catch {}
  return found;
}

async function step() {
  const d = ST().open();
  const live = () => !!d.prepare('SELECT 1 FROM st_plays WHERE station = ? LIMIT 1').get(ID);
  // 1. the list, worked out with this version of the rule (replacing what an older version found; what you added or
  //    took back on the Left out page is kept as it is)
  if (NC.listVersion() !== V) {
    const src = abcSource(d);
    let found = [];
    if (src) { try { found = countryFrom(src.db); } finally { src.close(); } }
    await tick();
    const n = NC.saveArtists([...found, ...radarCountry(), ...mbCountry()], src && src.from ? `ABC Country plays (from ${src.from}) and Radar genres` : 'ABC Country plays and Radar genres', { replace: !!src, v: V });
    if (live()) return { again: 2000, note: `No country: ${n} country artists found; now deleting ABC Country's history` };
    return { done: true, note: `No country: ${n} country artists left out of the pages` };
  }
  // 2. ABC Country's plays go, 20,000 at a time
  if (live()) {
    const n = d.prepare('DELETE FROM st_plays WHERE id IN (SELECT id FROM st_plays WHERE station = ? LIMIT 20000)').run(ID).changes;
    sched.progress('no-country', { what: 'deleting ABC Country plays' });
    return { again: 2000, note: `No country: ${n.toLocaleString('en-CA')} ABC Country plays deleted` };
  }
  // 3. then its song summary and counts; Radar's genres are looked at again every week
  d.prepare('DELETE FROM st_songs WHERE station = ?').run(ID); d.prepare('DELETE FROM st_counts WHERE station = ?').run(ID);
  d.prepare("DELETE FROM st_meta WHERE k LIKE 'abc:country%'").run();
  const rc = radarCountry(); await tick(); const mc = mbCountry(); await tick();
  const n = NC.saveArtists([...rc, ...mc], null, { v: V });
  return { done: true, note: `No country: ${n} country artists left out of the pages` };
}
if (process.env.NO_COUNTRY === '1' || (process.env.NO_COUNTRY !== '0' && process.env.STATIONS !== '0')) {
  sched.add('no-country', step, { label: 'No country: finding the country artists to leave out', heavy: true, quiet: true, every: 7 * 864e5, first: +process.env.NO_COUNTRY_DELAY || 45 * 60e3, retry: 3600e3 });
}
module.exports = { step };
