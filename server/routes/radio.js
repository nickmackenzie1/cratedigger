'use strict';
/* Routes: Radio. Stations (stream addresses looked up on the NAS), search, KEXP now playing, and a relay for http streams. */
const { NEXT, readBody, send } = require('../lib/http');
const readJson = async (req, limit = 16 * 1024) => { try { return JSON.parse(await readBody(req, limit) || '{}'); } catch { return {}; } };
const radio = require('../services/radio');

module.exports = async function radioRoutes(req, res, { url, p }) {
  if (!p.startsWith('/api/radio')) return NEXT;
  // AI corrections: the radio names the AI tidied, to check and undo
  if (p === '/api/radio/health' && req.method === 'GET') return send(res, 200, require('../services/health').check());   // data health (2026-12-09)
  if (p === '/api/radio/names' && req.method === 'GET') return send(res, 200, radio.names({ kind: url.searchParams.get('kind') || 'all', q: url.searchParams.get('q') || '', limit: url.searchParams.get('limit'), before: url.searchParams.get('before') }));
  if (p === '/api/radio/names' && req.method === 'POST') {
    const b = await readJson(req);
    try { return send(res, 200, b.action === 'undo' ? radio.undoName(b.raw) : b.action === 'again' ? radio.askAgain(b.raw) : b.action === 'fix' ? radio.fixName(b.raw, b.artist, b.song) : (() => { const e = new Error('unknown action'); e.code = 400; throw e; })()); }
    catch (e) { return send(res, e.code || 500, { error: e.message }); }
  }
  if (p === '/api/radio/follow' && req.method === 'POST') {
    try { return send(res, 200, radio.follow(await readJson(req))); } catch (e) { return send(res, e.code === 400 ? 400 : 500, { error: e.message }); }
  }
  if (p === '/api/radio/kexp-keep' && req.method === 'POST') {
    try { return send(res, 200, require('../services/kexp-archive').setKeep(await readJson(req))); } catch (e) { return send(res, e.code === 400 ? 400 : 500, { error: e.message }); }
  }
  // station histories (services/stations.js, data/stations.db): ABC, SomaFM, Radio Paradise, 6 Music
  // everything the other sources know about a song or an artist (services/facts.js, 2026-12-09)
  if (p === '/api/radio/facts/song') return send(res, 200, await require('../services/facts').song({ artist: url.searchParams.get('artist'), title: url.searchParams.get('title'), album: url.searchParams.get('album') }));
  if (p === '/api/radio/facts/album') return send(res, 200, require('../services/facts').album({ artist: url.searchParams.get('artist'), album: url.searchParams.get('album') }));
  if (p === '/api/radio/facts/artist') return send(res, 200, await require('../services/facts').artist({ artist: url.searchParams.get('artist') }));
  if (p.startsWith('/api/radio/archive')) {
    const ST = require('../services/stations'), id = url.searchParams.get('id');
    // stations you keep a history of on Radio (radio_plays) are listed too, as kept:<station>
    const kid = id && id.startsWith('kept:') ? id.slice(5) : null;
    if (p === '/api/radio/archive') return send(res, 200, { ...ST.stations(), kept: radio.kept() });
    if (p === '/api/radio/archive/plays') return send(res, 200, kid ? radio.keptPlays(kid, { limit: url.searchParams.get('limit'), before: url.searchParams.get('before') }) : ST.plays(id, { limit: url.searchParams.get('limit'), before: url.searchParams.get('before') }));
    if (p === '/api/radio/archive/top') return send(res, 200, kid ? radio.keptTop(kid, { days: url.searchParams.get('days') }) : ST.top(id, { days: url.searchParams.get('days') }));
    if (p === '/api/radio/archive/artist') return send(res, 200, require('../services/artist-stations').forArtist(url.searchParams.get('name')));   // the artist page: every station history and kept station
    if (p === '/api/radio/archive/run' && req.method === 'POST') {   // tests and "check now": run one source's recent job (and, for ABC, one backfill step)
      const what = url.searchParams.get('what'); const fn = { abc: ST.abcRecent, 'abc-back': ST.abcBackStep, soma: ST.somaRecent, rp: ST.rpRecent, bbc: ST.bbcRecent, current: ST.currentRecent, 'current-csv': ST.currentCsvStep, 'current-pages': ST.currentPagesBackStep, kcrw: ST.kcrwRecent, 'kcrw-back': ST.kcrwBackStep, iheart: ST.iheartStep, backup: ST.backupStep }[what];
      if (!fn) return send(res, 404, { error: 'Not found' }); try { return send(res, 200, await fn()); } catch (e) { return send(res, 502, { error: e.message }); }
    }
    return send(res, 404, { error: 'Not found' });
  }
  // more on artist pages (services/artist-extra.js): setlist.fm, the Live Music Archive, CritiqueBrainz
  if (p.startsWith('/api/radio/artist-extra/')) {
    const AX = require('../services/artist-extra'), part = p.slice('/api/radio/artist-extra/'.length), mbid = url.searchParams.get('mbid') || '';
    try {
      if (part === 'live') return send(res, 200, await AX.live(mbid));
      if (part === 'archive') return send(res, 200, await AX.archive(url.searchParams.get('name')));
      if (part === 'reviews') return send(res, 200, await AX.reviews(mbid));
      if (part === 'local') return send(res, 200, await AX.localShows());
    } catch (e) { return send(res, 502, { error: e.message }); }
    return send(res, 404, { error: 'Not found' });
  }
  // Navidrome (services/navidrome.js): playing through Stereo, covers, saving playlists, how it's going
  if (p.startsWith('/api/radio/nd/')) {
    const ND = require('../services/navidrome'), part = p.slice('/api/radio/nd/'.length);
    if (part === 'stream') return ND.stream(req, res, url.searchParams.get('id'));
    if (part === 'cover') return ND.cover(req, res, url.searchParams.get('id'));
    if (part === 'status') return send(res, 200, await ND.status());
    if (part === 'playlist' && req.method === 'POST') { let b = {}; try { b = JSON.parse(await readBody(req, 256 * 1024) || '{}'); } catch {} try { const r = await ND.playlist(b); return send(res, r.error ? 400 : 200, r); } catch (e) { return send(res, 502, { error: e.message }); } }
    return send(res, 404, { error: 'Not found' });
  }
  // the long way round (services/long-way.js)
  if (p === '/api/radio/long-way') { const LW = require('../services/long-way'), g = n => url.searchParams.get(n) || ''; return send(res, 200, LW.find({ fromArtist: g('fa'), fromTitle: g('ft'), toArtist: g('ta'), toTitle: g('tt'), stations: g('stations') === '1' })); }
  if (p === '/api/radio/long-way/suggest') return send(res, 200, require('../services/long-way').suggest(url.searchParams.get('q') || ''));
  // song pages (services/song-info.js): Genius, MusicBrainz credits, Wikipedia, and a person's credits
  if (p.startsWith('/api/radio/song-info/')) {
    const SI = require('../services/song-info'), a = url.searchParams.get('artist') || '', t = url.searchParams.get('title') || '', part = p.slice('/api/radio/song-info/'.length);
    try {
      if (part === 'genius') return send(res, 200, await SI.genius(a, t));
      if (part === 'credits') return send(res, 200, await SI.musicbrainz(a, t));
      if (part === 'wiki') return send(res, 200, await SI.wikipedia(a, t));
      if (part === 'person') { const v = SI.person(url.searchParams.get('id')); return v ? send(res, 200, v) : send(res, 404, { error: 'Not found' }); }
      if (part === 'sweep' && req.method === 'POST') return send(res, 200, await SI.sweep());
    } catch (e) { return send(res, 502, { error: e.message }); }
    return send(res, 404, { error: 'Not found' });
  }
  // trends (services/trends.js): KEXP, your stations and the charts, matched
  if (p.startsWith('/api/radio/trends')) {
    const TR = require('../services/trends'), q = Object.fromEntries(url.searchParams);
    try {
      if (p === '/api/radio/trends/build' && req.method === 'POST') return send(res, 200, await TR.build());
      if (p === '/api/radio/trends') return send(res, 200, TR.kept() || { building: true });
      if (p === '/api/radio/trends/shelf') return send(res, 200, await TR.shelf());
      if (p === '/api/radio/trends/canada') return send(res, 200, TR.canada());
      if (p === '/api/radio/trends/first') return send(res, 200, await TR.firstBy(q.artist, q.song));
    } catch (e) { return send(res, 502, { error: e.message }); }
    return send(res, 404, { error: 'Not found' });
  }
  // Left out (lib/no-country.js): the country artists and words kept off every page, to add to or take back
  if (p === '/api/radio/left-out') {
    const NC = require('../lib/no-country');
    if (req.method === 'GET') return send(res, 200, NC.leftOut());
    try { return send(res, 200, NC.change(await readJson(req))); } catch (e) { return send(res, e.code === 400 ? 400 : 500, { error: e.message }); }
  }
  // Today, the front door (services/today.js)
  if (p === '/api/radio/today' && req.method === 'GET') return send(res, 200, await require('../services/today').today());
  // year-end lists (services/yearlists.js, data/yearlists.db): every best-of list on the sites, checked against the rest
  if (p.startsWith('/api/radio/year-lists')) {
    const YL = require('../services/yearlists'), q = Object.fromEntries(url.searchParams), year = +q.year || YL.thisYear();
    try {
      if (p === '/api/radio/year-lists' && req.method === 'GET') return send(res, 200, { ...(await YL.view(year)), sitesList: YL.sites(), other: YL.lists(year).other });
      if (p === '/api/radio/year-lists/lists') return send(res, 200, YL.lists(year));
      if (p === '/api/radio/year-lists/canon') return send(res, 200, YL.canonView({ decade: +q.decade || null }));
      if (p === '/api/radio/year-lists/bring' && req.method === 'POST') { const b = await readJson(req, 5 * 1024 * 1024); return send(res, 200, await YL.bring({ ...b, year: +b.year || year })); }
      if (p === '/api/radio/year-lists/owned' && req.method === 'POST') { const b = await readJson(req); return send(res, 200, await YL.owned(Array.isArray(b.items) ? b.items.slice(0, 500) : [])); }
      if (p === '/api/radio/year-lists/sites' && req.method === 'POST') {
        const b = await readJson(req);
        return send(res, 200, b.action === 'add' ? YL.addSite(b.url, b.name) : b.action === 'remove' ? YL.removeSite(b.id) : b.action === 'off' ? YL.setSite(b.id, { off: true }) : b.action === 'on' ? YL.setSite(b.id, { off: false }) : b.action === 'look' ? YL.lookAgain() : b.action === 'again' ? YL.readAgain(b.url) : (() => { const e = new Error('unknown action'); e.code = 400; throw e; })());
      }
      // "Read a few lists now": the background job, started now (reading pages can take a while; the page shouldn't wait)
      if (p === '/api/radio/year-lists/step' && req.method === 'POST') {
        if (process.env.YL_STEP_HERE === '1') return send(res, 200, await YL.step({ year }));
        const r = await require('../lib/jobs-link').control('year-lists', { action: 'run' });
        return send(res, 200, { note: r.status === 200 ? 'Reading in the background; the lists fill in over the next few minutes.' : "Couldn't start it just now." });
      }
    } catch (e) { return send(res, e.code === 400 ? 400 : 502, { error: e.message }); }
    return send(res, 404, { error: 'Not found' });
  }
  // charts (services/charts.js, data/charts.db): Billboard Hot 100 and 200
  if (p.startsWith('/api/radio/charts')) {
    const CH = require('../services/charts'), q = Object.fromEntries(url.searchParams);
    if (p === '/api/radio/charts/import' && req.method === 'POST') { try { return send(res, 200, await CH.importStep()); } catch (e) { return send(res, 502, { error: e.message }); } }
    if (p === '/api/radio/charts/peaks' && req.method === 'POST') { const b = await new Promise(ok => { let t = ''; req.on('data', c => { t += c; if (t.length > 256 * 1024) req.destroy(); }); req.on('end', () => { try { ok(JSON.parse(t || '{}')); } catch { ok({}); } }); }); return send(res, 200, CH.peaks(b.items, b.chart)); }
    if (p === '/api/radio/charts') return send(res, 200, CH.status());
    if (p === '/api/radio/charts/artist') return send(res, 200, CH.artist(q.name));
    if (p === '/api/radio/charts/song') return send(res, 200, { song: CH.song(q.artist, q.title), album: CH.album(q.artist, q.title), canada: CH.canada(q.artist, q.title), yearEnd: CH.yearEndOf(q.artist, q.title) });
    if (p === '/api/radio/charts/rpm') return send(res, 200, require('../services/rpm').status());
    if (p === '/api/radio/charts/rpm/pages') return send(res, 200, require('../services/rpm').pagesFor(q.week));
    if (p === '/api/radio/charts/rpm/again' && req.method === 'POST') return send(res, 200, require('../services/rpm').again(q.name));
    if (p === '/api/radio/charts/rpm/step' && req.method === 'POST') { try { return send(res, 200, await require('../services/rpm').step()); } catch (e) { return send(res, 502, { error: e.message }); } }
    if (p === '/api/radio/charts/year-end') return send(res, 200, { ...CH.yearEnd(q.year), decades: CH.decades() });
    if (p === '/api/radio/charts/week') {
      // each row with KEXP's first play and how far ahead of this chart that was, and whether it's in your library (2026-12-09)
      const w = CH.week(q.chart, q.date), SKk = require('../lib/songkey');
      if (w.list && w.list.length && (CH.CHARTS[w.chart] || {}).kind === 'song') {
        let ks = null, cf = null, nd = null;
        try { ks = require('../services/kexp-log').open().prepare('SELECT first_at FROM kexp_songs WHERE k = ?'); } catch {}
        try { cf = CH.open().prepare('SELECT first_week FROM ch_songs WHERE chart = ? AND k = ?'); } catch {}
        try { const ND = require('../services/navidrome'); if (ND.on() && await ND.ready()) nd = ND; } catch {}
        for (const r of w.list) {
          const k = SKk.songKey(r.artist, r.title), kf = ks && (ks.get(k) || {}).first_at, fw = cf && (cf.get(w.chart, k) || {}).first_week;
          if (kf) r.kexp = { first: new Date(kf * 1000).toISOString(), lead: fw ? Math.round((Date.parse(fw + 'T12:00:00Z') / 1000 - kf) / 86400) : null };
          if (nd) r.mine = !!nd.find(r.artist, r.title);
        }
      }
      return send(res, 200, w);
    }
    return send(res, 404, { error: 'Not found' });
  }
  // KEXP segues (services/kexp-segues.js): pairs DJs played back to back more than once, and sets
  if (p.startsWith('/api/radio/kexp-segues')) {
    const SG = require('../services/kexp-segues'), q = Object.fromEntries(url.searchParams);
    if (p === '/api/radio/kexp-segues/build' && req.method === 'POST') { try { return send(res, 200, await SG.build({ full: url.searchParams.get('full') === '1' })); } catch (e) { return send(res, 502, { error: e.message }); } }
    if (p === '/api/radio/kexp-segues') return send(res, 200, SG.list({ ...q, stations: q.stations === '1' }));
    if (p === '/api/radio/kexp-segues/around') return send(res, 200, SG.around(q));
    if (p === '/api/radio/kexp-segues/full' && req.method === 'POST') return send(res, 200, await SG.fullNow());
    if (p === '/api/radio/kexp-segues/chains') return send(res, 200, SG.chains({ min: q.min, djs: q.djs, fromA: q.a || '', fromS: q.s || '', stations: q.stations === '1' }));
    if (p === '/api/radio/kexp-segues/who') { try { return send(res, 200, await SG.occurrences(q.a1, q.s1, q.a2, q.s2)); } catch (e) { return send(res, 502, { error: e.message }); } }
    return send(res, 404, { error: 'Not found' });
  }
  if (req.method !== 'GET') return send(res, 405, { error: 'GET only' });
  { const m = /^\/api\/radio\/kexp-kept\/(\d+)\.mp3$/.exec(p); if (m) return require('../services/kexp-archive').serveKept(m[1], req, res); }
  if (p === '/api/radio/kexp-keep') return send(res, 200, require('../services/kexp-archive').keep());
  const guard = async fn => { try { return send(res, 200, await fn()); } catch (e) { return send(res, e.code === 400 ? 400 : 502, { error: e.message }); } };
  if (p === '/api/radio/live') return send(res, 200, radio.liveStatus());   // the live now-playing feeds (CFRC): connected, playing now, current show
  if (p === '/api/radio/soma') return guard(() => radio.soma());
  if (p === '/api/radio/stations') return guard(() => radio.stations());
  if (p === '/api/radio/search') return guard(() => radio.search(url.searchParams.get('q')));
  if (p === '/api/radio/kexp-history') return send(res, 200, await require('../services/kexp-log').status());
  if (p === '/api/radio/kexp') {
    const K = require('../services/kexp-log'), q = Object.fromEntries(url.searchParams), v = q.view;
    return guard(async () => {
      if (v === 'top') return K.top(q);
      if (v === 'search') return K.search(q);
      if (v === 'artist') return K.artist(q.artist);
      if (v === 'mb') return require('../services/kexp-mb').forName(q.artist);   // MusicBrainz, by KEXP's own ids
      if (v === 'song') return K.song(q.artist, q.song);
      if (v === 'said') return K.said(q.artist, q.song);
      if (v === 'between') return K.between({ day: q.day, hour: q.hour, hours: q.hours });
      if (v === 'said-search') return K.searchSaid(q.q, { limit: q.limit, before: q.before });
      if (v === 'around') return K.around(q.id, q.n);
      if (v === 'recent') return K.recent({ limit: q.limit, comments: q.comments === '1' });
      if (v === 'new') return K.newArtists(q);
      if (v === 'onair') return K.onAir(q);
      if (v === 'winners') return K.winners(q);
      if (v === 'race') return K.race();
      if (v === 'crate') return K.crate(q);
      if (v === 'hosts') return K.hosts();
      if (v === 'djstats') return require('../services/kexp-djs').dj(q.dj);
      if (v === 'day') return require('../services/kexp-djs').onThisDay(q.md);
      if (v === 'bigdays') return require('../services/kexp-djs').bigDays(q.limit);
      if (v === 'rituals') return require('../services/kexp-djs').rituals();
      if (v === 'journey') return require('../services/firsts').journey(q.artist);
      if (v === 'first') return require('../services/firsts').heardFirst({ artist: q.artist, song: q.song });
      if (v === 'early') return require('../services/firsts').earlyEars({ days: q.days });
      if (v === 'yourdj') return require('../services/kexp-djs').yourDjs({ dj: q.dj });
      if (v === 'archive') return require('../services/kexp-archive').archiveAt(q.at);
      throw Object.assign(new Error('unknown view'), { code: 400 });
    });
  }
  if (p === '/api/radio/now') return guard(() => radio.nowPlaying(url.searchParams.get('id'), url.searchParams.get('u')));
  if (p === '/api/radio/history') return guard(async () => radio.history(url.searchParams.get('id'), url.searchParams.get('limit')));
  if (p === '/api/radio/stream') {
    try { await radio.relay(String(url.searchParams.get('u') || ''), req, res); }
    catch (e) { if (!res.headersSent) send(res, typeof e.code === 'number' ? e.code : 502, { error: e.message }); else res.destroy(); }
    return;
  }
  return send(res, 404, { error: 'Not found' });
};
