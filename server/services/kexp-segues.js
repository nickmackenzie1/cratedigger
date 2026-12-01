'use strict';
/* KEXP segues (user, 2026-11-30: "DJ-approved segues… can we figure out the most popular ones too? the most blended in,
   and sets"): songs KEXP DJs played back to back, from the plays in kexp.db.
   Two plays are a segue when they're next to each other in airdate order, in the same show (or both without one), and
   the second started within 12 minutes of the first (airbreaks aren't saved, so a long gap means talk or a break).
   - pairs: every segue done at least twice, how often, by how many DJs, and the first time (with that show's DJ);
   - sets: three or four songs played in the same order at least twice.
   Worked out on KEXP's reader thread (one pass over the history per list) by a weekly job in the early morning, and
   kept in kexp_kept as 'segues' so the page opens at once. Matching is by artist and song, ignoring case and spaces. */
const K = require('./kexp-log');
const sched = require('../lib/scheduler');

const GAP = +process.env.KEXP_SEGUE_GAP || 720;
const key = (c) => `lower(trim(${c}.artist)) || '|' || lower(trim(${c}.song))`;
// a pass over the plays in airdate order, with the n plays before each one
function sql(n) {
  const lag = (i) => `LAG(k, ${i}) OVER w AS k${i}, LAG(artist, ${i}) OVER w AS a${i}, LAG(song, ${i}) OVER w AS s${i}, LAG(at, ${i}) OVER w AS t${i}, LAG(show, ${i}) OVER w AS sh${i}`;
  const lags = Array.from({ length: n }, (_, i) => lag(i + 1)).join(', ');
  // link i: play i (older) → play i-1 (newer); play 0 is the newest
  const linked = Array.from({ length: n }, (_, i) => { const a = i + 1, b = i === 0 ? '' : String(i); const kb = b ? 'k' + b : 'k', tb = b ? 't' + b : 'at', shb = b ? 'sh' + b : 'show';
    return `sh${a} IS ${shb} AND ${tb} - t${a} BETWEEN 20 AND ${GAP} AND k${a} != ${kb}`; }).join(' AND ');
  const keys = Array.from({ length: n }, (_, i) => 'k' + (n - i)).concat('k');
  const cols = Array.from({ length: n }, (_, i) => `MIN(a${n - i}) AS a${n - i}, MIN(s${n - i}) AS s${n - i}`).join(', ');
  return `WITH p AS (SELECT p.airdate AS at, p.artist AS artist, p.song AS song, ${key('p')} AS k, p.show_id AS show, sh.hosts AS hosts FROM kexp_plays p LEFT JOIN kexp_shows sh ON sh.id = p.show_id
        WHERE p.artist IS NOT NULL AND p.artist != '' AND p.song IS NOT NULL AND p.song != ''),
      q AS (SELECT at, artist, song, k, show, hosts, ${lags} FROM p WINDOW w AS (ORDER BY at))
    SELECT ${keys.join(' || \'>\' || ')} AS id, ${cols}, MIN(artist) AS a0, MIN(song) AS s0, COUNT(*) AS n, COUNT(DISTINCT show) AS shows, COUNT(DISTINCT hosts) AS djs,
      COUNT(DISTINCT strftime('%Y', at, 'unixepoch')) AS years, MIN(t${n}) AS first, MAX(at) AS last
    FROM q WHERE ${linked} GROUP BY ${keys.join(', ')} HAVING n >= 2 ORDER BY n DESC, first LIMIT ?`;
}
const songsOf = (r, n) => Array.from({ length: n + 1 }, (_, i) => n - i).map(i => ({ artist: r['a' + i], song: r['s' + i] }));
// who played a pair, and when: every time it happened (on the reader thread; the artist index finds the first song)
async function occurrences(a1, s1, a2, s2, limit = 200) {
  const rows = await K.query(`SELECT p.airdate AS at, sh.hosts AS hosts, sh.program AS program FROM kexp_plays p LEFT JOIN kexp_shows sh ON sh.id = p.show_id
    WHERE p.artist = ? COLLATE NOCASE AND p.song = ? COLLATE NOCASE
      AND EXISTS (SELECT 1 FROM kexp_plays q WHERE q.airdate = (SELECT MIN(r.airdate) FROM kexp_plays r WHERE r.airdate > p.airdate) AND q.airdate - p.airdate BETWEEN 20 AND ${GAP}
        AND q.artist = ? COLLATE NOCASE AND q.song = ? COLLATE NOCASE)
    ORDER BY p.airdate LIMIT ?`, [a1, s1, a2, s2, Math.max(1, Math.min(500, +limit || 200))]);
  return rows.map(r => ({ at: new Date(r.at * 1000).toISOString(), hosts: r.hosts || null, program: r.program || null }));
}
// the weekly pass: pairs, then runs of three and four
async function build() {
  if (!K.isOn()) return { done: true, note: 'KEXP history is off' };
  const t0 = Date.now();
  // on the slow reader, not the one the KEXP pages use (2026-12-01: a pass of several minutes held them up)
  const pairs = await K.slowQuery(sql(1), [3000]);
  const threes = await K.slowQuery(sql(2), [800]);
  const fours = await K.slowQuery(sql(3), [300]);
  const shape = (r, n) => ({ songs: songsOf(r, n), n: r.n, shows: r.shows, djs: r.djs, years: r.years, first: new Date(r.first * 1000).toISOString(), last: new Date(r.last * 1000).toISOString() });
  const P = pairs.map(r => shape(r, 1));
  // the first time each of the top pairs happened, with that show's DJ ("Cheryl Waters did this segue in 2009")
  for (const p of P.slice(0, +process.env.KEXP_SEGUE_FIRSTS || 120)) {
    try { const o = await occurrences(p.songs[0].artist, p.songs[0].song, p.songs[1].artist, p.songs[1].song, 1); if (o[0]) { p.firstBy = o[0].hosts; p.firstShow = o[0].program; } } catch {}
  }
  // a run of three that's part of a repeated run of four shows once, as the four
  const F = fours.map(r => shape(r, 3)), inFour = new Set();
  for (const f of F) for (let i = 0; i < 2; i++) inFour.add(f.songs.slice(i, i + 3).map(s => (s.artist + '|' + s.song).toLowerCase()).join('>') + '#' + f.n);
  const T = threes.map(r => shape(r, 2)).filter(t => !inFour.has(t.songs.map(s => (s.artist + '|' + s.song).toLowerCase()).join('>') + '#' + t.n));
  const v = { at: Date.now(), ms: Date.now() - t0, pairs: P, sets: [...F, ...T].sort((a, b) => b.n - a.n || b.songs.length - a.songs.length).slice(0, 600) };
  K.open().prepare('INSERT OR REPLACE INTO kexp_kept (k, at, v) VALUES (?, ?, ?)').run('segues', Date.now(), JSON.stringify(v));
  return { done: true, note: `KEXP segues: ${P.length} pairs, ${v.sets.length} sets (${Math.round(v.ms / 1000)} s)` };
}
function kept() { try { const r = K.open().prepare("SELECT v FROM kexp_kept WHERE k = 'segues'").get(); return r ? JSON.parse(r.v) : null; } catch { return null; } }
// for the page: the pairs (all, or only ones more than one show did, so a DJ's weekly opener doesn't lead) and the sets
function list({ view = 'pairs', many = '1', q = '', limit = 100 } = {}) {
  const v = kept(); if (!v) return { building: true };
  const nq = String(q || '').toLowerCase().trim(), n = Math.max(1, Math.min(600, +limit || 100));
  const has = s => !nq || s.songs.some(x => (x.artist + ' ' + x.song).toLowerCase().includes(nq));
  if (view === 'sets') return { at: v.at, sets: v.sets.filter(has).slice(0, n) };
  return { at: v.at, pairs: v.pairs.filter(p => (many !== '1' || p.djs >= 2) && has(p)).slice(0, n), total: v.pairs.length };
}
// segues into or out of a song (for a song's page, and for building a playlist one step at a time)
function around({ artist, song } = {}) {
  const v = kept(); if (!v) return { building: true };
  const k = (String(artist) + '|' + String(song)).toLowerCase().trim(), is = s => (s.artist + '|' + s.song).toLowerCase().trim() === k;
  return { into: v.pairs.filter(p => is(p.songs[1])).slice(0, 30), outOf: v.pairs.filter(p => is(p.songs[0])).slice(0, 30) };
}

if (K.isOn() && (!process.env.CI || process.env.KEXP_SEGUES)) {
  sched.add('kexp-segues', build, { label: 'KEXP: segues and sets', heavy: true, quiet: true, hours: [2, 6], every: 7 * 864e5, first: +process.env.KEXP_SEGUES_DELAY || 10 * 60e3, retry: 6 * 3600e3 });
}
module.exports = { build, list, around, occurrences, kept, sql };
