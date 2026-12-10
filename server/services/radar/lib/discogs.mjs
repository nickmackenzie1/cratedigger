// Your Discogs records (user, 2026-11-18): your collection and wantlist, copied every few hours so Radar can say
// "you own this", learn from what you own and want, and keep Want to hear and the wantlist in step.
// Needs DISCOGS_TOKEN (discogs.com → Settings → Developers → Generate token) in .env. Kept in radar's kv as "discogs".
// 2026-11-30 (user: "all of them"): the Your records page builds on this. Every request now goes through one queue
// (Discogs allows 60 a minute; we keep to about one a second, slower when it says we're close), the copy keeps each
// record's instance, folder, rating and notes fields, the folders (crates) and the collection's value each day, and
// a cache of release details (have/want counts, lowest price in CAD, videos, labels) fills in slowly in the background.
import { getKv, setKv } from "./store.mjs";
import { norm } from "./extract.mjs";
import { createRequire } from "node:module";
// the app's one song matcher (public/songkey.js, also used by the browser), 2026-12-01
const SK = createRequire(import.meta.url)("../../../../public/songkey.js");

const API = () => (process.env.DISCOGS_API || "https://api.discogs.com").replace(/\/$/, "");
const TOKEN = () => String(process.env.DISCOGS_TOKEN || "").trim();
export const discogsOn = () => !!TOKEN();
export const CURR = () => (process.env.DISCOGS_CURRENCY || "CAD").toUpperCase();
const UA = "CrateDigger/1 (self-hosted music app; personal use)";
const wait = (ms) => new Promise((r) => setTimeout(r, ms).unref?.());

// ---- one request at a time, about one a second ----
const GAP = () => (process.env.DISCOGS_GAP_MS != null ? +process.env.DISCOGS_GAP_MS : 1100);
let chain = Promise.resolve(), lastAt = 0, slowUntil = 0;
function call(path, opts = {}) {
  const run = chain.then(async () => {
    const gap = Date.now() < slowUntil ? Math.max(GAP(), 3000) : GAP();
    const w = lastAt + gap - Date.now(); if (w > 0) await wait(w);
    lastAt = Date.now();
    return send(path, opts);
  });
  chain = run.catch(() => {});
  return run;
}
async function send(path, { method = "GET", body = null } = {}, tries = 0) {
  const headers = { Authorization: `Discogs token=${TOKEN()}`, "User-Agent": UA, Accept: "application/json" };
  if (body) headers["Content-Type"] = "application/json";
  const r = await fetch(API() + path, { method, headers, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(15000) });
  const lh = r.headers.get("x-discogs-ratelimit-remaining"), left = lh == null || lh === "" ? NaN : +lh;
  if (Number.isFinite(left) && left < 5) slowUntil = Date.now() + 60e3;   // close to the minute's allowance: ease off
  if (r.status === 429 && tries < 1) { await wait(+process.env.DISCOGS_WAIT_MS || 30000); return send(path, { method, body }, tries + 1); }
  if (!r.ok && r.status !== 204) { const e = new Error("Discogs: HTTP " + r.status); e.status = r.status; throw e; }
  return r.status === 204 ? {} : r.json().catch(() => ({}));
}
// the account the token belongs to
async function user() {
  const k = getKv("discogsUser"); if (k && k.token === TOKEN().slice(-6)) return k.name;
  const j = await call("/oauth/identity"); if (!j.username) throw new Error("Discogs didn't say whose token this is");
  setKv("discogsUser", { name: j.username, token: TOKEN().slice(-6) }); return j.username;
}
const U = async () => `/users/${encodeURIComponent(await user())}`;
const cleanArtist = (a) => String(a.name).replace(/\s*\(\d+\)$/, "");
const item = (r) => { const b = r.basic_information || {};
  const notes = {}; for (const n of Array.isArray(r.notes) ? r.notes : []) if (n && n.field_id != null) notes[n.field_id] = n.value;
  return { rid: b.id || r.id, master: b.master_id || null, artist: (b.artists || []).map(cleanArtist).join(", ") || "Unknown", title: b.title || "",
    year: b.year || null, format: (b.formats || []).map((f) => f.name).filter(Boolean).slice(0, 2).join(", ") || null,
    desc: [...new Set((b.formats || []).flatMap((f) => f.descriptions || []))].slice(0, 4),
    label: (b.labels || [])[0]?.name || null, labelId: (b.labels || [])[0]?.id || null, catno: (b.labels || [])[0]?.catno || null,
    cover: b.cover_image || b.thumb || null, thumb: b.thumb || null, genres: [...(b.genres || []), ...(b.styles || [])].slice(0, 4), added: r.date_added || null,
    iid: r.instance_id || null, folder: r.folder_id ?? null, rating: r.rating || 0, notes: Array.isArray(r.notes) ? notes : undefined, wantNotes: typeof r.notes === "string" ? r.notes : undefined }; };
async function allPages(path, key) {
  const out = []; let page = 1, pages = 1;
  do { const j = await call(`${path}${path.includes("?") ? "&" : "?"}page=${page}&per_page=100`); pages = (j.pagination && j.pagination.pages) || 1; out.push(...(j[key] || []).map(item)); page++; } while (page <= pages && page <= 60);
  return out;
}
// "$1,234.56" / "CA$1,234.56" / "€12,50" → 1234.56
export const money = (s) => { if (s == null) return null; if (typeof s === "number") return s; const t = String(s).replace(/[^\d.,]/g, ""); if (!t) return null;
  const n = /,\d{2}$/.test(t) && !/\.\d{2}$/.test(t) ? t.replace(/\./g, "").replace(",", ".") : t.replace(/,/g, ""); return Number.isFinite(+n) ? +n : null; };

// copy the collection and wantlist, the folders and notes fields, and today's value
export async function discogsSync() {
  if (!discogsOn()) return { off: true };
  const name = await user(), u = await U();
  const collection = await allPages(`${u}/collection/folders/0/releases?sort=added&sort_order=desc`, "releases");
  const wants = await allPages(`${u}/wants`, "wants");
  let folders = [], fields = [];
  try { folders = ((await call(`${u}/collection/folders`)).folders || []).map((f) => ({ id: f.id, name: f.name, count: f.count })); } catch {}
  try { fields = ((await call(`${u}/collection/fields`)).fields || []).map((f) => ({ id: f.id, name: f.name, type: f.type, options: f.options || null, public: !!f.public })); } catch {}
  const d = { at: Date.now(), user: name, collection, wants, folders, fields };
  setKv("discogs", d); IX = { at: -1 };
  await valueSnapshot().catch(() => {});
  return { user: name, records: collection.length, wants: wants.length };
}
export const discogsData = () => getKv("discogs") || null;

// ---- the collection's value, once a day (Discogs works it out from sales; in your account's currency) ----
export async function valueSnapshot() {
  const v = await call(`${await U()}/collection/value`);
  const day = new Date().toISOString().slice(0, 10), d = discogsData();
  const row = { day, min: money(v.minimum), med: money(v.median), max: money(v.maximum), n: d ? d.collection.length : null, shown: v.median || null };
  if (row.med == null) return null;
  const h = (getKv("discogsValue") || []).filter((x) => x.day !== day); h.push(row); h.sort((a, b) => a.day.localeCompare(b.day));
  setKv("discogsValue", h.slice(-1500)); return row;
}
export const valueHistory = () => getKv("discogsValue") || [];

// ---- release details, cached (kv "dgr:<id>"): have/want, rating, lowest price, videos, labels, tracks ----
const REL_DAYS = 21;
export const releaseCached = (rid) => getKv("dgr:" + rid);
export async function release(rid, { fresh = false } = {}) {
  const c = releaseCached(rid); if (c && !fresh && Date.now() - c.at < REL_DAYS * 864e5) return c;
  const j = await call(`/releases/${+rid}?curr_abbr=${CURR()}`);
  const r = { rid: +rid, at: Date.now(), master: j.master_id || null, title: j.title || "", artist: (j.artists || []).map(cleanArtist).join(", "), year: j.year || null, country: j.country || null,
    have: j.community?.have ?? null, want: j.community?.want ?? null, rating: j.community?.rating?.average ?? null, votes: j.community?.rating?.count ?? null,
    lowest: j.lowest_price ?? null, forSale: j.num_for_sale ?? null, curr: CURR(),
    labels: (j.labels || []).map((l) => ({ id: l.id, name: l.name, catno: l.catno })), formats: (j.formats || []).map((f) => [f.name, ...(f.descriptions || [])].join(", ")),
    videos: (j.videos || []).filter((v) => /youtube\.com|youtu\.be/.test(v.uri || "")).map((v) => ({ uri: v.uri, title: v.title, secs: v.duration || null })).slice(0, 12),
    tracks: (j.tracklist || []).filter((t) => t.type_ !== "heading").map((t) => t.title).slice(0, 40), cover: j.images?.[0]?.uri || null,
    // with sides and lengths, for logging a spin (2026-12-05): "A1", "B3"…; "3:45" → seconds
    tl: (j.tracklist || []).filter((t) => t.type_ !== "heading" && t.title).slice(0, 60).map((t) => ({ pos: t.position || "", title: t.title,
      artist: (t.artists || []).map(cleanArtist).join(", ") || null, secs: (/^(\d+):(\d\d)$/.exec(t.duration || "") || []).slice(1).reduce((m, x, i) => m + (i ? +x : +x * 60), 0) || null })) };
  setKv("dgr:" + rid, r); return r;
}
// marketplace numbers for one release right now (kv "dgs:<id>", kept 20 hours)
export async function stats(rid, { fresh = false } = {}) {
  const c = getKv("dgs:" + rid); if (c && !fresh && Date.now() - c.at < 20 * 3600e3) return c;
  const j = await call(`/marketplace/stats/${+rid}?curr_abbr=${CURR()}`);
  const s = { rid: +rid, at: Date.now(), lowest: j.lowest_price ? money(j.lowest_price.value) : null, curr: j.lowest_price?.currency || CURR(), forSale: j.num_for_sale ?? null, blocked: !!j.blocked_from_sale };
  setKv("dgs:" + rid, s); return s;
}
// one step of filling in release details: wants first (the booth and prices need them), then the shelf, oldest first
export async function enrichStep(n = 8) {
  const d = discogsData(); if (!d) return { done: true };
  const ids = [...new Set([...d.wants, ...d.collection].map((r) => r.rid))];
  const stale = ids.filter((id) => { const c = releaseCached(id); return !c || Date.now() - c.at > REL_DAYS * 864e5; });
  for (const id of stale.slice(0, n)) { try { await release(id, { fresh: true }); } catch (e) { if (e.status === 404) setKv("dgr:" + id, { rid: id, at: Date.now(), gone: true }); else throw e; } }
  return { left: Math.max(0, stale.length - n), total: ids.length };
}

// ---- lookups ----
export async function master(id) { const k = "dgm:" + id, c = getKv(k); if (c && Date.now() - c.at < 30 * 864e5) return c;
  const j = await call(`/masters/${+id}`); const m = { id: +id, at: Date.now(), main: j.main_release || null, title: j.title || "", year: j.year || null, artist: (j.artists || []).map(cleanArtist).join(", ") };
  setKv(k, m); return m; }
export async function versions(masterId) { const k = "dgv:" + masterId, c = getKv(k); if (c && Date.now() - c.at < 14 * 864e5) return c;
  const j = await call(`/masters/${+masterId}/versions?per_page=100&sort=released&sort_order=asc`);
  const v = { id: +masterId, at: Date.now(), list: (j.versions || []).map((x) => ({ rid: x.id, title: x.title, label: x.label, catno: x.catno, country: x.country, year: +x.released || null, format: x.format || "", major: x.major_formats || [], have: x.stats?.community?.in_collection ?? null, want: x.stats?.community?.in_wantlist ?? null, thumb: x.thumb || null })) };
  setKv(k, v); return v; }
export async function labelReleases(labelId) { const k = "dgl:" + labelId, c = getKv(k); if (c && Date.now() - c.at < 30 * 864e5) return c;
  const info = await call(`/labels/${+labelId}`); const out = []; let page = 1, pages = 1;
  do { const j = await call(`/labels/${+labelId}/releases?per_page=100&page=${page}`); pages = Math.min(j.pagination?.pages || 1, 5); out.push(...(j.releases || []).map((x) => ({ rid: x.id, artist: String(x.artist || "").replace(/\s*\(\d+\)$/, ""), title: x.title, year: x.year || null, catno: x.catno || "", format: x.format || "", thumb: x.thumb || null }))); page++; } while (page <= pages);
  const v = { id: +labelId, at: Date.now(), name: info.name || "", list: out }; setKv(k, v); return v; }
export async function search(q = {}) {
  const p = new URLSearchParams({ type: "release", per_page: "12" });
  for (const k of ["q", "barcode", "artist", "release_title", "catno", "format"]) if (q[k]) p.set(k, String(q[k]));
  const j = await call(`/database/search?${p}`);
  return (j.results || []).map((x) => ({ rid: x.id, master: x.master_id || null, title: x.title, year: +x.year || null, country: x.country || null, format: (x.format || []).join(", "), label: (x.label || [])[0] || null, catno: x.catno || null, thumb: x.thumb || null, cover: x.cover_image || null, have: x.community?.have ?? null, want: x.community?.want ?? null, barcode: (x.barcode || []).slice(0, 2) }));
}

// ---- changes you make (each also updates our copy, so the page doesn't wait for the next sync) ----
const keep = (fn) => { const d = discogsData(); if (d) { fn(d); setKv("discogs", { ...d }); IX = { at: -1 }; } };
const fieldByName = (re) => (discogsData()?.fields || []).find((f) => re.test(f.name));
export const notesFields = () => ({ paid: fieldByName(/^(paid|price paid|cost)$/i) || null, found: fieldByName(/^(found( at)?|where( found| bought)?|bought at|source)$/i) || null });
export async function addToCollection(rid, { folder = 1 } = {}) {
  const j = await call(`${await U()}/collection/folders/${+folder || 1}/releases/${+rid}`, { method: "POST" });
  const r = await release(rid).catch(() => null);
  keep((d) => d.collection.unshift({ rid: +rid, master: r?.master || null, artist: r?.artist || "", title: r?.title || "", year: r?.year || null, format: r?.formats?.[0]?.split(",")[0] || null, desc: [], label: r?.labels?.[0]?.name || null, labelId: r?.labels?.[0]?.id || null, catno: r?.labels?.[0]?.catno || null, cover: r?.cover || null, thumb: r?.cover || null, genres: [], added: new Date().toISOString(), iid: j.instance_id || null, folder: +folder || 1, rating: 0, notes: {} }));
  return { ok: true, rid: +rid, iid: j.instance_id || null, folder: +folder || 1 };
}
export async function setNote(rid, iid, folder, fieldId, value) {
  await call(`${await U()}/collection/folders/${+folder || 1}/releases/${+rid}/instances/${+iid}/fields/${+fieldId}?value=${encodeURIComponent(value)}`, { method: "POST", body: { value: String(value) } });
  keep((d) => { const r = d.collection.find((x) => x.iid === +iid); if (r) r.notes = { ...(r.notes || {}), [fieldId]: String(value) }; });
}
export async function rate(rid, iid, folder, rating) {
  await call(`${await U()}/collection/folders/${+folder || 1}/releases/${+rid}/instances/${+iid}`, { method: "POST", body: { rating: Math.max(0, Math.min(5, +rating || 0)) } });
  keep((d) => { const r = d.collection.find((x) => x.iid === +iid); if (r) r.rating = Math.max(0, Math.min(5, +rating || 0)); });
}
export async function move(rid, iid, from, to) {
  await call(`${await U()}/collection/folders/${+from || 1}/releases/${+rid}/instances/${+iid}`, { method: "POST", body: { folder_id: +to } });
  keep((d) => { const r = d.collection.find((x) => x.iid === +iid); if (r) r.folder = +to; for (const f of d.folders || []) { if (f.id === +from) f.count = Math.max(0, f.count - 1); if (f.id === +to) f.count++; } });
}
export async function newFolder(name) {
  const j = await call(`${await U()}/collection/folders`, { method: "POST", body: { name: String(name).slice(0, 60) } });
  keep((d) => { d.folders = [...(d.folders || []), { id: j.id, name: j.name || name, count: 0 }]; });
  return { id: j.id, name: j.name || name };
}
export async function wantNotes(rid, notes) {
  await call(`${await U()}/wants/${+rid}`, { method: "POST", body: { notes: String(notes).slice(0, 500) } });
  keep((d) => { const w = d.wants.find((x) => x.rid === +rid); if (w) w.wantNotes = String(notes); });
}

// quick lookups: artists you own, and artist|title pairs you own or want
let IX = { at: -1 };
export function discogsIndex() {
  const d = discogsData(); if (!d) return { artists: new Set(), own: new Set(), want: new Set(), wantArtists: new Set() };
  if (IX.at === d.at) return IX;
  const key = SK.songKey;
  const split = (a) => String(a).split(/,\s*/);
  IX = { at: d.at, artists: new Set(d.collection.flatMap((r) => split(r.artist).map(SK.artistKey))), wantArtists: new Set(d.wants.flatMap((r) => split(r.artist).map(SK.artistKey))),
    own: new Set(d.collection.flatMap((r) => split(r.artist).map((a) => key(a, r.title)))), want: new Set(d.wants.flatMap((r) => split(r.artist).map((a) => key(a, r.title)))), key };
  return IX;
}
// for the page: counts, the newest few, one pulled from the shelf, and an artist's records
export function discogsSummary({ artist } = {}) {
  if (!discogsOn()) return { off: true };
  const d = discogsData(); if (!d) return { on: true, pending: true };
  const ak = artist ? norm(artist) : null, mine = (r) => String(r.artist).split(/,\s*/).some((a) => norm(a) === ak);
  const day = Math.floor(Date.now() / 86400e3), pick = d.collection.length ? d.collection[(day * 2654435761 >>> 0) % d.collection.length] : null;
  return { on: true, user: d.user, at: d.at, records: d.collection.length, wants: d.wants.length, recent: d.collection.slice(0, 6), shelf: pick,
    ...(ak ? { own: d.collection.filter(mine), want: d.wants.filter(mine) } : {}) };
}
// add to (or take off) your wantlist: the best match for an artist and album, when you ask
// Want on vinyl (user, 2026-12-10: "i might want it digital and vinyl"): digital is Get (Downloads), vinyl is the
// wantlist. Of the record's vinyl pressings on Discogs, the one most people own (the easiest to find for sale); if
// none is on vinyl, the release Discogs names first, said so in the answer.
async function vinylOf(masterId) {
  const q = new URLSearchParams({ format: "Vinyl", per_page: "100" });
  const v = await call(`/masters/${masterId}/versions?${q}`).catch(() => null);
  const vs = ((v && v.versions) || []).filter((x) => /vinyl|\blp\b/i.test(String(x.format || "") + " " + (x.major_formats || []).join(" ")));
  vs.sort((a, b) => (+(b.stats?.community?.in_collection) || 0) - (+(a.stats?.community?.in_collection) || 0));
  return vs[0] || null;
}
export async function discogsWant({ artist, title, add = true, rid } = {}) {
  if (!discogsOn()) return { off: true };
  const u = await U();
  let id = +rid || null, vinyl = null, pressing = null;
  if (!id) {
    const q = new URLSearchParams({ artist: String(artist || ""), release_title: String(title || ""), type: "master", per_page: "5" });
    let j = await call(`/database/search?${q}`), hit = (j.results || [])[0];
    if (hit) { const v = add === false ? null : await vinylOf(hit.id); if (v) { id = v.id; vinyl = true; pressing = [v.format, v.country, v.released].filter(Boolean).join(", "); } }
    if (!id && hit && hit.main_release) id = hit.main_release;
    else if (!id && hit) { const m = await call(`/masters/${hit.id}`); id = m.main_release; }
    if (!id) { q.set("type", "release"); q.set("format", "Vinyl"); j = await call(`/database/search?${q}`); const r = (j.results || [])[0]; if (r) { id = r.id; vinyl = true; }
      else { q.delete("format"); j = await call(`/database/search?${q}`); id = (j.results || [])[0]?.id || null; } }
    if (!id) return { none: true };
    // taking it off: whichever of your wants matches the record
    if (add === false) { const d = discogsData(), w = d && d.wants.find((x) => SK.songKey(x.artist, x.title) === SK.songKey(artist, title)); if (w) id = w.rid; }
  }
  await call(`${u}/wants/${id}`, { method: add === false ? "DELETE" : "PUT" });
  // keep our copy in step without waiting for the next sync
  keep((d) => { d.wants = add === false ? d.wants.filter((w) => w.rid !== id) : d.wants.some((w) => w.rid === id) ? d.wants : [{ rid: id, artist: artist || "", title: title || "", added: new Date().toISOString() }, ...d.wants]; });
  return { ok: true, rid: id, added: add !== false, vinyl: add === false ? undefined : !!vinyl, pressing: pressing || undefined };
}
