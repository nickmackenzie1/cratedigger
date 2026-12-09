'use strict';
/* DJ pages and On this day (user, 2026-12-09, after the KEXP findings: "what can we do with all that data"; the
   findings are in scripts/kexp-findings). Worked out once a week from kexp.db into two small tables, so the pages open
   at once instead of reading 2.9 million plays:
   - kexp_djs: per DJ (each host of a show counts the play): their hours (Seattle time), how much local music and
     requests, how often they leave a note (since 2012, when notes start), how many different artists per 1,000 plays,
     their signature songs (played at least 15 times by them, and at least half of all the song's plays by a known
     DJ), the segues they repeat (the next song in the same show within 15 minutes, 3 times or more) and their latest
     notes about the music (announcements with links, tickets or giveaways left out), quoted as typed with the date.
   - kexp_days: days one artist took over the station: at least 5% of the day's music, 20 plays or more, spread over
     6 hours or more (a whole station's day, not one show playing an album).
   On this day itself (every year's plays on a date) is read when asked: one short query per year on the airdate index.
   No country: country artists and KEXP's country show are left out (lib/no-country.js), as on every music page. */
const sched = require('../lib/scheduler');
const SK = require('../lib/songkey');
const NC = require('../lib/no-country');
const K = () => require('./kexp-log');

const TZ = 'America/Los_Angeles';
const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' });
const memo = new Map();
// a play's Seattle date and hour, worked out once per UTC hour (the offset only changes on the hour)
function local(t) {
  const h = Math.floor(t / 3600); let v = memo.get(h);
  if (!v) { const p = {}; for (const x of fmt.formatToParts(new Date(h * 3600e3))) p[x.type] = x.value; v = { day: `${p.year}-${p.month}-${p.day}`, hour: +p.hour % 24 }; if (memo.size > 300000) memo.clear(); memo.set(h, v); }
  return v;
}
// Seattle midnight of a date, as unix seconds
function midnight(y, m, d) {
  let t = Date.UTC(y, m - 1, d, 8) / 1000;   // 8 hours behind UTC in winter
  if (local(t).hour !== 0) t -= 3600;        // 7 in summer
  return t;
}
const keep = (artist, program) => artist && !NC.isCountryArtist(artist) && !NC.isCountryShow(program);
const ANNOUNCE = /https?:\/\/|www\.|tickets?\b|giveaway|give away|\bwin\b|pledge|donat|countdown|\bvote\b|presale|on sale/i;

function tables(d) {
  d.exec(`CREATE TABLE IF NOT EXISTS kexp_rituals (k TEXT PRIMARY KEY, artist TEXT, song TEXT, kind TEXT, weekday INTEGER, program TEXT, plays INTEGER);
    CREATE TABLE IF NOT EXISTS kexp_djs (host TEXT PRIMARY KEY, json TEXT, at INTEGER);
    CREATE TABLE IF NOT EXISTS kexp_days (day TEXT, akey TEXT, artist TEXT, plays INTEGER, total INTEGER, hours INTEGER, PRIMARY KEY (day, akey));`);
}

async function buildDjs(d) {
  const rq = K().query;
  const hostRows = await rq(`SELECT s.hosts AS hosts, COUNT(*) AS n FROM kexp_plays p JOIN kexp_shows s ON s.id = p.show_id WHERE s.hosts IS NOT NULL AND s.hosts != '' GROUP BY s.hosts`);
  const per = new Map();   // one host's name -> the hosts strings they appear in
  for (const r of hostRows) for (const h of String(r.hosts).split(', ').map(x => x.trim()).filter(Boolean)) {
    const e = per.get(h) || { n: 0, combos: [] }; e.n += r.n; e.combos.push(r.hosts); per.set(h, e);
  }
  const MIN = +process.env.KEXP_DJS_MIN || 1000;
  const hosts = [...per].filter(([h, e]) => e.n >= MIN && !/^guest dj$/i.test(h)).sort((a, b) => b[1].n - a[1].n);
  const out = [], cands = new Map();
  for (const [i, [host, e]] of hosts.entries()) {
    sched.progress('kexp-djs', { done: i, total: hosts.length, unit: 'DJs', what: 'DJ pages' });
    const rows = await rq(`SELECT p.airdate AS t, p.show_id AS sid, p.artist AS a, p.song AS s, p.local AS lo, p.request AS rq, p.comment AS c, s.program AS pr
      FROM kexp_plays p JOIN kexp_shows s ON s.id = p.show_id WHERE s.hosts IN (${e.combos.map(() => '?').join(',')}) ORDER BY p.airdate`, e.combos);
    const hours = new Array(24).fill(0), artists = new Map(), songs = new Map(), programs = new Map(), pairs = new Map();
    let n = 0, lo = 0, rqs = 0, since12 = 0, noted = 0, first = null, last = null, prev = null;
    const notes = [];
    for (const r of rows) {
      if (!keep(r.a, r.pr) || !r.s) { prev = null; continue; }
      n++; if (r.lo) lo++; if (r.rq) rqs++;
      first = first ?? r.t; last = r.t;
      hours[local(r.t).hour]++;
      const ak = SK.artistKey(r.a), sk = SK.songKey(r.a, r.s);
      const a = artists.get(ak) || { artist: r.a, plays: 0 }; a.plays++; artists.set(ak, a);
      const s = songs.get(sk) || { artist: r.a, song: r.s, plays: 0 }; s.plays++; songs.set(sk, s);
      programs.set(r.pr, (programs.get(r.pr) || 0) + 1);
      if (r.t >= 1325404800) { since12++; if (r.c && String(r.c).trim()) noted++; }   // 2012-01-01
      if (r.c && !ANNOUNCE.test(r.c) && r.c.length >= 40 && r.c.length <= 600) notes.push({ at: new Date(r.t * 1000).toISOString(), artist: r.a, song: r.s, comment: String(r.c).trim() });
      if (prev && prev.sid === r.sid && r.t - prev.t > 0 && r.t - prev.t <= 900 && prev.sk !== sk) {
        const k = prev.sk + '>' + sk, x = pairs.get(k) || { a1: prev.a, s1: prev.s, a2: r.a, s2: r.s, n: 0 }; x.n++; pairs.set(k, x);
      }
      prev = { t: r.t, sid: r.sid, sk, a: r.a, s: r.s };
    }
    if (n < MIN / 2) continue;
    const mine = [...songs].filter(([, s]) => s.plays >= 15);
    for (const [k] of mine) cands.set(k, 0);
    out.push({ host, plays: n, first: first && new Date(first * 1000).toISOString(), last: last && new Date(last * 1000).toISOString(), hours,
      local: lo / n, request: rqs / n, notes: since12 ? noted / since12 : null, artistsPer1000: Math.round(artists.size / n * 1000),
      programs: [...programs].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([p, c]) => ({ program: p, plays: c })),
      top: [...artists.values()].sort((a, b) => b.plays - a.plays).slice(0, 5),
      // for "Your DJ" (matched with your Navidrome library when asked): their 300 most-played artists, 100 songs
      artists: [...artists].sort((a, b) => b[1].plays - a[1].plays).slice(0, 300).map(([k, a]) => [k, a.artist, a.plays]),
      songs: [...songs.values()].sort((a, b) => b.plays - a.plays).slice(0, 100).map(x => [x.artist, x.song, x.plays]),
      mine,   // turned into signatures below, once every DJ's plays of these songs are counted
      segues: [...pairs.values()].filter(x => x.n >= 3).sort((a, b) => b.n - a.n).slice(0, 6),
      said: notes.slice(-6).reverse() });
  }
  // every known DJ's plays of the candidate songs, by artist (one query), so a share can be worked out
  const names = [...new Set(out.flatMap(o => o.mine.map(([, s]) => s.artist)))];
  for (let i = 0; i < names.length; i += 500) {
    const part = names.slice(i, i + 500);
    const rows = await rq(`SELECT p.artist AS a, p.song AS s, COUNT(*) AS n FROM kexp_plays p JOIN kexp_shows s ON s.id = p.show_id
      WHERE s.hosts IS NOT NULL AND s.hosts != '' AND p.artist IN (${part.map(() => '?').join(',')}) GROUP BY p.artist, p.song`, part);
    for (const r of rows) { const k = SK.songKey(r.a, r.s); if (cands.has(k)) cands.set(k, cands.get(k) + r.n); }
  }
  const ins = d.prepare('INSERT OR REPLACE INTO kexp_djs (host, json, at) VALUES (?, ?, ?)'), now = Date.now();
  d.exec('BEGIN');
  try {
    d.prepare('DELETE FROM kexp_djs').run();
    for (const o of out) {
      o.signatures = o.mine.map(([k, s]) => ({ ...s, share: cands.get(k) ? Math.min(1, s.plays / cands.get(k)) : 1 })).filter(s => s.share >= 0.5).sort((a, b) => b.plays - a.plays || b.share - a.share).slice(0, 8);
      delete o.mine;
      ins.run(o.host, JSON.stringify(o), now);
    }
    d.exec('COMMIT');
  } catch (e) { d.exec('ROLLBACK'); throw e; }
  return out.length;
}

async function buildDays(d) {
  const rq = K().query;
  const span = (await rq('SELECT MIN(airdate) AS a, MAX(airdate) AS b FROM kexp_plays'))[0] || {};
  if (!span.a) return 0;
  const y0 = new Date(span.a * 1000).getUTCFullYear(), y1 = new Date(span.b * 1000).getUTCFullYear(), found = [];
  for (let y = y0; y <= y1; y++) {
    sched.progress('kexp-djs', { done: y - y0, total: y1 - y0 + 1, unit: 'years', what: 'days one artist took over' });
    const rows = await rq(`SELECT p.airdate AS t, p.artist AS a, s.program AS pr FROM kexp_plays p LEFT JOIN kexp_shows s ON s.id = p.show_id
      WHERE p.airdate >= ? AND p.airdate < ? AND p.artist IS NOT NULL AND p.song IS NOT NULL`, [midnight(y, 1, 1), midnight(y + 1, 1, 1)]);
    const tot = new Map(), by = new Map();
    for (const r of rows) {
      if (!keep(r.a, r.pr)) continue;
      const { day, hour } = local(r.t); tot.set(day, (tot.get(day) || 0) + 1);
      if (/various/i.test(r.a)) continue;
      const k = day + '\u0000' + SK.artistKey(r.a);
      const x = by.get(k) || { day, akey: SK.artistKey(r.a), artist: r.a, plays: 0, hours: new Set() }; x.plays++; x.hours.add(hour); by.set(k, x);
    }
    for (const x of by.values()) { const t = tot.get(x.day); if (x.plays >= 20 && x.hours.size >= 6 && x.plays / t >= 0.05) found.push({ ...x, total: t, hours: x.hours.size }); }
  }
  const ins = d.prepare('INSERT OR REPLACE INTO kexp_days (day, akey, artist, plays, total, hours) VALUES (?, ?, ?, ?, ?, ?)');
  d.exec('BEGIN');
  try { d.prepare('DELETE FROM kexp_days').run(); for (const x of found) ins.run(x.day, x.akey, x.artist, x.plays, x.total, x.hours); d.exec('COMMIT'); }
  catch (e) { d.exec('ROLLBACK'); throw e; }
  return found.length;
}

/* Rituals (2026-12-09): songs that lead the most-played lists because they're a show's theme or a weekly habit, not
   because they're everyone's favourite, so the lists can say so. A show theme: 30+ plays where the show is known, at
   least half of them in the show's first 10 minutes. A weekly ritual: 100+ plays, at least 60% on one weekday
   (Seattle time), e.g. Mint Royale's "Show Me", The Morning Show's Friday song. */
async function buildRituals(d) {
  const rq = K().query, found = [];
  const songs = await rq(`SELECT MIN(artist) AS a, MIN(song) AS s, COUNT(*) AS n FROM kexp_plays WHERE song IS NOT NULL AND artist IS NOT NULL
    GROUP BY artist COLLATE NOCASE, song COLLATE NOCASE HAVING n >= 30 ORDER BY n DESC LIMIT 3000`);
  const merged = new Map();   // every spelling of a song together
  for (const r of songs) { const k = SK.songKey(r.a, r.s); const x = merged.get(k) || { k, artist: r.a, song: r.s, names: [] }; x.names.push([r.a, r.s]); merged.set(k, x); }
  for (const x of merged.values()) {
    const rows = [];
    for (const [a, s] of x.names) rows.push(...await rq(`SELECT p.airdate AS t, s.start AS st, s.program AS pr FROM kexp_plays p LEFT JOIN kexp_shows s ON s.id = p.show_id
      WHERE p.artist = ? COLLATE NOCASE AND p.song = ? COLLATE NOCASE`, [a, s]));
    if (!keep(x.artist) || /various/i.test(x.artist) || /\b(news|various)\b/i.test(x.song)) continue;   // talk segments aren't rituals
    const known = rows.filter(r => r.st), first10 = known.filter(r => r.t - r.st >= 0 && r.t - r.st < 600), progs = new Map();
    for (const r of first10) progs.set(r.pr, (progs.get(r.pr) || 0) + 1);
    if (known.length >= 30 && first10.length >= known.length / 2) {
      const pr = [...progs].sort((a, b) => b[1] - a[1])[0];
      found.push({ ...x, kind: 'theme', weekday: null, program: pr ? pr[0] : null, plays: rows.length }); continue;
    }
    if (rows.length >= 100) {
      const wd = new Array(7).fill(0);
      for (const r of rows) wd[new Date(Date.parse(local(r.t).day + 'T12:00:00Z')).getUTCDay()]++;
      const top = Math.max(...wd);
      if (top >= rows.length * 0.6) {
        const pr = new Map(); for (const r of rows) if (r.pr) pr.set(r.pr, (pr.get(r.pr) || 0) + 1);
        const p = [...pr].sort((a, b) => b[1] - a[1])[0];
        found.push({ ...x, kind: 'weekly', weekday: wd.indexOf(top), program: p ? p[0] : null, plays: rows.length });
      }
    }
  }
  const ins = d.prepare('INSERT OR REPLACE INTO kexp_rituals (k, artist, song, kind, weekday, program, plays) VALUES (?, ?, ?, ?, ?, ?, ?)');
  d.exec('BEGIN');
  try { d.prepare('DELETE FROM kexp_rituals').run(); for (const x of found) ins.run(x.k, x.artist, x.song, x.kind, x.weekday, x.program, x.plays); d.exec('COMMIT'); }
  catch (e) { d.exec('ROLLBACK'); throw e; }
  return found.length;
}
function rituals() { const d = K().open(); tables(d); return d.prepare('SELECT k, artist, song, kind, weekday, program, plays FROM kexp_rituals ORDER BY plays DESC').all(); }

async function build() {
  const d = K().open(); tables(d);
  const djs = await buildDjs(d), days = await buildDays(d), rit = await buildRituals(d);
  return { done: true, note: `DJ pages for ${djs} DJs; ${days} days one artist took over; ${rit} show themes and weekly rituals` };
}

// ---- read by the pages ----
/* Your DJ (user, 2026-12-09: "your own listening and library"): each DJ matched with your Navidrome library: the share
   of their plays (their 300 most-played artists) that are artists you have, the artists you share most, and their
   most-played songs you don't have yet. Nothing is sent anywhere: the library is read from your own Navidrome. */
async function yourDjs({ dj: only } = {}) {
  const ND = require('./navidrome');
  if (!(await ND.ready())) return { off: true };
  const mine = ND._lib.artists, d = K().open(); tables(d);
  const out = [];
  for (const r of d.prepare('SELECT host, json FROM kexp_djs').all()) {
    if (only && r.host.toLowerCase() !== String(only).toLowerCase()) continue;
    const j = JSON.parse(r.json); if (!j.artists) continue;
    const total = j.artists.reduce((s, a) => s + a[2], 0); if (!total) continue;
    const shared = j.artists.filter(a => mine.has(a[0]));
    const covered = shared.reduce((s, a) => s + a[2], 0);
    const missing = (j.songs || []).filter(([a, s]) => !ND.find(a, s) && keep(a)).slice(0, 10).map(([artist, song, plays]) => ({ artist, song, plays }));
    out.push({ host: r.host, share: covered / total, shared: shared.slice(0, 6).map(a => ({ artist: a[1], plays: a[2] })), missing });
  }
  out.sort((a, b) => b.share - a.share);
  return { list: only ? out : out.slice(0, 10), library: ND._lib.count };
}
function dj(name) {
  const d = K().open(); tables(d);
  const r = d.prepare('SELECT json, at FROM kexp_djs WHERE host = ? COLLATE NOCASE').get(String(name || ''));
  if (!r) return { none: true, built: !!d.prepare('SELECT 1 FROM kexp_djs LIMIT 1').get() };
  return { ...JSON.parse(r.json), at: new Date(r.at).toISOString() };
}
// every year's plays on one date (MM-DD, Seattle), newest year first, and the days one artist took over on it
async function onThisDay(md) {
  const m = /^(\d{2})-(\d{2})$/.exec(String(md || '')); if (!m) throw Object.assign(new Error('a date as MM-DD'), { code: 400 });
  const d = K().open(); tables(d);
  const span = d.prepare('SELECT MIN(airdate) AS a, MAX(airdate) AS b FROM kexp_plays').get();
  if (!span || !span.a) return { md, years: [], days: [] };
  const rq = K().query, years = [];
  for (let y = new Date(span.b * 1000).getUTCFullYear(); y >= new Date(span.a * 1000).getUTCFullYear(); y--) {
    if (+m[1] === 2 && +m[2] === 29 && !(y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0))) continue;
    const nx = new Date(Date.UTC(y, +m[1] - 1, +m[2] + 1));
    const a = midnight(y, +m[1], +m[2]), b = midnight(nx.getUTCFullYear(), nx.getUTCMonth() + 1, nx.getUTCDate());   // 23 to 25 hours
    const rows = await rq(`SELECT p.artist AS artist, s.program AS pr, COUNT(*) AS n FROM kexp_plays p LEFT JOIN kexp_shows s ON s.id = p.show_id
      WHERE p.airdate >= ? AND p.airdate < ? AND p.artist IS NOT NULL AND p.song IS NOT NULL GROUP BY p.artist COLLATE NOCASE, s.program`, [a, b]);
    let plays = 0; const by = new Map();
    for (const r of rows) {
      if (!keep(r.artist, r.pr)) continue;
      plays += r.n; if (/various/i.test(r.artist)) continue;
      const k = SK.artistKey(r.artist), x = by.get(k) || { artist: r.artist, plays: 0 }; x.plays += r.n; by.set(k, x);
    }
    if (plays) years.push({ year: y, day: `${y}-${m[1]}-${m[2]}`, plays, top: [...by.values()].sort((p, q) => q.plays - p.plays).slice(0, 4) });
  }
  const days = d.prepare('SELECT day, artist, plays, total, hours FROM kexp_days WHERE substr(day, 6) = ? ORDER BY day DESC').all(`${m[1]}-${m[2]}`).filter(x => keep(x.artist));
  for (const x of days) x.died = diedNote(x);
  return { md: `${m[1]}-${m[2]}`, years, days, built: !!d.prepare('SELECT 1 FROM kexp_djs LIMIT 1').get() };
}
// a takeover day on, or the day after, the artist's death (MusicBrainz's life span; 2026-12-09)
function diedNote(x) {
  try { const m = require('./kexp-mb').diedAround(x.day, [x.artist])[x.artist]; return m ? { died: m.died, name: m.name, url: m.url, after: m.died !== x.day } : null; } catch { return null; }
}
// the biggest days one artist took over, by their share of the day
function bigDays(limit = 40) {
  const d = K().open(); tables(d);
  return d.prepare('SELECT day, artist, plays, total, hours FROM kexp_days ORDER BY 1.0 * plays / total DESC LIMIT ?').all(Math.min(200, +limit || 40)).filter(x => keep(x.artist)).map(x => ({ ...x, died: diedNote(x) }));
}

if (K().isOn()) {
  sched.add('kexp-djs', build, { label: 'KEXP: DJ pages and the days one artist took over (weekly)', heavy: true, quiet: true, hours: [2, 7], every: 7 * 864e5, first: +process.env.KEXP_DJS_DELAY || 30 * 60e3, retry: 6 * 3600e3 });
}
module.exports = { yourDjs, build, dj, onThisDay, bigDays, rituals, local, midnight };
