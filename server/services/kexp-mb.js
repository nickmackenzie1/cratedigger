'use strict';
/* MusicBrainz IDs for KEXP's plays and artists (user, 2026-12-09: "do it", after the KEXP findings showed that matching
   by name mixes up acts: two acts with one name (Leon Thomas the jazz singer and the R&B singer; David Holmes),
   one act under two spellings ("M.I.A." / "MIA"), and members already charting in a band (Jack White)).
   KEXP's own playlist API gives each play its MusicBrainz ids (artist_ids, recording_id, release_group_id): KEXP's
   record of exactly which artist was played, so it decides, not a name search.
   - kexp_play_ids: the ids for each play. New plays get them as they're saved (kexp-log save()); the 'kexp-ids' job
     pages back through the history (1,000 plays a request, newest first) for the plays saved before.
   - kexp_mb_artists: each artist from MusicBrainz, most-played first, one request every 1.1 s (MusicBrainz asks for no
     more than one a second): person or group, where they're from, life span (birth and death, used by On this day),
     genres (used by the no-country rule), the bands they're in and the members, and the Wikidata link.
   MusicBrainz's data is CC0; it's shown credited to MusicBrainz with a link. */
const sched = require('../lib/scheduler');
const K = () => require('./kexp-log');
const API = () => (process.env.KEXP_API || 'https://api.kexp.org').replace(/\/$/, '');
const MB = () => (process.env.MB_API || 'https://musicbrainz.org').replace(/\/$/, '');
const UA = 'Stereo/1 (self-hosted music app; https://github.com/nickmackenzie1/cratedigger)';
const IDS_PAGE = Math.max(50, Math.min(1000, +process.env.KEXP_IDS_PAGE || 1000));
const MB_GAP = process.env.MB_GAP != null ? +process.env.MB_GAP : 1100;

let made = false;
function db() {
  const d = K().open();
  if (!made) {
    d.exec(`CREATE TABLE IF NOT EXISTS kexp_play_ids (id INTEGER PRIMARY KEY, artist_mbid TEXT, artist_mbids TEXT, recording_mbid TEXT, rg_mbid TEXT);
      CREATE INDEX IF NOT EXISTS kexp_play_ids_artist ON kexp_play_ids(artist_mbid);
      CREATE TABLE IF NOT EXISTS kexp_mb_artists (mbid TEXT PRIMARY KEY, name TEXT, sort TEXT, type TEXT, disambiguation TEXT, country TEXT, area TEXT, begin_area TEXT,
        born TEXT, died TEXT, ended INTEGER, genres TEXT, member_of TEXT, members TEXT, wikidata TEXT, missing INTEGER, at INTEGER);
      CREATE TABLE IF NOT EXISTS kexp_lb (mbid TEXT PRIMARY KEY, listens INTEGER, listeners INTEGER, at INTEGER);`);
    made = true;
  }
  return d;
}
const mbid = s => (typeof s === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s) ? s.toLowerCase() : null);
const meta = (k, v) => { const d = K().open(); if (v === undefined) { const r = d.prepare('SELECT v FROM kexp_meta WHERE k = ?').get(k); return r ? r.v : null; } d.prepare('INSERT OR REPLACE INTO kexp_meta (k, v) VALUES (?, ?)').run(k, String(v)); };

// the ids of the plays in one answer from KEXP's API (new plays as they're saved, and the history job's pages)
function saveIds(plays) {
  const d = db(), ins = d.prepare('INSERT OR REPLACE INTO kexp_play_ids (id, artist_mbid, artist_mbids, recording_mbid, rg_mbid) VALUES (?, ?, ?, ?, ?)');
  let n = 0;
  for (const p of plays || []) {
    if (!p || !p.id || p.play_type !== 'trackplay') continue;
    const artists = (Array.isArray(p.artist_ids) ? p.artist_ids : []).map(mbid).filter(Boolean);
    const rec = mbid(p.recording_id), rg = mbid(p.release_group_id);
    if (!artists.length && !rec && !rg) continue;
    ins.run(p.id, artists[0] || null, artists.length > 1 ? artists.join(',') : null, rec, rg); n++;
  }
  return n;
}

async function json(url, headers) {
  const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json', ...headers }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}

// ---- the history: KEXP's plays again, 1,000 at a time, newest first, for their ids ----
async function idsStep() {
  const first = Date.parse(process.env.KEXP_IDS_FROM || '2001-01-01T00:00:00Z') / 1000;
  let before = +(meta('ids_before') || 0) || Math.floor(Date.now() / 1000);
  if (meta('ids_done') === '1') return { done: true, note: 'KEXP ids: every play has been asked about' };
  const url = `${API()}/v2/plays/?format=json&limit=${IDS_PAGE}&ordering=-airdate&airdate_before=${encodeURIComponent(new Date((before - 1) * 1000).toISOString())}`;
  const j = await json(url);
  const plays = (j.results || []).filter(p => p && p.airdate);
  if (!plays.length) { meta('ids_done', 1); return { done: true, note: 'KEXP ids: back to the start of the history' }; }
  const n = saveIds(plays);
  const oldest = Math.min(...plays.map(p => Math.floor(Date.parse(p.airdate) / 1000)).filter(isFinite));
  meta('ids_before', oldest);
  if (oldest <= first) meta('ids_done', 1);
  const day = new Date(oldest * 1000).toISOString().slice(0, 10);
  const total = Math.ceil((Date.now() / 1000 - first) / 86400), done = Math.floor((Date.now() / 1000 - oldest) / 86400);
  sched.progress('kexp-ids', { done, total, unit: 'days', what: `MusicBrainz ids for KEXP's plays: back to ${day}` });
  return { again: +process.env.KEXP_IDS_GAP || 3000, note: `KEXP ids: ${n} of ${plays.length} plays had ids; back to ${day}` };
}

// ---- the artists, from MusicBrainz, most-played first ----
const q = { list: null };
function nextArtists() {
  return db().prepare(`SELECT i.artist_mbid AS id, COUNT(*) AS n FROM kexp_play_ids i LEFT JOIN kexp_mb_artists a ON a.mbid = i.artist_mbid
    WHERE i.artist_mbid IS NOT NULL AND a.mbid IS NULL GROUP BY i.artist_mbid ORDER BY n DESC LIMIT 2000`).all().map(r => r.id);
}
function parseArtist(j) {
  const rels = Array.isArray(j.relations) ? j.relations : [];
  const band = (dir) => rels.filter(r => r.type === 'member of band' && r.direction === dir && r.artist && r.artist.id)
    .map(r => ({ id: r.artist.id, name: r.artist.name, from: (r.begin || '').slice(0, 4) || null, to: (r.end || '').slice(0, 4) || null, ended: !!r.ended }));
  const wd = rels.find(r => r.type === 'wikidata' && r.url && r.url.resource);
  const genres = (Array.isArray(j.genres) ? j.genres : []).filter(g => g && g.name).sort((a, b) => (b.count || 0) - (a.count || 0)).slice(0, 8).map(g => ({ name: g.name, count: g.count || 0 }));
  const ls = j['life-span'] || {};
  return { mbid: j.id, name: j.name || null, sort: j['sort-name'] || null, type: j.type || null, disambiguation: j.disambiguation || null, country: j.country || null,
    area: (j.area && j.area.name) || null, begin_area: (j['begin-area'] && j['begin-area'].name) || null, born: ls.begin || null, died: ls.end || null, ended: ls.ended ? 1 : 0,
    genres: JSON.stringify(genres), member_of: JSON.stringify(band('backward')), members: JSON.stringify(band('forward')), wikidata: wd ? wd.url.resource : null };
}
async function mbStep() {
  if (!q.list || !q.list.length) { q.list = nextArtists(); if (!q.list.length) return { done: true, note: 'MusicBrainz: every KEXP artist with an id is in' }; }
  const d = db(), ins = d.prepare(`INSERT OR REPLACE INTO kexp_mb_artists (mbid, name, sort, type, disambiguation, country, area, begin_area, born, died, ended, genres, member_of, members, wikidata, missing, at)
    VALUES (@mbid, @name, @sort, @type, @disambiguation, @country, @area, @begin_area, @born, @died, @ended, @genres, @member_of, @members, @wikidata, @missing, @at)`);
  let got = 0, inRow = 0;
  for (const id of q.list.splice(0, 20)) {
    try {
      const j = await json(`${MB()}/ws/2/artist/${id}?inc=genres+url-rels+artist-rels&fmt=json`);
      ins.run({ ...parseArtist(j), missing: 0, at: Date.now() }); got++; inRow = 0;
    } catch (e) {
      if (/HTTP 404/.test(e.message)) { ins.run({ mbid: id, name: null, sort: null, type: null, disambiguation: null, country: null, area: null, begin_area: null, born: null, died: null, ended: 0, genres: '[]', member_of: '[]', members: '[]', wikidata: null, missing: 1, at: Date.now() }); continue; }
      if (/HTTP 503|HTTP 429/.test(e.message)) { q.list.unshift(id); return { again: 60e3, note: `MusicBrainz: ${got} artists; asked to slow down` }; }
      if (++inRow >= 5) return { again: 5 * 60e3, note: `MusicBrainz: ${got} artists; not answering (${e.message})` };
    }
    if (MB_GAP > 0) await new Promise(r => setTimeout(r, MB_GAP).unref());
  }
  const have = (d.prepare('SELECT COUNT(*) AS n FROM kexp_mb_artists').get() || {}).n || 0;
  sched.progress('kexp-mb', { done: have, total: have + q.list.length, unit: 'artists', what: 'artists from MusicBrainz, most-played first' });
  return { again: 1000, note: `MusicBrainz: ${got} artists added (${have.toLocaleString('en-CA')} in all)` };
}

/* ---- how big they got: ListenBrainz's open listening counts (2026-12-09) ----
   Most KEXP artists never chart; how many people listen to them now says more. ListenBrainz (MetaBrainz's open
   listening data) gives each artist's total listens and listeners. Asked 50 artists at a time, every 2 s, the
   artists already looked up on MusicBrainz, again after 30 days. Shown as "N listeners on ListenBrainz", credited:
   ListenBrainz's own users, a few hundred thousand, not everyone. */
const LB = () => (process.env.LB_API || 'https://api.listenbrainz.org').replace(/\/$/, '');
async function lbStep() {
  const d = db(), stale = Date.now() - 30 * 864e5;
  const ids = d.prepare(`SELECT a.mbid FROM kexp_mb_artists a LEFT JOIN kexp_lb l ON l.mbid = a.mbid WHERE a.missing = 0 AND (l.mbid IS NULL OR l.at < ?) ORDER BY a.at LIMIT 50`).all(stale).map(r => r.mbid);
  if (!ids.length) return { done: true, note: 'ListenBrainz: every artist looked up on MusicBrainz has its counts' };
  const r = await fetch(`${LB()}/1/popularity/artist`, { method: 'POST', headers: { 'User-Agent': UA, 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ artist_mbids: ids }), signal: AbortSignal.timeout(30000) });
  if (r.status === 429) return { again: 60e3, note: 'ListenBrainz asked us to slow down' };
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const list = await r.json(), ins = d.prepare('INSERT OR REPLACE INTO kexp_lb (mbid, listens, listeners, at) VALUES (?, ?, ?, ?)'), now = Date.now();
  let got = 0;
  for (const [i, x] of (Array.isArray(list) ? list : []).entries()) { const id = mbid(x && x.artist_mbid) || ids[i]; if (!id) continue; ins.run(id, x.total_listen_count ?? null, x.total_user_count ?? null, now); if (x.total_user_count != null) got++; }
  return { again: +process.env.LB_GAP || 2000, note: `ListenBrainz: counts for ${got} of ${ids.length} artists` };
}

// ---- read by the pages ----
const parse = r => r && ({ ...r, genres: JSON.parse(r.genres || '[]'), member_of: JSON.parse(r.member_of || '[]'), members: JSON.parse(r.members || '[]'), ended: !!r.ended, missing: !!r.missing,
  url: `https://musicbrainz.org/artist/${r.mbid}` });
// the MusicBrainz artists KEXP played under one name, most-played first (two acts with one name show up as two)
function forName(name) {
  const d = db();
  const rows = d.prepare(`SELECT i.artist_mbid AS mbid, COUNT(*) AS plays, MIN(p.airdate) AS first, MAX(p.airdate) AS last FROM kexp_plays p JOIN kexp_play_ids i ON i.id = p.id
    WHERE p.artist = ? COLLATE NOCASE AND i.artist_mbid IS NOT NULL GROUP BY i.artist_mbid ORDER BY plays DESC LIMIT 5`).all(String(name || ''));
  const one = d.prepare('SELECT * FROM kexp_mb_artists WHERE mbid = ?');
  return rows.map(r => ({ ...r, first: new Date(r.first * 1000).toISOString(), last: new Date(r.last * 1000).toISOString(), artist: parse(one.get(r.mbid)) || null, lb: listeners(r.mbid) }));
}
// Canadian artists KEXP played since a time (Close to home, 2026-12-10): MusicBrainz's country, area and where they began
function canadianSince(since) {
  try { return db().prepare(`SELECT MIN(p.artist) AS artist, COUNT(*) AS n, a.country, a.area, a.begin_area FROM kexp_plays p JOIN kexp_play_ids i ON i.id = p.id JOIN kexp_mb_artists a ON a.mbid = i.artist_mbid
    WHERE p.airdate >= ? AND (a.country = 'CA' OR a.area IN ('Canada', 'Ontario', 'Kingston') OR a.begin_area IN ('Kingston', 'Ontario', 'Toronto', 'Ottawa', 'Montréal', 'Montreal', 'Vancouver')) GROUP BY a.mbid`).all(Math.floor(+since)); } catch { return []; }
}
function artist(id) { return parse(db().prepare('SELECT * FROM kexp_mb_artists WHERE mbid = ?').get(String(id || '').toLowerCase())) || null; }
function listeners(id) { const r = db().prepare('SELECT listens, listeners FROM kexp_lb WHERE mbid = ?').get(String(id || '')); return r && r.listeners != null ? r : null; }
// the artists whose main genre on MusicBrainz is plainly country (for the no-country rule). Alt-country, country rock,
// country soul and Americana don't count here: the user keeps Neko Case, Drive-By Truckers and Wilco (2026-12-09)
const PLAIN_COUNTRY = new Set(['country', 'contemporary country', 'traditional country', 'country pop', 'outlaw country', 'bluegrass', 'progressive bluegrass',
  'honky tonk', 'honky-tonk', 'bro-country', 'nashville sound', 'red dirt', 'western swing', 'countrypolitan', 'neotraditional country', 'texas country', 'bakersfield sound']);
function countryArtists() {
  const out = [];
  for (const r of db().prepare("SELECT name, genres FROM kexp_mb_artists WHERE genres IS NOT NULL AND genres != '[]' AND name IS NOT NULL").iterate()) {
    const g = JSON.parse(r.genres); if (g.length && PLAIN_COUNTRY.has(String(g[0].name).toLowerCase())) out.push(r.name);
  }
  return out;
}
// died on a day (YYYY-MM-DD), or the day before: for On this day's takeover days
function diedAround(day, names) {
  const d = db(), prev = new Date(Date.parse(day + 'T12:00:00Z') - 864e5).toISOString().slice(0, 10), out = {};
  for (const n of names) {
    const r = d.prepare('SELECT * FROM kexp_mb_artists WHERE name = ? COLLATE NOCASE AND died IN (?, ?) LIMIT 1').get(n, day, prev);
    if (r) out[n] = parse(r);
  }
  return out;
}
function status() {
  const d = db();
  return { plays: (d.prepare('SELECT COUNT(*) AS n FROM kexp_play_ids').get() || {}).n || 0, artists: (d.prepare('SELECT COUNT(*) AS n FROM kexp_mb_artists WHERE missing = 0').get() || {}).n || 0,
    back: meta('ids_before') ? new Date(+meta('ids_before') * 1000).toISOString().slice(0, 10) : null, done: meta('ids_done') === '1' };
}

if (K().isOn()) {
  sched.add('kexp-ids', idsStep, { label: "KEXP: MusicBrainz ids for the plays already saved", quiet: true, every: 7 * 864e5, first: +process.env.KEXP_IDS_DELAY || 6 * 60e3, retry: 30 * 60e3 });
  sched.add('kexp-lb', lbStep, { label: 'ListenBrainz: how many people listen to KEXP artists now', quiet: true, every: 864e5, first: +process.env.KEXP_LB_DELAY || 20 * 60e3, retry: 6 * 3600e3 });
  sched.add('kexp-mb', mbStep, { label: 'MusicBrainz: KEXP artists (where from, life span, genres, bands)', quiet: true, every: 864e5, first: +process.env.KEXP_MB_DELAY || 9 * 60e3, retry: 30 * 60e3 });
}
module.exports = { canadianSince, lbStep, listeners, saveIds, idsStep, mbStep, parseArtist, forName, artist, countryArtists, diedAround, status };
