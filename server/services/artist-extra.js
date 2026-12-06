'use strict';
/* More on artist pages (2026-12-05, user picked backlog 13 and 14), each from the source itself and credited:
   - setlist.fm (SETLISTFM_API_KEY in Settings → Connections; free for non-commercial use): how many shows are listed,
     the latest ones, and how often in Ontario; and on Shows, the latest shows listed in Kingston (LIVE_CITY to change).
   - The Live Music Archive on archive.org (no key; only bands that allow taping, so the recordings may be shared):
     recordings of their shows, linked to archive.org.
   - CritiqueBrainz (no key; reviews under Creative Commons licences): reviews of the artist and their albums, with the
     reviewer, rating and licence, linked back.
   Kept in data/songinfo.db's cache (a week for setlist.fm and the archive, a month for reviews). */
const SI = require('./song-info');

const UA = 'Stereo/1 (self-hosted music app; https://github.com/nickmackenzie1/cratedigger)';
const SETLIST = () => (process.env.SETLISTFM_API || 'https://api.setlist.fm/rest/1.0').replace(/\/$/, '');
const ARCHIVE = () => (process.env.ARCHIVE_API || 'https://archive.org').replace(/\/$/, '');
const CB = () => (process.env.CRITIQUEBRAINZ_API || 'https://critiquebrainz.org/ws/1').replace(/\/$/, '');
const WEEK = 7 * 864e5, MONTH = 30 * 864e5;
const CITY = () => process.env.LIVE_CITY || 'Kingston', COUNTRY = () => process.env.LIVE_COUNTRY || 'CA', STATE = () => process.env.LIVE_STATE || 'ON';
const outsideOff = () => process.env.CI && !process.env.SETLISTFM_API && !process.env.ARCHIVE_API && !process.env.CRITIQUEBRAINZ_API;

function cached(kind, k, ttl) {
  const r = SI.open().prepare('SELECT json, at FROM si_cache WHERE kind = ? AND k = ?').get(kind, k);
  return r && Date.now() - r.at < ttl ? JSON.parse(r.json) : undefined;
}
const keep = (kind, k, v) => { SI.open().prepare('INSERT INTO si_cache (kind, k, json, at) VALUES (?, ?, ?, ?) ON CONFLICT(kind, k) DO UPDATE SET json = excluded.json, at = excluded.at').run(kind, k, JSON.stringify(v), Date.now()); return v; };
async function get(u, headers = {}, fake = false) {
  const h = { 'User-Agent': UA, Accept: 'application/json', ...headers };
  if (fake) { const r = await fetch(u, { headers: h, signal: AbortSignal.timeout(15000) }); if (r.status === 404) return null; if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }
  try { const r = await require('../lib/net').safeFetch(u, { headers: h, timeout: 15000 }, 4 * 1024 * 1024); return JSON.parse(r.buf.toString('utf8')); }
  catch (e) { if (/HTTP 404/.test(e.message)) return null; throw e; }    // setlist.fm answers 404 for "nothing found"
}

// ---- setlist.fm ----
let lastSl = 0;
async function sl(pathAndQuery) {
  const wait = 600 - (Date.now() - lastSl); if (wait > 0) await new Promise(r => setTimeout(r, wait)); lastSl = Date.now();   // two a second at most
  return get(SETLIST() + pathAndQuery, { 'x-api-key': process.env.SETLISTFM_API_KEY, 'Accept-Language': 'en' }, !!process.env.SETLISTFM_API);
}
const dmy = s => { const m = String(s || '').match(/^(\d\d)-(\d\d)-(\d{4})$/); return m ? `${m[3]}-${m[2]}-${m[1]}` : null; };
const show = x => ({ date: dmy(x.eventDate), artist: x.artist && x.artist.name, venue: x.venue && x.venue.name, city: x.venue && x.venue.city && x.venue.city.name,
  region: x.venue && x.venue.city && (x.venue.city.stateCode || x.venue.city.state), country: x.venue && x.venue.city && x.venue.city.country && x.venue.city.country.code,
  tour: x.tour && x.tour.name || null, songs: ((x.sets && x.sets.set) || []).reduce((n, s) => n + (s.song || []).filter(t => t.name).length, 0), url: x.url });
async function live(mbid) {
  if (!process.env.SETLISTFM_API_KEY) return { off: true };
  if (!/^[0-9a-z-]{3,40}$/i.test(String(mbid || ''))) return { none: true };
  const c = cached('setlist', mbid, WEEK); if (c !== undefined) return c;
  if (outsideOff()) return { none: true };
  const all = await sl(`/artist/${mbid}/setlists?p=1`);
  if (!all || !(all.setlist || []).length) return keep('setlist', mbid, { none: true });
  const near = await sl(`/search/setlists?artistMbid=${mbid}&stateCode=${encodeURIComponent(STATE())}&countryCode=${encodeURIComponent(COUNTRY())}&p=1`);
  return keep('setlist', mbid, { total: all.total || all.setlist.length, latest: all.setlist.slice(0, 8).map(show), region: STATE(),
    near: near && (near.setlist || []).length ? { total: near.total || near.setlist.length, latest: near.setlist.slice(0, 5).map(show) } : null,
    url: `https://www.setlist.fm/search?query=${encodeURIComponent(all.setlist[0].artist ? all.setlist[0].artist.name : '')}` });
}
// the latest shows listed in your city (Shows page)
// setlist.fm's venue names, the same way as on Shows (radar/lib/venues.mjs)
async function tidy(v) {
  if (!v || !Array.isArray(v.shows)) return v;
  try { const V = await import(require('url').pathToFileURL(require('path').join(__dirname, 'radar', 'lib', 'venues.mjs')).href); return { ...v, shows: V.tidyVenues(v.shows) }; } catch { return v; }
}
async function localShows() {
  if (!process.env.SETLISTFM_API_KEY) return { off: true };
  const k = CITY() + '|' + COUNTRY(), c = cached('setlist-city', k, 864e5 * 2); if (c !== undefined) return tidy(c);
  if (outsideOff()) return { none: true };
  const j = await sl(`/search/setlists?cityName=${encodeURIComponent(CITY())}&countryCode=${encodeURIComponent(COUNTRY())}&p=1`);
  const out = keep('setlist-city', k, { city: CITY(), total: (j && j.total) || 0, shows: ((j && j.setlist) || []).filter(x => !STATE() || !x.venue || !x.venue.city || (x.venue.city.stateCode || '') === STATE()).map(show) });
  return tidy(out);
}

// ---- the Live Music Archive ----
async function archive(name) {
  const n = String(name || '').trim(); if (!n) return { none: true };
  const c = cached('lma', n.toLowerCase(), WEEK); if (c !== undefined) return c;
  if (outsideOff()) return { none: true };
  const qs = `q=${encodeURIComponent(`collection:etree AND creator:"${n.replace(/["\\]/g, '')}"`)}&fl[]=identifier&fl[]=title&fl[]=date&fl[]=venue&fl[]=coverage&fl[]=downloads&sort[]=date+desc&rows=30&output=json`;
  const j = await get(`${ARCHIVE()}/advancedsearch.php?${qs}`, {}, !!process.env.ARCHIVE_API);
  const docs = ((j && j.response && j.response.docs) || []);
  if (!docs.length) return keep('lma', n.toLowerCase(), { none: true });
  return keep('lma', n.toLowerCase(), { total: j.response.numFound || docs.length, url: `https://archive.org/search?query=${encodeURIComponent(`collection:etree creator:"${n}"`)}`,
    list: docs.map(d => ({ id: d.identifier, title: d.title, date: String(d.date || '').slice(0, 10) || null, venue: d.venue || null, place: d.coverage || null, downloads: d.downloads || 0, url: 'https://archive.org/details/' + d.identifier })) });
}

// ---- CritiqueBrainz ----
const shortText = t => { t = String(t || '').trim(); return t.length > 1500 ? t.slice(0, t.lastIndexOf(' ', 1500)) + ' …' : t; };
async function reviews(mbid) {
  if (!/^[0-9a-z-]{3,40}$/i.test(String(mbid || ''))) return { none: true };
  const c = cached('cb', mbid, MONTH); if (c !== undefined) return c;
  if (outsideOff()) return { none: true };
  // their albums and EPs, from MusicBrainz
  let groups = []; try { const j = await SI.mb(`release-group?artist=${mbid}&type=album|ep&limit=100`); groups = (j['release-groups'] || []).map(g => ({ id: g.id, title: g.title, date: g['first-release-date'] || null, type: g['primary-type'] })); } catch {}
  const fake = !!process.env.CRITIQUEBRAINZ_API, out = [];
  const take = (j, about) => { for (const r of (j && j.reviews) || []) if (r.text && r.text.trim()) out.push({ id: r.id, about, rating: r.rating ?? null, at: r.created || r.published_on || null,
    by: (r.user && r.user.display_name) || 'a CritiqueBrainz reviewer', licence: r.license ? { name: r.license.full_name || r.license.id, url: r.license.info_url || null } : null,
    text: shortText(r.text), long: String(r.text).length > 1500, url: 'https://critiquebrainz.org/review/' + r.id }); };
  take(await get(`${CB()}/review/?entity_id=${mbid}&entity_type=artist&limit=5`, {}, fake), { kind: 'artist' });
  for (const g of groups.filter(x => /^(album|ep)$/i.test(x.type || '') && /^[0-9a-z-]{3,40}$/i.test(x.id || '')).slice(0, 25)) {
    await new Promise(r => setTimeout(r, fake ? 0 : 300));
    try { take(await get(`${CB()}/review/?entity_id=${g.id}&entity_type=release_group&limit=5`, {}, fake), { kind: 'album', title: g.title, date: g.date || null }); } catch {}
  }
  out.sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')));
  return keep('cb', mbid, out.length ? { list: out } : { none: true });
}
module.exports = { live, localShows, archive, reviews };
