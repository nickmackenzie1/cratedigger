'use strict';
/* Navidrome on the box (2026-12-06, user: "set up the music server on the box", then "amazing" to Stereo working with it).
   Navidrome keeps the library and serves the phone apps (Amperfy, play:Sub); Stereo talks to it over the Subsonic API:
   - what you have: Navidrome's own song list (its tags, not file names), matched by song key, so anything in the
     library plays in full in Stereo's player and shows as "in your music";
   - playing: through Stereo (/api/radio/nd/stream), so the password never reaches the browser;
   - playlists: a chain, a chart week, a Time machine day or the long way round saved to Navidrome, so it's on your phone;
   - downloads: when one finishes, Navidrome is asked to rescan, and the list here is read again.
   NAVIDROME_URL, NAVIDROME_USER, NAVIDROME_PASSWORD in Settings → Connections. An address on your own network is
   fetched directly (it isn't a public site). Stereo needs its own Navidrome account; an ordinary user is enough. */
const crypto = require('crypto');
const SK = require('../lib/songkey');

const URL0 = () => String(process.env.NAVIDROME_URL || '').replace(/\/+$/, '');
const on = () => !!(URL0() && process.env.NAVIDROME_USER && process.env.NAVIDROME_PASSWORD);
function auth() {
  const s = crypto.randomBytes(6).toString('hex'), t = crypto.createHash('md5').update(String(process.env.NAVIDROME_PASSWORD) + s).digest('hex');
  return `u=${encodeURIComponent(process.env.NAVIDROME_USER)}&t=${t}&s=${s}&v=1.16.1&c=Stereo&f=json`;
}
const urlFor = (method, qs = '') => `${URL0()}/rest/${method}?${auth()}${qs ? '&' + qs : ''}`;
async function call(method, qs = '', { timeout = 20000 } = {}) {
  if (!on()) throw Object.assign(new Error('Navidrome isn\'t set up (Settings → Connections)'), { off: true });
  const r = await fetch(urlFor(method, qs), { signal: AbortSignal.timeout(timeout) });
  if (!r.ok) throw new Error('Navidrome: HTTP ' + r.status);
  const j = await r.json(), sr = j['subsonic-response'] || {};
  if (sr.status !== 'ok') throw new Error('Navidrome: ' + ((sr.error && sr.error.message) || 'it said no'));
  return sr;
}

// the library: every song, by song key (and by artist key, for "an artist you have"), read again every half hour
const lib = { at: 0, songs: new Map(), artists: new Map(), albums: new Map(), plays: new Map(), count: 0, reading: null, error: null };
async function read() {
  if (lib.reading) return lib.reading;
  lib.reading = (async () => {
    const songs = new Map(), artists = new Map(), albums = new Map(), plays = new Map(), ids = new Set(); let off = 0;
    try {
      for (;;) {
        const sr = await call('search3', `query=&artistCount=0&albumCount=0&songCount=500&songOffset=${off}`, { timeout: 60000 });
        const list = (sr.searchResult3 && sr.searchResult3.song) || [];
        for (const x of list) {
          const row = { plays: +x.playCount || 0, id: x.id, title: x.title, artist: x.artist, album: x.album || null, albumId: x.albumId || null, year: x.year || null, secs: x.duration || null, suffix: x.suffix || null, bitRate: x.bitRate || null, coverArt: x.coverArt || null, starred: !!x.starred };
          for (const a of String(x.artist || '').split(/\s*(?:,|&|feat\.?|featuring|with)\s*/i).filter(Boolean)) { const k = SK.songKey(a, x.title); if (k && !songs.has(k)) songs.set(k, row); const ak = SK.artistKey(a); if (ak) artists.set(ak, (artists.get(ak) || 0) + 1); }
          const k0 = SK.songKey(x.artist, x.title); if (k0 && !songs.has(k0)) songs.set(k0, row);
          // your plays (2026-12-10, "close the loop"): Navidrome counts every play from any app (Amperfy, play:Sub, the web)
          if (!ids.has(x.id)) { ids.add(x.id); const n = +x.playCount || 0, last = x.played || null;
            if (x.album) { const ak = SK.songKey(x.artist, x.album), a = albums.get(ak) || { plays: 0, songs: 0, last: null }; a.plays += n; a.songs++; if (last && (!a.last || last > a.last)) a.last = last; albums.set(ak, a); }
            const pk = SK.artistKey(String(x.artist || '').split(/\s*(?:,|&|feat\.?|featuring|with)\s*/i)[0]);
            if (pk && (n || x.starred)) { const p = plays.get(pk) || { name: String(x.artist).split(/\s*(?:,|&|feat\.?|featuring|with)\s*/i)[0], plays: 0, songs: 0, starred: 0, last: null }; p.plays += n; if (n) p.songs++; if (x.starred) p.starred++; if (last && (!p.last || last > p.last)) p.last = last; plays.set(pk, p); } }
        }
        if (list.length < 500) break;
        off += 500; if (off > 400000) break;
      }
      Object.assign(lib, { songs, artists, albums, plays, count: new Set([...songs.values()].map(r => r.id)).size, at: Date.now(), error: null });
    } catch (e) { lib.error = e.message; if (!lib.at) lib.at = Date.now() - 25 * 60e3; }   // try again in five minutes
    finally { lib.reading = null; }
  })();
  return lib.reading;
}
async function ready() { if (!on()) return false; if (!lib.at || Date.now() - lib.at > 30 * 60e3) { const r = read(); if (!lib.at) await r; } return true; }
function find(artist, title) { const r = lib.songs.get(SK.songKey(artist, title)); return r || null; }
// several at once, for the buttons on screen: { key: { nd: id, q } }
async function owned(items = []) {
  if (!(await ready())) return {};
  const out = {};
  for (const x of (Array.isArray(items) ? items : []).slice(0, 500)) { const r = find(x.artist, x.title); if (r) out[(String(x.artist) + '|' + (x.title || '')).toLowerCase()] = { nd: r.id, q: r.suffix ? `${r.suffix.toUpperCase()}${r.bitRate ? ' ' + r.bitRate + ' kbps' : ''}` : null }; }
  return out;
}
// playing a song through Stereo, Range and all (seeking works)
async function stream(req, res, id) {
  if (!on() || !/^[\w-]{1,80}$/.test(String(id || ''))) { res.writeHead(404); return res.end(); }
  const h = {}; if (req.headers.range) h.Range = req.headers.range;
  let r; try { r = await fetch(urlFor('stream', `id=${encodeURIComponent(id)}`), { headers: h }); } catch { res.writeHead(502); return res.end(); }
  const out = { 'Cache-Control': 'private, max-age=3600' };
  for (const k of ['content-type', 'content-length', 'content-range', 'accept-ranges']) { const v = r.headers.get(k); if (v) out[k] = v; }
  res.writeHead(r.status, out);
  if (!r.body) return res.end();
  const { Readable } = require('stream'); Readable.fromWeb(r.body).on('error', () => res.destroy()).pipe(res);
  req.on('close', () => { try { r.body.cancel(); } catch {} });
}
async function cover(req, res, id) {
  if (!on() || !/^[\w-]{1,80}$/.test(String(id || ''))) { res.writeHead(404); return res.end(); }
  try { const r = await fetch(urlFor('getCoverArt', `id=${encodeURIComponent(id)}&size=300`)); if (!r.ok) throw 0; res.writeHead(200, { 'Content-Type': r.headers.get('content-type') || 'image/jpeg', 'Cache-Control': 'private, max-age=86400' }); res.end(Buffer.from(await r.arrayBuffer())); }
  catch { res.writeHead(404); res.end(); }
}
// a list of songs saved as a Navidrome playlist: the ones in the library, in order; says which weren't
async function playlist({ name, songs = [] } = {}) {
  if (!(await ready())) return { error: 'Navidrome isn\'t set up (Settings → Connections)' };
  const ids = [], missing = [];
  for (const s of (Array.isArray(songs) ? songs : []).slice(0, 500)) { const r = find(s.artist, s.title); if (r && !ids.includes(r.id)) ids.push(r.id); else if (!r) missing.push(`${s.artist} – ${s.title}`); }
  if (!ids.length) return { error: 'None of these songs are in your library yet', missing: missing.length };
  const nm = String(name || 'From Stereo').replace(/\s+/g, ' ').trim().slice(0, 120);
  const sr = await call('createPlaylist', `name=${encodeURIComponent(nm)}&` + ids.map(i => 'songId=' + encodeURIComponent(i)).join('&'));
  return { ok: true, name: nm, id: sr.playlist && sr.playlist.id || null, songs: ids.length, missing: missing.length, missingList: missing.slice(0, 20) };
}
// a download finished: Navidrome rescans, and the list here is read again shortly after
let scanT = null;
function rescan() {
  if (!on()) return;
  clearTimeout(scanT);
  scanT = setTimeout(async () => { try { await call('startScan'); setTimeout(() => { lib.at = 0; read(); }, 45000).unref?.(); } catch {} }, 5000);
  scanT.unref?.();
}
async function status() {
  if (!on()) return { on: false };
  try { const sr = await call('ping', '', { timeout: 8000 }); await ready(); return { on: true, ok: true, version: sr.serverVersion || sr.version || null, songs: lib.count || 0, read: lib.at || null, error: lib.error }; }
  catch (e) { return { on: true, ok: false, error: e.message }; }
}
// how often you've played a record (all its songs together) in your library
function albumPlays(artist, album) { return lib.albums.get(SK.songKey(artist, album)) || null; }
// per artist: plays, songs played, starred, last played (for Radar's For you)
function artistPlays() { return [...lib.plays.values()].filter(p => p.plays || p.starred).sort((a, b) => b.plays - a.plays); }
module.exports = { albumPlays, artistPlays, on, ready, find, owned, stream, cover, playlist, rescan, status, _lib: lib };
