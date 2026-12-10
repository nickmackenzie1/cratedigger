'use strict';
/* Your records (user, 2026-11-30: "all of them, build, push"): your Discogs collection and wantlist as their own page,
   joined to the KEXP history and the music folder. Runs on the music side (music.js), beside Radar, whose store keeps
   everything here in radar_kv. Parts:
   - Shelf: the collection by crate (Discogs folders), its value over time, Pull a record (one you haven't played in a
     while, with its songs from the music folder) and ratings that go back to Discogs.
   - On the radio: which of your records KEXP played, who played them first, KEXP's rotation you don't own, and other
     records by your artists that KEXP played.
   - Wantlist: a top price per want (kept in the want's Discogs notes as "Top price: 30"), checked against the
     marketplace a few times a day, with one calm push when one's under it; and the listening booth (a release's
     tracks and its videos).
   - Collector: complete a label's run, the first pressing of records you own as reissues, your rarest records, and
     your year in records.
   - Record store: look something up by barcode, catalogue number or name: do you own it, want it, did KEXP play it,
     what does Discogs have it for, and add it with what you paid and where.
   Discogs allows 60 requests a minute; everything goes through discogs.mjs's queue, and the background work below is
   "quiet" (waits while you're using the app). Prices are in CAD (DISCOGS_CURRENCY). */
const path = require('path');
const { pathToFileURL } = require('url');
require('./radar');   // sets RADAR_DATA, where the store lives
const sched = require('../lib/scheduler');
const lib = n => import(pathToFileURL(path.join(__dirname, 'radar', 'lib', n)).href);
const D = () => lib('discogs.mjs'), ST = () => lib('store.mjs'), X = () => lib('extract.mjs');
const K = () => require('./kexp-log');
const SK = require('../lib/songkey');   // the app's one song matcher (2026-12-01)
const G = () => require('./getmusic');

const day = () => new Date().toISOString().slice(0, 10);
const yearOf = s => (s ? +String(s).slice(0, 4) || null : null);
const strip = t => String(t || '').replace(/\s*\((deluxe|remaster(ed)?|expanded|anniversary|reissue|bonus)[^)]*\)/gi, '').replace(/\s*\[[^\]]*\]\s*$/, '').trim();
const brief = r => r && ({ rid: r.rid, iid: r.iid, folder: r.folder, master: r.master, artist: r.artist, title: r.title, year: r.year, format: r.format, desc: r.desc, label: r.label, labelId: r.labelId, catno: r.catno, thumb: r.thumb, cover: r.cover, rating: r.rating, added: r.added, notes: r.notes });
const withRel = async (r) => { const { releaseCached } = await D(); const c = releaseCached(r.rid); return { ...brief(r), have: c?.have ?? null, want: c?.want ?? null, lowest: c?.lowest ?? null, forSale: c?.forSale ?? null, curr: c?.curr || null, country: c?.country || null }; };
async function kv(key, dflt = null) { return (await ST()).getKv(key, dflt); }
async function setKv(key, v) { return (await ST()).setKv(key, v); }

// ---- the overview the page opens with ----
async function overview() {
  const d = await D(); if (!d.discogsOn()) return { off: true };
  const x = d.discogsData(); if (!x) return { on: true, pending: true };
  const ids = new Set([...x.collection, ...x.wants].map(r => r.rid)); let cached = 0; for (const id of ids) if (d.releaseCached(id)) cached++;
  const nf = d.notesFields(), hist = d.valueHistory();
  return { on: true, user: x.user, at: x.at, records: x.collection.length, wants: x.wants.length, curr: d.CURR(),
    folders: (x.folders || []).filter(f => f.id !== 0), fields: { paid: nf.paid && { id: nf.paid.id, name: nf.paid.name }, found: nf.found && { id: nf.found.id, name: nf.found.name } },
    value: { latest: hist[hist.length - 1] || null, history: hist.slice(-400) }, details: { cached, total: ids.size } };
}
// the shelf: one crate (Discogs folder) or all of it, newest first
async function shelf({ folder = 0, q = '' } = {}) {
  const d = await D(), x = d.discogsData(); if (!x) return { pending: true, list: [] };
  const { norm } = await X(); const nq = q ? norm(q) : '';
  let list = x.collection.filter(r => !+folder || r.folder === +folder);
  if (nq) list = list.filter(r => norm(r.artist + ' ' + r.title + ' ' + (r.label || '')).includes(nq));
  return { folder: +folder || 0, total: list.length, list: await Promise.all(list.slice(0, 600).map(withRel)) };
}

// ---- Pull a record: one you haven't pulled in a while (or ever), with its songs from the music folder ----
async function pull({ folder = 0, rid = null } = {}) {
  const d = await D(), x = d.discogsData(); if (!x || !x.collection.length) return { none: true };
  const pulled = await kv('dgPulled', {});
  let pool = x.collection.filter(r => !+folder || r.folder === +folder);
  if (!pool.length) return { none: true };
  let r = rid ? x.collection.find(c => c.rid === +rid) : null;
  if (!r) {
    pool = pool.slice().sort((a, b) => ((pulled[a.rid] || {}).at || 0) - ((pulled[b.rid] || {}).at || 0));
    const oldest = pool.slice(0, Math.max(1, Math.ceil(pool.length / 5)));   // the fifth you've gone longest without
    r = oldest[Math.floor(Math.random() * oldest.length)];
  }
  let rel = null; try { rel = await d.release(r.rid); } catch {}
  let files = []; try { files = await G().filesFor(r.artist, strip(r.title), rel?.tracks || []); } catch {}
  return { record: await withRel(r), tracks: rel?.tracks || [], videos: rel?.videos || [], files, last: (pulled[r.rid] || {}).at || null, times: (pulled[r.rid] || {}).n || 0 };
}
async function pulledIt({ rid }) {
  const p = await kv('dgPulled', {}); const c = p[+rid] || { n: 0 }; p[+rid] = { at: Date.now(), n: c.n + 1, log: [...(c.log || []), day()].slice(-50) };
  await setKv('dgPulled', p); return { ok: true, times: p[+rid].n };
}
const findInstance = (x, b) => x.collection.find(r => (b.iid && r.iid === +b.iid) || (!b.iid && r.rid === +b.rid));
async function rate(b = {}) { const d = await D(), x = d.discogsData(), r = x && findInstance(x, b); if (!r || !r.iid) return { error: 'Not in your collection' }; await d.rate(r.rid, r.iid, r.folder, b.rating); return { ok: true, rating: Math.max(0, Math.min(5, +b.rating || 0)) }; }
async function move(b = {}) { const d = await D(), x = d.discogsData(), r = x && findInstance(x, b); if (!r || !r.iid) return { error: 'Not in your collection' }; await d.move(r.rid, r.iid, r.folder || 1, +b.to); return { ok: true }; }
async function newCrate(b = {}) { const name = String(b.name || '').trim(); if (!name) return { error: 'Name the crate' }; const d = await D(); return d.newFolder(name); }
// a crate as something to play: one song from each record (yours from the music folder where you have it), shuffled
async function crateMix({ folder = 0 } = {}) {
  const d = await D(), x = d.discogsData(); if (!x) return { list: [] };
  const recs = x.collection.filter(r => !+folder || r.folder === +folder).sort(() => Math.random() - 0.5).slice(0, 40), out = [];
  for (const r of recs) {
    const c = d.releaseCached(r.rid), tracks = c?.tracks || [];
    const t = tracks.length ? tracks[Math.floor(Math.random() * Math.min(tracks.length, 8))] : null;
    let file = null; if (t) try { file = (await G().filesFor(r.artist, strip(r.title), [t]))[0] || null; } catch {}
    out.push({ artist: String(r.artist).split(/,\s*/)[0], title: t || strip(r.title), record: strip(r.title), file, cover: r.thumb || r.cover || null });
  }
  return { list: out };
}

// ---- On the radio: KEXP and your shelf ----
// Built in the background (job 'records-radio'): for every artist on your shelf or wantlist, KEXP's plays grouped by
// album (indexed, on the reader thread), kept in kv dgRadio; KEXP's heavy and medium rotation grouped by record once a
// week (a pass over the whole history, so only in a quiet moment) in kv dgRotation.
async function radioStep() {
  const k = K(); if (!k.isOn()) return { done: true, note: 'KEXP history is off' };
  const d = await D(), x = d.discogsData(); if (!x) return { again: 10 * 60e3 };
  const { norm } = await X();
  const st = await kv('dgRadio', { at: 0, artists: {}, of: 0 });
  const names = [...new Set([...x.collection, ...x.wants].flatMap(r => String(r.artist).split(/,\s*/)).filter(a => a && !/^various$/i.test(a)))];
  const todo = names.filter(a => { const c = st.artists[norm(a)]; return !c || Date.now() - c.at > 7 * 864e5; });
  for (const a of todo.slice(0, 15)) {
    const rows = await k.query(`SELECT MIN(album) AS album, COUNT(*) AS n, MIN(airdate) AS f, MAX(airdate) AS l, SUM(rotation = 'Heavy') AS h FROM kexp_plays WHERE artist = ? COLLATE NOCASE AND album IS NOT NULL AND album != '' GROUP BY album COLLATE NOCASE ORDER BY n DESC LIMIT 60`, [a]);
    st.artists[norm(a)] = { at: Date.now(), name: a, albums: rows.map(r => ({ album: r.album, n: r.n, f: r.f, l: r.l, h: r.h || 0 })) };
  }
  st.of = names.length; st.at = Date.now(); await setKv('dgRadio', st);
  if (todo.length > 15) return { again: 3000 };
  // the rotation list, weekly
  const rot = await kv('dgRotation', null);
  if (!rot || Date.now() - rot.at > 7 * 864e5) {
    const rows = await k.slowQuery(`SELECT MIN(artist) AS artist, MIN(album) AS album, COUNT(*) AS n, MIN(airdate) AS f, MAX(airdate) AS l, SUM(rotation = 'Heavy') AS h FROM kexp_plays
      WHERE rotation IN ('Heavy', 'Medium') AND album IS NOT NULL AND album != '' GROUP BY artist COLLATE NOCASE, album COLLATE NOCASE HAVING n >= 8 ORDER BY n DESC LIMIT 1500`, []);
    await setKv('dgRotation', { at: Date.now(), list: rows });
  }
  return { done: true, note: `KEXP and your shelf: ${names.length} artists` };
}
async function firstPlay(artist, album, at) {
  try { const r = (await K().query(`SELECT s.hosts AS hosts, s.program AS program, p.airdate AS t FROM kexp_plays p LEFT JOIN kexp_shows s ON s.id = p.show_id WHERE p.artist = ? COLLATE NOCASE AND p.album = ? COLLATE NOCASE AND p.airdate = ? LIMIT 1`, [artist, album, at]))[0]; return r || null; } catch { return null; }
}
async function radio() {
  const d = await D(), x = d.discogsData(); if (!x) return { pending: true };
  const { norm } = await X(); const ix = d.discogsIndex();
  const st = await kv('dgRadio', null); if (!st) return { building: true, of: 0 };
  const match = (r) => {
    const t = norm(strip(r.title)); let best = null;
    for (const a of String(r.artist).split(/,\s*/)) for (const al of (st.artists[norm(a)]?.albums || [])) { const na = norm(strip(al.album)); if (na === t || (t.length > 3 && (na.startsWith(t) || t.startsWith(na)))) if (!best || al.n > best.n) best = { ...al, artist: a }; }
    return best;
  };
  const played = [];
  for (const r of x.collection) { const m = match(r); if (m) played.push({ ...brief(r), plays: m.n, first: m.f, last: m.l, heavy: m.h, kexpArtist: m.artist, kexpAlbum: m.album }); }
  played.sort((a, b) => b.plays - a.plays);
  for (const p of played.slice(0, 12)) { const f = await firstPlay(p.kexpArtist, p.kexpAlbum, p.first); if (f) { p.firstBy = f.hosts || null; p.firstShow = f.program || null; } }
  // other records by your artists that KEXP played, that you don't own or want
  const deep = [], ownArtists = [...new Set(x.collection.flatMap(r => String(r.artist).split(/,\s*/)))];
  for (const a of ownArtists) for (const al of (st.artists[norm(a)]?.albums || [])) {
    const k = SK.songKey(a, strip(al.album)); if (ix.own.has(k) || ix.want.has(k)) continue;
    if (x.collection.some(r => norm(String(r.artist)).includes(norm(a)) && norm(strip(r.title)) === norm(strip(al.album)))) continue;
    deep.push({ artist: a, title: al.album, plays: al.n, first: al.f, last: al.l, heavy: al.h });
  }
  deep.sort((a, b) => b.plays - a.plays);
  const rot = await kv('dgRotation', null);
  const missing = (rot?.list || []).filter(r => !ix.own.has(SK.songKey(r.artist, strip(r.album)))).map(r => ({ artist: r.artist, title: r.album, plays: r.n, first: r.f, last: r.l, heavy: r.h || 0, want: ix.want.has(SK.songKey(r.artist, strip(r.album))) }));
  return { at: st.at, artists: Object.keys(st.artists).length, of: st.of, building: Object.keys(st.artists).length < st.of,
    played, playedCount: played.length, records: x.collection.length, deep: deep.slice(0, 80), missing: missing.slice(0, 400), rotationAt: rot?.at || null };
}
// what a record costs on Discogs right now: its main release (or the best match), for the lists above
async function price({ artist, title, rid } = {}) {
  const d = await D(); let id = +rid || null;
  if (!id) { const r = await d.search({ artist, release_title: strip(title), format: 'Vinyl' }); id = r[0]?.rid || null; if (!id) return { none: true }; }
  const s = await d.stats(id); const rel = await d.release(id).catch(() => null);
  return { rid: id, lowest: s.lowest, curr: s.curr, forSale: s.forSale, title: rel?.title || title, artist: rel?.artist || artist, year: rel?.year || null, formats: rel?.formats || [] };
}

// ---- Wantlist: top prices, the marketplace, the booth ----
const TOP = /top price:\s*(?:[A-Z]{0,3}\$)?\s*(\d+(?:[.,]\d{1,2})?)/i;
const topOf = w => { const m = TOP.exec(w.wantNotes || ''); return m ? +m[1].replace(',', '.') : null; };
async function wants() {
  const d = await D(), x = d.discogsData(); if (!x) return { pending: true, list: [] };
  const out = [];
  for (const w of x.wants) { const c = d.releaseCached(w.rid), s = (await ST()).getKv('dgs:' + w.rid);
    out.push({ ...brief(w), top: topOf(w), notes: w.wantNotes || '', lowest: s?.lowest ?? c?.lowest ?? null, forSale: s?.forSale ?? c?.forSale ?? null, checked: s?.at || null, curr: s?.curr || c?.curr || d.CURR(), videos: (c?.videos || []).length, have: c?.have ?? null, want: c?.want ?? null }); }
  return { curr: d.CURR(), list: out };
}
async function setTop({ rid, top }) {
  const d = await D(), x = d.discogsData(), w = x && x.wants.find(r => r.rid === +rid); if (!w) return { error: 'Not on your wantlist' };
  const base = String(w.wantNotes || '').replace(TOP, '').replace(/\n{2,}/g, '\n').trim(), n = +top;
  const notes = n > 0 ? (base ? base + '\n' : '') + `Top price: ${Math.round(n * 100) / 100}` : base;
  await d.wantNotes(w.rid, notes);
  if (n > 0) { try { await d.stats(w.rid, { fresh: true }); } catch {} }
  return { ok: true, top: n > 0 ? n : null };
}
async function priceStep() {
  const d = await D(), x = d.discogsData(); if (!x) return { again: 30 * 60e3 };
  const watched = x.wants.filter(w => topOf(w)); if (!watched.length) return { done: true, note: 'No top prices set' };
  const sent = await kv('dgWatchSent', {}); let under = 0;
  for (const w of watched) {
    let s; try { s = await d.stats(w.rid); } catch { continue; }
    const top = topOf(w); if (s.lowest == null || s.lowest > top) continue; under++;
    const k = String(w.rid), prev = sent[k];
    if (prev && Date.now() - prev.at < 7 * 864e5 && prev.price <= s.lowest) continue;   // told you already this week, and it's not lower
    sent[k] = { at: Date.now(), price: s.lowest };
    try { await require('./push').pushAll({ title: 'A record you want is under your price', body: `${w.artist} – ${w.title}: ${s.curr} ${s.lowest.toFixed(2)} (your top ${top}), ${s.forSale} for sale`, tag: 'dg-' + w.rid, url: '/#view-records' }); } catch {}
  }
  await setKv('dgWatchSent', sent);
  return { done: true, note: `${watched.length} prices watched, ${under} under your top price` };
}
async function booth({ rid }) {
  const d = await D(); const r = await d.release(+rid);
  return { rid: r.rid, artist: r.artist, title: r.title, year: r.year, cover: r.cover, tracks: r.tracks, videos: r.videos, lowest: r.lowest, forSale: r.forSale, curr: r.curr };
}

// ---- Collector ----
async function collector() {
  const d = await D(), x = d.discogsData(); if (!x) return { pending: true };
  const { norm } = await X();
  // labels you have 3+ records on, and what you're missing from their run (in the years you collect them)
  const byLabel = new Map(); for (const r of x.collection) if (r.labelId && !/^not on label|^none$/i.test(r.label || '')) { const l = byLabel.get(r.labelId) || { id: r.labelId, name: r.label, recs: [] }; l.recs.push(r); byLabel.set(r.labelId, l); }
  const runs = [];
  for (const l of [...byLabel.values()].filter(l => l.recs.length >= 3).sort((a, b) => b.recs.length - a.recs.length).slice(0, 8)) {
    const c = (await ST()).getKv('dgl:' + l.id); const years = l.recs.map(r => r.year).filter(Boolean), lo = Math.min(...years) - 1, hi = Math.max(...years) + 1;
    const own = new Set(l.recs.map(r => SK.songKey(String(r.artist).split(/,\s*/)[0], strip(r.title))));
    const seen = new Set(), missing = [];
    for (const m of c?.list || []) {
      if (!/LP|Album|Vinyl|12"/i.test(m.format) || (m.year && (m.year < lo || m.year > hi))) continue;
      const k = SK.songKey(m.artist, strip(m.title)); if (own.has(k) || seen.has(k) || /^various/i.test(m.artist)) continue; seen.add(k); missing.push(m);
    }
    runs.push({ id: l.id, name: l.name, own: l.recs.length, years: years.length ? [lo + 1, hi - 1] : null, ready: !!c, missing: missing.slice(0, 40), missingCount: missing.length });
  }
  // rarest and most valuable, from the release details
  const det = await Promise.all(x.collection.map(withRel));
  const rare = det.filter(r => r.have != null && r.have > 0).map(r => ({ ...r, score: (r.want || 0) / r.have })).sort((a, b) => b.score - a.score || a.have - b.have).slice(0, 12);
  const valuable = det.filter(r => r.lowest != null).sort((a, b) => b.lowest - a.lowest).slice(0, 12);
  // reissues you own whose first pressing is older (from the master's versions, filled in the background)
  const pressings = [];
  for (const r of x.collection) {
    if (!r.master) continue; const v = (await ST()).getKv('dgv:' + r.master); if (!v) continue;
    const vinyl = v.list.filter(p => p.year && /Vinyl|LP/i.test((p.major || []).join(' ') + ' ' + p.format));
    const first = vinyl.slice().sort((a, b) => a.year - b.year)[0]; if (!first || first.rid === r.rid) continue;
    const mine = v.list.find(p => p.rid === r.rid); const myYear = mine?.year || r.year;
    if (myYear && first.year && myYear - first.year >= 3) pressings.push({ ...brief(r), myYear, first: { rid: first.rid, year: first.year, label: first.label, catno: first.catno, country: first.country, have: first.have, want: first.want, thumb: first.thumb } });
  }
  pressings.sort((a, b) => (b.myYear - b.first.year) - (a.myYear - a.first.year));
  return { runs, rare, valuable, pressings: pressings.slice(0, 40), curr: d.CURR() };
}
// filling in label runs and masters' versions, a little at a time
async function collectorStep() {
  const d = await D(), x = d.discogsData(); if (!x) return { again: 30 * 60e3 };
  const S = await ST(); let n = 0;
  const counts = new Map(); for (const r of x.collection) if (r.labelId) counts.set(r.labelId, (counts.get(r.labelId) || 0) + 1);
  for (const [id, c] of [...counts].sort((a, b) => b[1] - a[1]).slice(0, 8)) { if (c < 3) break; const k = S.getKv('dgl:' + id); if (!k || Date.now() - k.at > 30 * 864e5) { await d.labelReleases(id); if (++n >= 2) return { again: 5000 }; } }
  const masters = [...new Set(x.collection.map(r => r.master).filter(Boolean))];
  for (const m of masters) { const v = S.getKv('dgv:' + m); if (!v || Date.now() - v.at > 30 * 864e5) { await d.versions(m); if (++n >= 6) return { again: 5000 }; } }
  return { done: true, note: `Label runs and pressings for ${masters.length} records` };
}
// your year in records
async function year({ y } = {}) {
  const d = await D(), x = d.discogsData(); if (!x) return { pending: true };
  const Y = +y || new Date().getFullYear(), nf = d.notesFields();
  const added = x.collection.filter(r => yearOf(r.added) === Y).sort((a, b) => String(a.added).localeCompare(String(b.added)));
  const det = await Promise.all(added.map(withRel));
  const pulled = await kv('dgPulled', {});
  const plays = det.map(r => ({ ...r, pulls: ((pulled[r.rid] || {}).log || []).filter(t => yearOf(t) === Y).length })).filter(r => r.pulls).sort((a, b) => b.pulls - a.pulls);
  const allPulls = x.collection.map(r => ({ r, n: ((pulled[r.rid] || {}).log || []).filter(t => yearOf(t) === Y).length })).filter(o => o.n).sort((a, b) => b.n - a.n);
  const paid = r => (nf.paid && r.notes ? (await_money(r.notes[nf.paid.id])) : null);
  const deals = det.map(r => ({ ...r, paid: paid(r) })).filter(r => r.paid != null && r.lowest != null && r.paid < r.lowest).sort((a, b) => (b.lowest - b.paid) - (a.lowest - a.paid));
  const radio = await kv('dgRadio', null); const { norm } = await X();
  const kexp = det.map(r => ({ ...r, plays: Math.max(0, ...String(r.artist).split(/,\s*/).flatMap(a => (radio?.artists[norm(a)]?.albums || []).filter(al => norm(strip(al.album)) === norm(strip(r.title))).map(al => al.n))) })).filter(r => r.plays > 0).sort((a, b) => b.plays - a.plays);
  const years = [...new Set(x.collection.map(r => yearOf(r.added)).filter(Boolean))].sort((a, b) => b - a);
  return { year: Y, years, count: added.length, first: det[0] || null, latest: det[det.length - 1] || null,
    valuable: det.filter(r => r.lowest != null).sort((a, b) => b.lowest - a.lowest)[0] || null, deal: deals[0] || null,
    mostPulled: allPulls[0] ? { ...(await withRel(allPulls[0].r)), pulls: allPulls[0].n } : null, pulls: allPulls.reduce((s, o) => s + o.n, 0),
    kexp: kexp[0] || null, rarest: det.filter(r => r.have).sort((a, b) => a.have - b.have)[0] || null, curr: d.CURR(), newOnes: plays.length };
}
const await_money = v => { if (v == null || v === '') return null; const n = +String(v).replace(/[^\d.,]/g, '').replace(',', '.'); return Number.isFinite(n) && n > 0 ? n : null; };

// ---- Record store: look it up, then add it ----
async function lookup({ barcode, q, sticker } = {}) {
  const d = await D(); if (!d.discogsOn()) return { off: true };
  const code = String(barcode || '').replace(/[^\dA-Za-z-]/g, ''), text = String(q || '').trim();
  if (!code && !text) return { error: 'Type a barcode, catalogue number or name' };
  let res = code ? await d.search({ barcode: code }) : [];
  // a UPC-A (12 digits) and the same barcode read as EAN-13 (a 0 in front) are one barcode: try the other spelling
  if (!res.length && /^\d{12}$/.test(code)) res = await d.search({ barcode: '0' + code });
  if (!res.length && /^0\d{12}$/.test(code)) res = await d.search({ barcode: code.slice(1) });
  if (!res.length && text) res = await d.search({ q: text });
  if (!res.length && code) res = await d.search({ catno: code });
  const x = d.discogsData(), ix = d.discogsIndex(), { norm } = await X();
  const radio = await kv('dgRadio', null);
  const out = [];
  for (const [i, r] of res.slice(0, 8).entries()) {
    const [artist, ...rest] = String(r.title).split(' - '), title = rest.join(' - ') || r.title, a = artist.replace(/\s*\(\d+\)$/, '').replace(/\*$/, '');
    const k = SK.songKey(a, strip(title));
    const ownRid = x && x.collection.find(c => c.rid === r.rid);
    let plays = 0; for (const al of radio?.artists[norm(a)]?.albums || []) if (norm(strip(al.album)) === norm(strip(title))) plays = Math.max(plays, al.n);
    if (!plays && i < 3 && K().isOn()) { try { const row = (await K().query(`SELECT COUNT(*) AS n FROM kexp_plays WHERE artist = ? COLLATE NOCASE AND album = ? COLLATE NOCASE`, [a, strip(title)]))[0]; plays = row?.n || 0; } catch {} }
    let s = null; if (i < 3) try { s = await d.stats(r.rid); } catch {}
    out.push({ ...r, artist: a, title, ownThis: !!ownRid, ownIt: ix.own.has(k), wantIt: ix.want.has(k), kexpPlays: plays, lowest: s?.lowest ?? null, forSale: s?.forSale ?? null, curr: s?.curr || d.CURR(), verdict: verdict(+sticker, s?.lowest) });
  }
  return { results: out, curr: d.CURR() };
}
// a calm word on the sticker price against the cheapest copy on Discogs (before shipping)
function verdict(sticker, lowest) {
  if (!(sticker > 0) || lowest == null) return null;
  if (sticker <= lowest * 0.8) return { kind: 'find', text: 'A good find: under the cheapest copy on Discogs' };
  if (sticker <= lowest * 1.25) return { kind: 'fair', text: 'A fair price: about what Discogs has it for' };
  return { kind: 'more', text: 'Discogs has it for less (before shipping)' };
}
async function add({ rid, paid, found, folder } = {}) {
  const d = await D(); if (!+rid) return { error: 'Which record?' };
  const r = await d.addToCollection(+rid, { folder: +folder || 1 });
  const nf = d.notesFields(), saved = [];
  if (r.iid && paid && nf.paid) { await d.setNote(r.rid, r.iid, r.folder, nf.paid.id, String(paid)); saved.push('paid'); }
  if (r.iid && found && nf.found) { await d.setNote(r.rid, r.iid, r.folder, nf.found.id, String(found)); saved.push('found'); }
  return { ...r, saved, missingFields: [!nf.paid && paid ? 'Paid' : null, !nf.found && found ? 'Found at' : null].filter(Boolean) };
}
async function note(b = {}) {
  const d = await D(), x = d.discogsData(), r = x && findInstance(x, b), nf = d.notesFields(); if (!r || !r.iid) return { error: 'Not in your collection' };
  const f = b.field === 'paid' ? nf.paid : b.field === 'found' ? nf.found : null; if (!f) return { error: 'Make the field on discogs.com first' };
  await d.setNote(r.rid, r.iid, r.folder, f.id, String(b.value || '')); return { ok: true };
}

// all the background work at once, when you ask (Check now) and for the tests
async function build() {
  const d = await D(); if (!d.discogsOn()) return { off: true };
  await d.discogsSync();
  for (let i = 0; i < 40; i++) { const r = await d.enrichStep(10); if (!r.left) break; }
  for (let i = 0; i < 200; i++) { const r = await radioStep(); if (!r || !r.again) break; }
  for (let i = 0; i < 50; i++) { const r = await collectorStep(); if (!r || !r.again) break; }
  const p = await priceStep();
  return { ok: true, prices: p && p.note };
}
// ---- background work (music side's scheduler; all quiet) ----
if (!process.env.CI || process.env.RECORDS_JOBS) {
  const on = () => !!process.env.DISCOGS_TOKEN;
  sched.add('records-details', async () => { if (!on()) return undefined; const r = await (await D()).enrichStep(8); return r.left ? { again: +process.env.RECORDS_STEP_MS || 15000 } : { done: true, note: `Discogs details for ${r.total} records` }; },
    { label: 'Your records: release details from Discogs', quiet: true, every: 24 * 3600e3, first: 5 * 60e3, retry: 3600e3 });
  sched.add('records-radio', async () => (on() ? radioStep() : undefined), { label: 'Your records: KEXP and your shelf', quiet: true, every: 24 * 3600e3, first: 8 * 60e3, retry: 3600e3 });
  sched.add('records-prices', async () => (on() ? priceStep() : undefined), { label: 'Your records: wantlist prices', quiet: true, every: 6 * 3600e3, first: 15 * 60e3, retry: 3600e3 });
  sched.add('records-collector', async () => (on() ? collectorStep() : undefined), { label: 'Your records: label runs and pressings', quiet: true, every: 24 * 3600e3, first: 20 * 60e3, retry: 3600e3 });
}

// ---- On the turntable (2026-12-05, backlog 29): scan or pick a record, say which side you played, and its songs are
// logged as listens (and sent to ListenBrainz and Koito when they're set up), timed back from now by the songs' lengths.
// The spins are kept (kv dgSpins, the last 500) for "Recent spins" and how many times each record has been on.
async function spin({ rid, side = '', positions = null } = {}) {
  const d = await D(); if (!d.discogsOn()) return { off: true };
  if (!+rid) return { error: 'Which record?' };
  let r = await d.release(+rid); if (!r.tl) r = await d.release(+rid, { fresh: true });
  const tl = r.tl || [], sideOf = p => (String(p).match(/^([A-Z])/i) || [])[1]?.toUpperCase() || '';
  const pick = Array.isArray(positions) && positions.length ? tl.filter(t => positions.includes(t.pos)) : side ? tl.filter(t => sideOf(t.pos) === String(side).toUpperCase()) : tl;
  if (!pick.length) return { error: 'No songs on that side' };
  const radar = require('./radar'), main = String(r.artist || '').split(', ')[0];
  let end = Math.floor(Date.now() / 1000);
  // last song ends now; each before it ends when the next one starts
  const timed = pick.slice().reverse().map(t => { const secs = t.secs || 210, x = { ...t, end: end, secs }; end -= secs; return x; }).reverse();
  for (const t of timed) await radar.listen({ kind: 'vinyl', artist: t.artist || main, title: t.title, secs: t.secs, ts: t.end, station: r.title });
  const all = await kv('dgSpins', []);
  all.unshift({ at: Date.now(), rid: +rid, artist: r.artist, title: r.title, year: r.year || null, cover: r.cover || null, side: positions && positions.length ? null : side || null, songs: timed.length, mins: Math.round(timed.reduce((m, t) => m + t.secs, 0) / 60) });
  await setKv('dgSpins', all.slice(0, 500));
  return { ok: true, songs: timed.length, sent: !!(process.env.LISTENBRAINZ_TOKEN || (process.env.KOITO_URL && process.env.KOITO_TOKEN)) };
}
async function spins() {
  const all = await kv('dgSpins', []), by = new Map();
  for (const s of all) { const x = by.get(s.rid) || { rid: s.rid, artist: s.artist, title: s.title, cover: s.cover, n: 0, last: s.at }; by.set(s.rid, x); x.n++; }
  return { recent: all.slice(0, 30), most: [...by.values()].sort((a, b) => b.n - a.n || b.last - a.last).slice(0, 12) };
}
async function sides({ rid } = {}) {
  const d = await D(); if (!d.discogsOn()) return { off: true };
  let r = await d.release(+rid); if (!r.tl) r = await d.release(+rid, { fresh: true });
  return { rid: +rid, artist: r.artist, title: r.title, year: r.year, cover: r.cover, tracks: r.tl || [] };
}
// Records worth hunting (user, 2026-12-09, "all of them"): records the critics, the vinyl buyers and KEXP agree on,
// that aren't on your shelf: this year's albums on 2+ year-end lists, the UK Official Vinyl Albums Chart of the last
// 8 weeks, and KEXP's most-played albums of the last 90 days. Each with why it's here, and the Discogs price when it's
// on your wantlist. Nothing invented: every reason is a count from saved data.
async function hunting() {
  const SK = require('../lib/songkey'), path = require('path'), fs = require('fs'), DATA = process.env.DATA_DIR || path.join(__dirname, '..', '..', 'data');
  const ro = (f, fn) => { const file = path.join(DATA, f); if (!fs.existsSync(file)) return []; const { DatabaseSync } = require('node:sqlite'); const db = new DatabaseSync(file, { readOnly: true }); try { return fn(db); } catch { return []; } finally { db.close(); } };
  const m = new Map(), get = (artist, title) => { const k = SK.songKey(String(artist).split(/,\s*|\s+&\s+/)[0], title); let x = m.get(k); if (!x) m.set(k, x = { k, artist, title, lists: 0, best: null, vinyl: null, kexp: 0 }); return x; };
  const y = new Date().getUTCMonth() >= 5 ? new Date().getUTCFullYear() : new Date().getUTCFullYear() - 1;
  for (const r of ro('yearlists.db', db => db.prepare(`SELECT MIN(e.artist) AS artist, MIN(e.title) AS title, COUNT(DISTINCT CASE WHEN p.site = 'megalist' THEN substr(p.url, instr(p.url, '&list=') + 6) ELSE p.site END) AS sites, MIN(COALESCE(e.pos, 999)) AS best FROM yl_entries e JOIN yl_pages p ON p.url = e.url
      WHERE p.status = 'read' AND p.year = ? AND e.kind = 'albums' AND p.site != 'albumoftheyear.org' GROUP BY e.k HAVING sites >= 2`).all(y))) { const x = get(r.artist, r.title); x.lists = r.sites; x.best = r.best < 999 ? r.best : null; }
  const since = new Date(Date.now() - 56 * 864e5).toISOString().slice(0, 10);
  for (const r of ro('charts.db', db => db.prepare("SELECT MIN(artist) AS artist, MIN(title) AS title, MIN(pos) AS peak, COUNT(*) AS weeks FROM ch_entries WHERE chart = 'uk_vinyl_albums' AND week >= ? GROUP BY k").all(since))) { const x = get(r.artist, r.title); x.vinyl = { peak: r.peak, weeks: r.weeks }; }
  try { for (const r of require('./kexp-log').open().prepare("SELECT MIN(artist) AS artist, MIN(album) AS album, COUNT(*) AS n FROM kexp_plays WHERE airdate >= ? AND album IS NOT NULL AND album != '' AND artist NOT LIKE 'Various%' GROUP BY artist COLLATE NOCASE, album COLLATE NOCASE HAVING n >= 8").all(Math.floor(Date.now() / 1000) - 90 * 86400)) get(r.artist, r.album).kexp = r.n; } catch {}
  const d = await D(), x = d.discogsData(), mine = new Set(), wanted = new Map();
  const key = r => SK.songKey(String(r.artist).split(/,\s*|\s+&\s+/)[0], String(r.title).replace(/\s*\((deluxe|expanded|remaster(ed)?|\d+(th|st|nd|rd) anniversary)[^)]*\)\s*$/i, ''));
  if (x) { for (const r of x.collection) mine.add(key(r)); for (const w of x.wants) { const c = d.releaseCached(w.rid), st = (await ST()).getKv('dgs:' + w.rid); wanted.set(key(w), { rid: w.rid, lowest: st?.lowest ?? c?.lowest ?? null, curr: st?.curr || c?.curr || d.CURR() }); } }
  const list = [...m.values()].filter(r => !mine.has(r.k)).map(r => ({ ...r, score: r.lists * 3 + (r.vinyl ? 4 + r.vinyl.weeks : 0) + Math.min(10, r.kexp / 5) + ((r.lists ? 1 : 0) + (r.vinyl ? 1 : 0) + (r.kexp ? 1 : 0) - 1) * 6, want: wanted.get(r.k) || null }))
    .sort((a, b) => b.score - a.score).slice(0, 60);
  return { year: y, list, shelf: !!x };
}
module.exports = { hunting, spin, spins, sides, build, overview, shelf, pull, pulledIt, rate, move, newCrate, crateMix, radio, radioStep, price, wants, setTop, priceStep, booth, collector, collectorStep, year, lookup, add, note, verdict };
