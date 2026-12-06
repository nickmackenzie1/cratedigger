// One name per venue (2026-12-05, user picked AI idea 8): Ticketmaster, Bandsintown, Kingston Live, venue pages and
// setlist.fm each spell a place their own way ("Mansion, The", "The Mansion", "The Mansion - Kingston", "MANSION").
//  1. The rules: "X, The" → "The X", the city or region on the end taken off, capitals and spacing evened out. Names
//     that come out the same are one venue.
//  2. Ollama (or Claude), as plumbing: the names in one city that the rules left apart are asked about once, "which of
//     these are the same place?". A group is only kept if its names share a real word (not "the", "hall", "bar"…), so
//     two different places can't be joined on a guess. Each kept group is shown on AI corrections to undo.
// Kept in the radar store's kv: venueNames = { seen: {key: {name, city, n}}, alias: {key: {to, by, at, names}}, asked: {city: sig}, never: [key|key] }.
import { getKv, setKv } from "./store.mjs";

const CITY = (c) => String(c || "").toLowerCase().replace(/\s+area$/, "").split(",")[0].trim() || "?";
const words = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/&/g, " and ").match(/[a-z0-9]+/g) || [];
const COMMON = new Set(["the", "and", "of", "at", "in", "on", "a", "hall", "bar", "club", "room", "pub", "live", "music", "theatre", "theater", "centre", "center", "house", "tavern", "lounge", "venue", "cafe", "stage", "arena", "kingston", "toronto", "ottawa", "montreal", "ontario", "on"]);
// the rules' tidy display name, and its key
export function ruleName(name, city) {
  let n = String(name || "").replace(/\s+/g, " ").trim(); if (!n) return "";
  const m = /^(.+?),\s*(the|a|le|la|les)$/i.exec(n); if (m) n = m[2].replace(/^\w/, (c) => c.toUpperCase()) + " " + m[1];
  const c = CITY(city);
  if (c && c !== "?") { const cut = n.replace(new RegExp(`\\s*(?:[-–—,|@]|\\bin\\b)?\\s+${c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:\\s*,?\\s*[a-z]{2})?\\s*$`, "i"), ""); if (words(cut).some((w) => !COMMON.has(w))) n = cut; }
  if (c && c !== "?") n = n.replace(/\s*\(([^)]*)\)\s*$/, (x, inner) => (CITY(inner) === c ? "" : x));
  if (n === n.toUpperCase() && /[A-Z]{3}/.test(n)) n = n.toLowerCase().replace(/(^|[\s(\-/&])([a-z])/g, (x, a, b) => a + b.toUpperCase());
  return n.trim();
}
export const venueKey = (name, city) => CITY(city) + "|" + words(ruleName(name, city)).filter((w) => w !== "the").join(" ");
const load = () => { const v = getKv("venueNames", null) || {}; return { seen: v.seen || {}, alias: v.alias || {}, asked: v.asked || {}, never: v.never || [] }; };
// the name to show for a venue, and noted as seen (for the job)
export function tidyVenues(list, field = "venue", cityField = "city") {
  const S = load(); let changed = false;
  const out = list.map((e) => {
    const raw = e[field]; if (!raw) return e;
    const k = venueKey(raw, e[cityField]), shown = ruleName(raw, e[cityField]);
    const s = S.seen[k]; if (!s) { S.seen[k] = { name: shown, city: CITY(e[cityField]), n: 1 }; changed = true; } else if (s.n < 1e6) { s.n++; if (s.n % 50 === 1) changed = true; }
    const a = S.alias[k];
    return { ...e, [field]: a ? a.to : (s && s.name) || shown };
  });
  if (changed) setKv("venueNames", S);
  return out;
}
const PROMPT = (city) => `These are names of music venues in or near ${city}, written different ways by different ticket and listings sites.
Which of them are the same place? Answer with JSON only: a list of groups of their numbers, like [[0, 3], [2, 5, 6]]. Only group names you are sure are the same venue (a different spelling, "The" missing, a short form). Two different rooms or businesses are not the same place. Names that are alone: leave them out. If none are the same, answer [].

`;
export async function venueNamesStep({ ai, progress = () => {} } = {}) {
  if (!ai || !ai.hasAI()) return { note: "waits for Ollama or Claude" };
  const S = load(), byCity = new Map(), allKeys = new Map();
  for (const [k, s] of Object.entries(S.seen)) { if (!allKeys.has(s.city)) allKeys.set(s.city, []); allKeys.get(s.city).push(k); if (S.alias[k]) continue; if (!byCity.has(s.city)) byCity.set(s.city, []); byCity.get(s.city).push({ k, ...s }); }
  let asked = 0, joined = 0;
  for (const [city, list0] of byCity) {
    if (list0.length < 2 || city === "?") continue;
    // asked again only when a name new to that city turns up
    const list = list0.sort((a, b) => a.k.localeCompare(b.k)).slice(0, 80), sig = allKeys.get(city).sort().join(";");
    if (S.asked[city] === sig) continue;
    progress(`${city}: ${list.length} venue names`);
    let out; try { out = ai.parseJson(await ai.askAI(PROMPT(city) + list.map((x, i) => `${i}. ${x.name}`).join("\n"), 800, "venue-names")); } catch (e) { if (/Ollama|HTTP|fetch|ECONN|time/i.test(e.message)) throw e; out = []; }
    const id = ai.last && ai.last.id, kept = [];
    for (const g of Array.isArray(out) ? out : []) {
      const items = [...new Set((Array.isArray(g) ? g : []).map(Number).filter((i) => Number.isInteger(i) && list[i]))].map((i) => list[i]);
      if (items.length < 2) continue;
      // a real word in common, or one name inside the other ("Grad Club" / "The Grad Club Kingston")
      const real = (x) => new Set(words(x.name).filter((w) => !COMMON.has(w) && w.length > 2));
      const shared = items.every((x) => { const a = real(x); return items.some((y) => y !== x && [...real(y)].some((w) => a.has(w))); });
      if (!shared) continue;
      if (items.some((x) => items.some((y) => x !== y && S.never.includes(x.k + "|" + y.k)))) continue;
      const to = items.slice().sort((a, b) => b.n - a.n || b.name.length - a.name.length)[0].name;
      for (const x of items) S.alias[x.k] = { to, by: ai.aiName(), at: Date.now(), names: items.map((y) => y.name) };
      kept.push(`${items.map((x) => x.name).join(" = ")} → ${to}`); joined++;
    }
    S.asked[city] = sig; asked++;
    try { if (id) ai.kept(id, kept.length ? kept.join("\n") : "nothing joined"); } catch {}
  }
  setKv("venueNames", S);
  return { note: asked ? `${asked} cities looked at, ${joined} venues joined under one name` : "no new venue names" };
}
// for AI corrections: every join, and undoing one (those names are never joined again)
export function venueJoins() {
  const S = load(), by = new Map();
  for (const [k, a] of Object.entries(S.alias)) { const g = by.get(a.to + "|" + a.at) || { to: a.to, by: a.by, at: a.at, names: a.names, keys: [] }; by.set(a.to + "|" + a.at, g); g.keys.push(k); }
  return [...by.values()].sort((a, b) => b.at - a.at);
}
export function undoVenueJoin(to, at) {
  const S = load(), keys = Object.entries(S.alias).filter(([, a]) => a.to === to && String(a.at) === String(at)).map(([k]) => k);
  if (!keys.length) return { error: "Not found" };
  for (const k of keys) delete S.alias[k];
  for (const a of keys) for (const b of keys) if (a !== b) S.never.push(a + "|" + b);
  setKv("venueNames", S); return { ok: true, names: keys.length };
}
