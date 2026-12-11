'use strict';
/* Close spellings of an artist's name (user, 2026-12-10: "even if I miss spell the artist it goes to that page"):
   the names Stereo already knows (KEXP's artists, Radar's, the folders in your music library), and the ones nearest
   to what was typed, by shared letter pairs ("radiohed" → Radiohead, "Bjrok" → Björk). Kept in memory, read again
   every hour; a search looks only at names of about the same length. */
const path = require('path');
const fs = require('fs');
const DATA_DIR = () => process.env.DATA_DIR || path.join(__dirname, '..', '..', 'data');
const norm = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/&/g, 'and').replace(/^the\s+/, '').replace(/[^a-z0-9]+/g, '');
let cache = { at: 0, list: [] };
function names() {
  if (Date.now() - cache.at < 3600e3 && cache.list.length) return cache.list;
  const by = new Map(), add = (name, plays, from) => { const k = norm(name); if (k.length < 2) return; const x = by.get(k); if (x) { x.plays = Math.max(x.plays, plays || 0); x.from.add(from); } else by.set(k, { k, name: String(name), plays: plays || 0, from: new Set([from]) }); };
  try { const K = require('../services/kexp-log').open(); for (const r of K.prepare('SELECT artist, plays FROM kexp_artists WHERE plays >= 2 AND artist IS NOT NULL').iterate()) add(r.artist, r.plays, 'kexp'); } catch {}
  try {
    const f = process.env.RADAR_DB || path.join(DATA_DIR(), 'cadence.db');
    if (fs.existsSync(f)) { const { DatabaseSync } = require('node:sqlite'), d = new DatabaseSync(f, { readOnly: true }); try { for (const r of d.prepare('SELECT name FROM radar_artists').iterate()) add(r.name, 0, 'radar'); } finally { d.close(); } }
  } catch {}
  try { const GM = require('../services/getmusic'); for (const a of (GM.libraryArtists ? GM.libraryArtists() : [])) add(a, 0, 'library'); } catch {}
  cache = { at: Date.now(), list: [...by.values()] };
  return cache.list;
}
const pairs = s => { const m = new Map(); for (let i = 0; i < s.length - 1; i++) { const p = s.slice(i, i + 2); m.set(p, (m.get(p) || 0) + 1); } return m; };
function dice(a, pa, b) {
  if (a === b) return 1; if (a.length < 2 || b.length < 2) return 0;
  const pb = pairs(b); let hit = 0;
  for (const [p, n] of pa) { const m = pb.get(p); if (m) hit += Math.min(n, m); }
  return (2 * hit) / (a.length - 1 + b.length - 1);
}
// the nearest few names, best first: [{ name, plays, from: ['kexp','radar','library'], sim }]
function close(q, limit = 5) {
  const k = norm(q); if (k.length < 3) return [];
  const pk = pairs(k), lo = Math.floor(k.length * 0.6), hi = Math.ceil(k.length * 1.5) + 1, out = [];
  for (const x of names()) {
    if (x.k.length < lo || x.k.length > hi) continue;
    const s = dice(k, pk, x.k) + (x.k[0] === k[0] ? 0.05 : 0);
    if (s >= 0.6) out.push({ name: x.name, plays: x.plays, from: [...x.from], sim: Math.min(1, s) });
  }
  return out.sort((a, b) => (b.sim + Math.log10(1 + b.plays) * 0.03) - (a.sim + Math.log10(1 + a.plays) * 0.03)).slice(0, limit);
}
module.exports = { close, norm, names };
