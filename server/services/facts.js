'use strict';
/* Marrying the data (user, 2026-12-09: "check that we are marrying the data where possible and where it makes sense,
   in good and amazing and interesting ways"; then "all of them"). Everything the other sources know about one song or
   one artist, matched by the shared song and artist keys, for the song page, the artist page and Your records:
   the other stations, every chart, the year-end lists, Pitchfork's review, and whether it's in your Navidrome library.
   Every fact comes from saved data; nothing is estimated. */
const path = require('path');
const fs = require('fs');
const SK = require('../lib/songkey');
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', '..', 'data');
const ro = name => { const f = path.join(DATA_DIR, name); if (!fs.existsSync(f)) return null; const { DatabaseSync } = require('node:sqlite'); try { return new DatabaseSync(f, { readOnly: true }); } catch { return null; } };
const withDb = (name, fn, none) => { const d = ro(name); if (!d) return none; try { return fn(d); } catch { return none; } finally { d.close(); } };
const CH = () => require('./charts');
const canon = (where, arg) => { try { return require('./yearlists').canonFor(where, arg); } catch { return []; } };

// one song (and its album, when KEXP's plays name one) on every chart
function chartsFor(keys) {
  const C = CH().CHARTS;
  return withDb('charts.db', d => {
    const st = d.prepare('SELECT chart, title, artist, peak, peak_week, first_week, weeks FROM ch_songs WHERE k = ?'), out = [];
    for (const [k, what] of keys) for (const r of st.all(k)) out.push({ chart: r.chart, name: (C[r.chart] || {}).name || r.chart, kind: (C[r.chart] || {}).kind, what, title: r.title, peak: r.peak, peakWeek: r.peak_week, first: r.first_week, weeks: r.weeks });
    return out.sort((a, b) => (a.first || '').localeCompare(b.first || ''));
  }, []);
}
// the year-end lists a song or album made (read lists only), best place first
function listsFor(where, args) {
  return withDb('yearlists.db', d => {
    const names = new Map(d.prepare('SELECT id, name FROM yl_sites').all().map(s => [s.id, s.name]));
    return d.prepare(`SELECT e.pos, e.title, e.artist, e.kind, p.url, p.title AS list, p.site, p.year FROM yl_entries e JOIN yl_pages p ON p.url = e.url WHERE p.status = 'read' AND ${where} ORDER BY p.year DESC, COALESCE(e.pos, 999)`).all(...args)
      .map(r => ({ pos: r.pos, title: r.title, kind: r.kind, list: r.list, url: r.url, site: r.site === 'megalist' ? decodeURIComponent((/[#&]list=([^&]+)/.exec(r.url) || [])[1] || 'Mega List') + ' (via the Mega List)' : names.get(r.site) || r.site, year: r.year }));
  }, []);
}
// the album KEXP's plays name most for a song
function albumOf(artist, title) {
  try { const r = require('./kexp-log').open().prepare("SELECT album, COUNT(*) AS n FROM kexp_plays WHERE artist = ? COLLATE NOCASE AND song = ? COLLATE NOCASE AND album IS NOT NULL AND album != '' GROUP BY album COLLATE NOCASE ORDER BY n DESC LIMIT 1").get(String(artist), String(title)); return r ? r.album : null; } catch { return null; }
}
async function library(artist, title) {
  try { const ND = require('./navidrome'); if (!ND.on() || !(await ND.ready())) return null; return { song: !!ND.find(artist, title), artistSongs: ND._lib.artists.get(SK.artistKey(artist)) || 0 }; } catch { return null; }
}
async function song({ artist, title, album } = {}) {
  const a = String(artist || '').trim(), t = String(title || '').trim(); if (!a || !t) return { error: 'Which song?' };
  const alb = String(album || '').trim() || albumOf(a, t), sk = SK.songKey(a, t), ak = alb ? SK.songKey(a, alb) : null;
  const AS = require('./artist-stations');
  let pf = []; try { pf = alb ? require('./pitchfork').forAlbum(a, alb, false) : []; } catch {}
  return {
    album: alb || null,
    stations: AS.forSong(a, t),
    charts: chartsFor([[sk, 'song'], ...(ak ? [[ak, 'album']] : [])]).filter(c => !(c.what === 'song' && ['hot100', 'rpm'].includes(c.chart))),   // the Hot 100 and RPM are in the page's first line already
    lists: [...listsFor(`e.k IN (${ak ? '?, ?' : '?'})`, ak ? [sk, ak] : [sk]), ...(ak ? canon('k', ak) : [])],
    pitchfork: pf.slice(0, 1).map(r => ({ score: r.score, album: r.album, reviewer: r.reviewer, date: r.date, url: r.url, best: r.best || r.bnm || false }))[0] || null,
    library: await library(a, t),
  };
}
async function artist({ artist } = {}) {
  const a = String(artist || '').trim(), ak = SK.artistKey(a); if (!ak) return { error: 'Which artist?' };
  let writers = []; try { writers = await require('./radar').writersFor(a); } catch {}
  const lib = await library(a, '');
  return { lists: [...listsFor('e.ak = ?', [ak]), ...canon('ak', ak)], writers, library: lib ? { songs: lib.artistSongs } : null };
}
// one album (Your records): every album chart, the year-end lists, and how often KEXP and the other stations played
// songs from it (the stations' plays name their album)
function album({ artist, album } = {}) {
  const a = String(artist || '').split(/,\s*/)[0].trim(), t = String(album || '').trim(); if (!a || !t) return { error: 'Which record?' };
  const k = SK.songKey(a, t);
  let kexp = null; try { const r = require('./kexp-log').open().prepare("SELECT COUNT(*) AS n, MIN(airdate) AS first, MAX(airdate) AS last FROM kexp_plays WHERE artist = ? COLLATE NOCASE AND album = ? COLLATE NOCASE").get(a, t); if (r && r.n) kexp = { plays: r.n, first: new Date(r.first * 1000).toISOString(), last: new Date(r.last * 1000).toISOString() }; } catch {}
  const stations = withDb('stations.db', d => { const names = new Map(); try { for (const s2 of require('./stations').stations().list) names.set(s2.id, s2.name); } catch {}
    return d.prepare("SELECT station, COUNT(*) AS plays, MIN(at) AS first, MAX(at) AS last FROM st_plays WHERE artist = ? COLLATE NOCASE AND album = ? COLLATE NOCASE GROUP BY station ORDER BY plays DESC").all(a, t)
      .map(r => ({ id: r.station, name: names.get(r.station) || r.station, plays: r.plays, first: new Date(r.first * 1000).toISOString().slice(0, 7), last: new Date(r.last * 1000).toISOString().slice(0, 7) })); }, []);
  return { charts: chartsFor([[k, 'album']]).filter(c => c.kind === 'album'), lists: [...listsFor('e.k = ?', [k]), ...canon('k', k)], kexp, stations };
}
module.exports = { song, artist, album, chartsFor, listsFor };
