'use strict';
/* Beets (user, 2026-12-10: "beets ... the download page has details of what it got and you can match manually ... a
   beets tab to show all the jobs", then "yeah lets rock it" to beets-flask). beets-flask runs on the box and watches an
   inbox inside the music folder. Downloads saves each finished record (songs too, when switched on) into its own folder
   there; beets-flask tags it, files it into the library and fetches the cover, or leaves it for you to pick a match.
   Stereo reads beets' own library file (read-only) to learn where each download went and what it matched, and links to
   beets-flask for fixing a match. Nothing here writes to beets.
   BEETS_INBOX     the inbox as Stereo sees it (e.g. /music/.inbox); off when unset
   BEETS_DB        beets' library.db as Stereo sees it (e.g. /beets/library.db)
   BEETS_HOST_MUSIC the music folder's path as beets sees it (beets-flask mounts it at the same path as on the box),
                   so its paths can be turned into Stereo's (MUSIC_DIR)
   BEETS_URL       beets-flask's address for your browser (e.g. http://192.168.4.25:5001), for "Fix the match" */
const fs = require('fs');
const path = require('path');
const SK = require('../lib/songkey');

const env = k => String(process.env[k] || '').trim();
const MUSIC = () => process.env.MUSIC_DIR || '/music';
const INBOX = () => env('BEETS_INBOX');
const on = () => !!INBOX();
const url = () => env('BEETS_URL').replace(/\/+$/, '') || null;

// the inbox: made once, with a note for Navidrome to leave it alone until beets has filed things
function inbox() {
  const dir = INBOX(); if (!dir) return null;
  fs.mkdirSync(dir, { recursive: true });
  const nd = path.join(dir, '.ndignore'); if (!fs.existsSync(nd)) { try { fs.writeFileSync(nd, ''); } catch {} }
  return dir;
}
// beets' library file, opened read-only for each look (beets-flask writes it; a held copy would go stale)
function withDb(fn, none) {
  const f = env('BEETS_DB'); if (!f || !fs.existsSync(f)) return none;
  const { DatabaseSync } = require('node:sqlite'); let d;
  try { d = new DatabaseSync(f, { readOnly: true }); d.exec('PRAGMA busy_timeout = 3000'); return fn(d); } catch { return none; } finally { try { d && d.close(); } catch {} }
}
// beets adds and drops columns between versions: ask only for the ones this library has (a missing one reads as null)
function cols(d, table, want) { const have = new Set(d.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name)); return want.map(c => have.has(c) ? c : `NULL AS ${c}`).join(', '); }
// a path from beets (bytes, as beets keeps it) as Stereo sees it: relative to the music folder
function relPath(p) {
  const s = Buffer.isBuffer(p) || p instanceof Uint8Array ? Buffer.from(p).toString('utf8') : String(p || '');
  const host = env('BEETS_HOST_MUSIC').replace(/\/+$/, ''), mine = path.resolve(MUSIC());
  // newer beets (2.14, in beets-flask 2.0; seen on the box 2026-12-10: "before-items-relative_path") keeps paths
  // relative to its music folder, which is Stereo's music folder too
  if (s && !s.startsWith('/')) { const r = path.normalize(s).split(path.sep).join('/'); return r.startsWith('..') ? null : r; }
  let full = s; if (host && (s === host || s.startsWith(host + '/'))) full = mine + s.slice(host.length);
  const r = path.relative(mine, full); return r && !r.startsWith('..') && !path.isAbsolute(r) ? r.split(path.sep).join('/') : null;
}
const mbLink = id => id ? `https://musicbrainz.org/release/${id}` : null;
// what beets filed for one download: its record (or song), matched by artist and title among what beets added since
function match(j) {
  return withDb(d => {
    const since = ((j.beets && j.beets.at) || j.done || 0) / 1000 - 120;
    if (j.kind === 'album') {
      const want = SK.songKey(j.artist, j.album || j.title);
      const rows = d.prepare(`SELECT ${cols(d, 'albums', ['id', 'albumartist', 'album', 'year', 'label', 'mb_albumid', 'albumtype', 'added', 'artpath'])} FROM albums WHERE added >= ? ORDER BY added DESC LIMIT 400`).all(since);
      const a = rows.find(r => SK.songKey(r.albumartist, r.album) === want) || rows.find(r => SK.songKey(j.artist, r.album) === want); if (!a) return null;
      const items = d.prepare(`SELECT ${cols(d, 'items', ['path', 'title', 'track', 'format', 'bitrate', 'samplerate', 'bitdepth'])} FROM items WHERE album_id = ? ORDER BY disc, track`).all(a.id);
      return { kind: 'album', artist: a.albumartist, title: a.album, year: a.year || null, label: a.label || null, type: a.albumtype || null, mbid: a.mb_albumid || null, link: mbLink(a.mb_albumid), cover: !!a.artpath,
        files: items.map(i => relPath(i.path)).filter(Boolean), tracks: items.length, format: items[0] ? fmt(items[0]) : null, at: Math.round(a.added * 1000) };
    }
    const want = SK.songKey(j.artist, j.title);
    const rows = d.prepare(`SELECT ${cols(d, 'items', ['path', 'artist', 'title', 'album', 'year', 'label', 'mb_albumid', 'mb_trackid', 'added', 'format', 'bitrate', 'samplerate', 'bitdepth'])} FROM items WHERE added >= ? ORDER BY added DESC LIMIT 400`).all(since);
    const i = rows.find(r => SK.songKey(r.artist, r.title) === want); if (!i) return null;
    return { kind: 'song', artist: i.artist, title: i.title, album: i.album || null, year: i.year || null, label: i.label || null, mbid: i.mb_albumid || null, link: i.mb_trackid ? `https://musicbrainz.org/recording/${i.mb_trackid}` : mbLink(i.mb_albumid),
      files: [relPath(i.path)].filter(Boolean), tracks: 1, format: fmt(i), at: Math.round(i.added * 1000) };
  }, null);
}
const fmt = i => { const f = String(i.format || ''); if (!f) return null; return /flac|alac|wav/i.test(f) ? `${f}${i.bitdepth ? ' ' + i.bitdepth + '-bit' : ''}${i.samplerate ? '/' + +(i.samplerate / 1000).toFixed(1) + ' kHz' : ''}` : `${f}${i.bitrate ? ' ' + Math.round(i.bitrate / 1000) + ' kbps' : ''}`; };
// what beets has filed lately (the Beets page): its newest records and songs
function recent(limit = 60) {
  return withDb(d => {
    const albums = d.prepare(`SELECT ${cols(d, 'albums', ['id', 'albumartist', 'album', 'year', 'label', 'mb_albumid', 'albumtype', 'added', 'artpath'])} FROM albums ORDER BY added DESC LIMIT ?`).all(limit)
      .map(a => ({ kind: 'album', artist: a.albumartist, title: a.album, year: a.year || null, label: a.label || null, type: a.albumtype || null, link: mbLink(a.mb_albumid), cover: !!a.artpath, at: Math.round(a.added * 1000),
        tracks: (d.prepare('SELECT COUNT(*) AS n FROM items WHERE album_id = ?').get(a.id) || {}).n || 0 }));
    const singles = d.prepare(`SELECT ${cols(d, 'items', ['artist', 'title', 'year', 'label', 'mb_trackid', 'added'])} FROM items WHERE album_id IS NULL OR album_id = 0 ORDER BY added DESC LIMIT ?`).all(limit)
      .map(i => ({ kind: 'song', artist: i.artist, title: i.title, year: i.year || null, label: i.label || null, link: i.mb_trackid ? `https://musicbrainz.org/recording/${i.mb_trackid}` : null, at: Math.round(i.added * 1000) }));
    const n = d.prepare('SELECT (SELECT COUNT(*) FROM albums) AS albums, (SELECT COUNT(*) FROM items) AS items').get();
    return { list: [...albums, ...singles].sort((a, b) => b.at - a.at).slice(0, limit), albums: n.albums, items: n.items };
  }, null);
}
// what's still in the inbox: a folder per download beets hasn't filed (waiting for a match, or skipped)
function waiting() {
  const dir = INBOX(); if (!dir || !fs.existsSync(dir)) return [];
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!e.isDirectory() || e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name); let files = [], at = 0;
    try { for (const f of fs.readdirSync(p)) { if (/\.(flac|mp3|m4a|aac|ogg|opus|wav|alac|aiff?)$/i.test(f)) files.push(f); } at = fs.statSync(p).mtimeMs; } catch {}
    out.push({ folder: e.name, files: files.length, at });
  }
  return out.sort((a, b) => b.at - a.at);
}
function status() {
  const db = env('BEETS_DB');
  return { on: on(), inbox: INBOX() || null, url: url(), db: !!db, dbFound: !!(db && fs.existsSync(db)), hostMusic: env('BEETS_HOST_MUSIC') || null };
}
module.exports = { on, inbox, match, recent, waiting, status, url, relPath };
