'use strict';
/* The long way round (2026-12-05, backlog 12): get from one song or artist to another through real links only, each
   step with where it comes from:
   - a DJ segue: KEXP DJs (or, with the toggle, the other stations) played one straight into the other, more than once
     (services/kexp-segues.js, station-segues.js);
   - a sample, interpolation, cover or remix, from Genius (si_links, services/song-info.js);
   - a shared person: the same producer, engineer, writer or player is credited on both, from MusicBrainz or Genius
     (si_credits).
   No "same artist" steps and nothing guessed. The shortest way is found by searching out from both ends at once. The
   links grow as song pages are opened and as the nightly song-info job looks up KEXP's most played songs. */
const SK = require('../lib/songkey');

const MAX_PERSON = 400;     // a person credited on more songs than this (a mastering house) makes every way the same
let cache = null;
function graph(stations) {
  const key = stations ? 's' : 'k';
  if (cache && cache.key === key && Date.now() - cache.at < 10 * 60e3) return cache.g;
  const names = new Map(), adj = new Map();
  const node = (a, t) => { const k = SK.songKey(a, t); if (!k || k.startsWith('|') || k.endsWith('|')) return null; if (!names.has(k)) names.set(k, { artist: a, title: t }); return k; };
  const edge = (x, y, e) => { if (!x || !y || x === y) return; (adj.get(x) || adj.set(x, []).get(x)).push({ to: y, ...e, fwd: true }); (adj.get(y) || adj.set(y, []).get(y)).push({ to: x, ...e, fwd: false }); };
  // segues
  let pairs = [];
  try { const v = require('./kexp-segues').kept(); if (v) pairs = v.pairs.map(p => ({ ...p, src: 'KEXP' })); } catch {}
  if (stations) try { pairs = pairs.concat(require('./station-segues').pairs().map(p => ({ ...p, src: 'stations' }))); } catch {}
  for (const p of pairs) {
    const a = node(p.songs[0].artist, p.songs[0].song), b = node(p.songs[1].artist, p.songs[1].song);
    edge(a, b, { kind: 'segue', n: p.n, by: p.firstBy || null, year: p.first ? new Date(p.first).getFullYear() : null, src: p.src, stations: p.stations ? p.stations.map(s => s.name).slice(0, 3) : null });
  }
  // Genius links and shared credits
  try {
    const d = require('./song-info').open();
    for (const r of d.prepare('SELECT a1, s1, a2, s2, kind, src, url FROM si_links').all()) edge(node(r.a1, r.s1), node(r.a2, r.s2), { kind: r.kind, src: r.src, url: r.url });
    const by = new Map();
    for (const r of d.prepare('SELECT k, artist, title, pid, person, role, src FROM si_credits').all()) {
      const k = node(r.artist, r.title); if (!k) continue;
      const x = by.get(r.pid) || { name: r.person, src: r.src, songs: new Map() }; by.set(r.pid, x);
      const s = x.songs.get(k) || []; if (!s.includes(r.role)) s.push(r.role); x.songs.set(k, s);
    }
    // a person is a step of their own: song → person → song reads "Steve Albini engineered both"
    for (const [pid, x] of by) {
      if (x.songs.size < 2 || x.songs.size > MAX_PERSON) continue;
      const pk = 'person:' + pid; names.set(pk, { person: x.name, id: pid, src: x.src });
      for (const [k, roles] of x.songs) edge(k, pk, { kind: 'credit', roles, src: x.src === 'Genius' ? 'Genius' : 'MusicBrainz' });
    }
  } catch {}
  const g = { names, adj };
  cache = { key, at: Date.now(), g };
  return g;
}
// what to start or end at: one song, or every song by an artist
function ends(g, artist, title) {
  const ak = SK.artistKey(artist); if (!ak) return [];
  if (title) { const k = SK.songKey(artist, title); return g.adj.has(k) ? [k] : []; }
  const out = []; for (const k of g.adj.keys()) if (!k.startsWith('person:') && k.slice(0, k.indexOf('|')) === ak) out.push(k);
  return out;
}
function find({ fromArtist, fromTitle = '', toArtist, toTitle = '', stations = false, max = 10 } = {}) {
  const g = graph(stations);
  const A = ends(g, fromArtist, fromTitle), Z = ends(g, toArtist, toTitle);
  const nodes = g.adj.size;
  if (!A.length || !Z.length) return { found: false, nodes, missing: !A.length ? 'from' : 'to' };
  const zs = new Set(Z);
  const common = A.find(k => zs.has(k)); if (common) return { found: true, nodes, steps: [], start: g.names.get(common) };
  // breadth first from both ends; the side with fewer waiting goes next
  const pa = new Map(A.map(k => [k, null])), pz = new Map(Z.map(k => [k, null]));
  let fa = [...A], fz = [...Z], meet = null, depth = 0;
  while (fa.length && fz.length && !meet && depth < max) {
    depth++;
    const fromA = fa.length <= fz.length, [front, mine, theirs] = fromA ? [fa, pa, pz] : [fz, pz, pa], next = [];
    for (const k of front) {
      for (const e of g.adj.get(k) || []) {
        if (mine.has(e.to)) continue;
        mine.set(e.to, { prev: k, e });
        if (theirs.has(e.to)) { meet = e.to; break; }
        next.push(e.to);
      }
      if (meet) break;
    }
    if (fromA) fa = next; else fz = next;
  }
  if (!meet) return { found: false, nodes };
  // the way, from A to the meeting point, then on to Z
  const left = []; for (let k = meet; pa.get(k); k = pa.get(k).prev) left.unshift({ from: pa.get(k).prev, to: k, e: pa.get(k).e, flip: false });
  const right = []; for (let k = meet; pz.get(k); k = pz.get(k).prev) right.push({ from: k, to: pz.get(k).prev, e: pz.get(k).e, flip: true });
  const hops = [...left, ...right];
  const steps = [];
  for (let i = 0; i < hops.length; i++) {
    const h = hops[i], from = g.names.get(h.from), to = g.names.get(h.to);
    if (to && to.person) {       // song → person → song, as one step
      const h2 = hops[++i], next = g.names.get(h2.to);
      steps.push({ kind: 'credit', from, to: next, person: to.person, personId: to.id, rolesFrom: h.e.roles, rolesTo: h2.e.roles, src: h.e.src });
      continue;
    }
    // which way the link really goes (a segue is played in one order; a sample is drawn from the original)
    const forward = h.flip ? !h.e.fwd : h.e.fwd;
    steps.push({ kind: h.e.kind, from, to, forward, n: h.e.n || null, by: h.e.by || null, year: h.e.year || null, src: h.e.src, stations: h.e.stations || null, url: h.e.url || null });
  }
  return { found: true, nodes, steps };
}
// a few songs and artists to start from, for the boxes on the page
function suggest(q) {
  const g = graph(false), w = SK.artistKey(q); if (!w || w.length < 2) return [];
  const artists = new Map(), songs = [];
  for (const [k, v] of g.names) {
    if (k.startsWith('person:')) continue;
    const ak = k.slice(0, k.indexOf('|'));
    if (ak.startsWith(w) || ak.includes(' ' + w)) artists.set(ak, (artists.get(ak) || { artist: v.artist, links: 0 })), artists.get(ak).links += (g.adj.get(k) || []).length;
    else if (SK.titleKey(v.title).startsWith(SK.titleKey(q))) songs.push({ ...v, links: (g.adj.get(k) || []).length });
  }
  return [...[...artists.values()].sort((a, b) => b.links - a.links).slice(0, 6), ...songs.sort((a, b) => b.links - a.links).slice(0, 6)];
}
const reset = () => { cache = null; };
module.exports = { find, suggest, reset };
