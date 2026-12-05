'use strict';
/* Song matching, the second try (user, 2026-12-04: "Ollama … song matching"). songKey (public/songkey.js) joins the
   charts, KEXP, the stations and Pitchfork on one spelling. When it misses but the artist is there under a title
   spelled differently ("Song (From the Motion Picture…)", "Song, Pt. 1", a typo), the question is put aside here and a
   background job asks the AI once (Ollama, or Claude: Radar's AI settings). The answer can only be one of the titles
   that are really there, or "none", and it's kept in data/matches.db, so a page never waits for it and nothing is asked
   twice. Plumbing only: the page shows the chart's or Pitchfork's own words, never the AI's.
     get(scope, q)          the kept answer: a key, '' (asked, none matched) or undefined (not asked yet)
     ask(scope, q, about)   put a question aside: { artist, title, candidates: [{ k, title }] }
   scope: 'hot100' | 'bb200' | 'pf' (what the candidates are from). */
const fs = require('fs');
const path = require('path');

let db = null;
function open() {
  if (db) return db;
  const { DatabaseSync } = require('node:sqlite');
  const dir = process.env.DATA_DIR || '/data'; fs.mkdirSync(dir, { recursive: true });
  db = new DatabaseSync(path.join(dir, 'matches.db'));
  try { db.exec('PRAGMA journal_mode=WAL'); db.exec('PRAGMA busy_timeout = 30000'); } catch {}
  db.exec(`CREATE TABLE IF NOT EXISTS sm (scope TEXT NOT NULL, q TEXT NOT NULL, k TEXT, about TEXT, by TEXT, at INTEGER, PRIMARY KEY (scope, q)) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS sm_todo ON sm(by) WHERE by IS NULL;`);
  return db;
}
function get(scope, q) {
  try { const r = open().prepare('SELECT k, by FROM sm WHERE scope = ? AND q = ?').get(scope, q); return !r ? undefined : r.by ? (r.k || '') : null; }
  catch { return undefined; }
}
function ask(scope, q, about) {
  if (!q || !about || !Array.isArray(about.candidates) || !about.candidates.length) return;
  try { open().prepare('INSERT OR IGNORE INTO sm (scope, q, about) VALUES (?, ?, ?)').run(scope, q, JSON.stringify({ ...about, candidates: about.candidates.slice(0, 40) })); } catch {}
}

const PROMPT = 'Each numbered question names an artist, a title as one source wrote it, and the titles the same artist has in '
  + 'another source. Pick the one that is the same song (or the same album): the same recording or release, whatever the '
  + 'spelling, punctuation or extra words like "(Remastered)" or "(From the film …)". A different song, a live version or '
  + 'a remix is not the same. Reply with JSON only: [{"i":0,"pick":2}], pick being the number of the matching title, -1 '
  + 'when none is.\n\n';
async function step() {
  const ai = await import('../services/radar/lib/ai.mjs');
  if (!ai.hasAI()) return { again: 3600e3 };
  const d = open(), per = ai.usesOllama() ? 8 : 20, todo = d.prepare('SELECT scope, q, about FROM sm WHERE by IS NULL LIMIT ?').all(per * 3);
  let done = 0, found = 0;
  const prog = what => { const c = d.prepare('SELECT COUNT(*) AS total, SUM(by IS NOT NULL) AS done FROM sm').get(); require('./scheduler').progress('song-match', { done: c.done || 0, total: c.total || 0, unit: 'songs', what }); };
  for (let i = 0; i < todo.length; i += per) {
    prog(`asking about ${Math.min(per, todo.length - i)} songs, e.g. "${JSON.parse(todo[i].about).title}"`);
    const batch = todo.slice(i, i + per).map(r => ({ ...r, a: JSON.parse(r.about) }));
    const text = batch.map((r, n) => `${n}. artist: ${r.a.artist}\n   asked: ${r.a.title}\n   titles: ${r.a.candidates.map((c, j) => `[${j}] ${c.title}`).join('; ')}`).join('\n');
    let out; try { out = ai.parseJson(await ai.askAI(PROMPT + text, 1500, "song-match")); } catch (e) { if (!done) throw e; break; }
    const logId = ai.last.id, keptL = [];
    const by = ai.aiName(), now = Math.round(Date.now() / 1000), up = d.prepare('UPDATE sm SET k = ?, by = ?, at = ? WHERE scope = ? AND q = ?');
    for (const [n, r] of batch.entries()) {
      const a = (Array.isArray(out) ? out : []).find(x => x && +x.i === n);
      if (!a) continue;   // skipped: asked again next time
      const c = Number.isInteger(+a.pick) && +a.pick >= 0 ? r.a.candidates[+a.pick] : null;   // only a title that's really there
      up.run(c ? c.k : null, by, now, r.scope, r.q); done++; if (c) found++;
      keptL.push(`${r.a.artist}: ${r.a.title}  →  ${c ? c.title : 'no match'}`);
    }
    ai.kept(logId, keptL.join('\n'));
  }
  prog(todo.length ? `${found} matched so far this run` : 'nothing waiting');
  const left = d.prepare('SELECT COUNT(*) AS n FROM sm WHERE by IS NULL').get().n;
  return left ? { again: 60e3, note: `${done} asked, ${found} matched, ${left} to go` } : { note: done ? `${done} asked, ${found} matched` : 'nothing to ask' };
}
require('./scheduler').add('song-match', step, { label: 'Song matching, second try (Ollama or Claude, once per song)', quiet: true, every: 30 * 60e3, first: +process.env.SONG_MATCH_DELAY || 6 * 60e3, retry: 30 * 60e3 });

// AI corrections: the matches made, to check and undo (undone: no match, never asked again; again: back in the queue)
function list({ q = '', limit = 50, before = null, kind = 'all' } = {}) {
  const d = open(), w = ['by IS NOT NULL'], a = [];
  if (kind === 'matched') w.push("k IS NOT NULL"); else if (kind === 'none') w.push("k IS NULL AND by != 'you'"); else if (kind === 'undone') w.push("by = 'you'");
  if (q) { w.push('about LIKE ?'); a.push('%' + String(q).slice(0, 80) + '%'); }
  if (before) { w.push('at < ?'); a.push(+before); }
  const counts = { matched: d.prepare('SELECT COUNT(*) AS n FROM sm WHERE by IS NOT NULL AND k IS NOT NULL').get().n, none: d.prepare("SELECT COUNT(*) AS n FROM sm WHERE by IS NOT NULL AND by != 'you' AND k IS NULL").get().n,
    undone: d.prepare("SELECT COUNT(*) AS n FROM sm WHERE by = 'you'").get().n, waiting: d.prepare('SELECT COUNT(*) AS n FROM sm WHERE by IS NULL').get().n };
  const rows = d.prepare(`SELECT scope, q, k, about, by, at FROM sm WHERE ${w.join(' AND ')} ORDER BY at DESC LIMIT ?`).all(...a, Math.min(200, +limit || 50));
  return { counts, rows: rows.map(r => { const ab = JSON.parse(r.about || '{}'), c = (ab.candidates || []).find(x => x.k === r.k); return { scope: r.scope, q: r.q, artist: ab.artist, asked: ab.title, matched: c ? c.title : null, by: r.by, at: r.at }; }) };
}
function setMatch(scope, q, action) {
  const d = open(), r = d.prepare('SELECT 1 FROM sm WHERE scope = ? AND q = ?').get(scope, q);
  if (!r) { const e = new Error('not found'); e.code = 404; throw e; }
  if (action === 'undo') d.prepare("UPDATE sm SET k = NULL, by = 'you', at = ? WHERE scope = ? AND q = ?").run(Math.round(Date.now() / 1000), scope, q);
  else if (action === 'again') d.prepare('UPDATE sm SET k = NULL, by = NULL, at = NULL WHERE scope = ? AND q = ?').run(scope, q);
  else { const e = new Error('unknown action'); e.code = 400; throw e; }
  return { ok: true };
}
module.exports = { get, ask, step, list, setMatch };
