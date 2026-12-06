// The AI that reads posts for Radar (plumbing only: nothing it writes is shown). Two options (user, 2026-12-04):
//   - Ollama on your own network: found by itself on the same box, or OLLAMA_URL (like http://192.168.4.25:11434) and
//     OLLAMA_MODEL: free, stays in the house
//   - Claude (ANTHROPIC_API_KEY): used when there's no Ollama, and as the fallback when Ollama doesn't answer
// Neither set: the rules in extract.mjs and sources.mjs do the reading.
import { AI_MODEL } from "./config.mjs";
import { httpJson } from "./http.mjs";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

/* How much the AI is used (user, 2026-12-04: "can I see our token usage… locally"): every answer's tokens and time, per
   day, job and AI, in data/ai-usage.db. Ollama and Claude both say how many tokens they read and wrote. Shown on the
   Background work page. Several processes add to it (the music side scans, the background jobs tidy and match). */
let udb = null;
function usageDb() {
  if (udb) return udb;
  const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite");
  const dir = process.env.DATA_DIR || "/data"; fs.mkdirSync(dir, { recursive: true });
  udb = new DatabaseSync(path.join(dir, "ai-usage.db"));
  try { udb.exec("PRAGMA journal_mode=WAL"); udb.exec("PRAGMA busy_timeout = 10000"); } catch {}
  udb.exec(`CREATE TABLE IF NOT EXISTS ai_use (day TEXT NOT NULL, job TEXT NOT NULL, ai TEXT NOT NULL, calls INTEGER NOT NULL, tin INTEGER NOT NULL,
    tout INTEGER NOT NULL, ms INTEGER NOT NULL, fails INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, job, ai)) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS ai_log (id INTEGER PRIMARY KEY, at INTEGER NOT NULL, job TEXT NOT NULL, ai TEXT, prompt TEXT, answer TEXT, kept TEXT,
      tin INTEGER, tout INTEGER, ms INTEGER, error TEXT);
    CREATE INDEX IF NOT EXISTS ai_log_job ON ai_log(job, id);
    CREATE TABLE IF NOT EXISTS ai_now (pid INTEGER PRIMARY KEY, job TEXT, ai TEXT, started INTEGER, chars INTEGER);`);
  return udb;
}
/* Every question and answer, to read on the Background work page (user, 2026-12-05: "log the prompts and the outputs
   to see if I like it… dig down to some results"): the prompt and the answer as sent and received (cut at 20,000
   characters), and what the job kept from it (the checks drop anything not in the source). The last 200 per job. */
function logIt(job, ai, prompt, answer, tin, tout, ms, error) {
  try {
    const d = usageDb(), cut = (x) => (x == null ? null : String(x).slice(0, 20000));
    const id = Number(d.prepare("INSERT INTO ai_log (at, job, ai, prompt, answer, tin, tout, ms, error) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(Date.now(), String(job || "other"), ai, cut(prompt), cut(answer), tin | 0, tout | 0, Math.round(ms || 0), error ? String(error).slice(0, 300) : null).lastInsertRowid);
    d.prepare("DELETE FROM ai_log WHERE job = ? AND id <= ?").run(String(job || "other"), id - 200);
    return id;
  } catch { return null; }
}
// what a job kept from an answer (a short list or note), next to it in the log
export function kept(id, what) { if (id) try { usageDb().prepare("UPDATE ai_log SET kept = ? WHERE id = ?").run(typeof what === "string" ? what : JSON.stringify(what), id); } catch {} }
export function log({ job = null, limit = 20, before = null } = {}) {
  try {
    return usageDb().prepare(`SELECT id, at, job, ai, prompt, answer, kept, tin, tout, ms, error FROM ai_log WHERE 1 = 1 ${job ? "AND job = ?" : ""} ${before ? "AND id < ?" : ""} ORDER BY id DESC LIMIT ?`)
      .all(...[job, before].filter((x) => x != null), Math.min(100, +limit || 20));
  } catch { return []; }
}
function note(job, ai, tin, tout, ms, failed) {
  try {
    usageDb().prepare(`INSERT INTO ai_use (day, job, ai, calls, tin, tout, ms, fails) VALUES (?, ?, ?, 1, ?, ?, ?, ?)
      ON CONFLICT (day, job, ai) DO UPDATE SET calls = calls + 1, tin = tin + excluded.tin, tout = tout + excluded.tout, ms = ms + excluded.ms, fails = fails + excluded.fails`)
      .run(new Date().toISOString().slice(0, 10), String(job || "other"), ai, tin | 0, tout | 0, Math.round(ms), failed ? 1 : 0);
  } catch { /* counting must never stop the work */ }
}
// totals for the page: today, the last 7 and 30 days, all time; per job and AI
export function usage() {
  const today = new Date().toISOString().slice(0, 10), ago = n => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
  const q = since => usageDb().prepare(`SELECT job, ai, SUM(calls) AS calls, SUM(tin) AS tin, SUM(tout) AS tout, SUM(ms) AS ms, SUM(fails) AS fails
    FROM ai_use WHERE day >= ? GROUP BY job, ai ORDER BY SUM(tin + tout) DESC`).all(since);
  const now = (() => { try { return usageDb().prepare("SELECT job, ai, started, chars FROM ai_now WHERE started > ?").all(Date.now() - 20 * 60e3); } catch { return []; } })();
  try { return { now, today: q(today), week: q(ago(6)), month: q(ago(29)), all: q("0000"), days: usageDb().prepare("SELECT day, SUM(tin) AS tin, SUM(tout) AS tout FROM ai_use WHERE day >= ? GROUP BY day ORDER BY day").all(ago(29)) }; }
  catch { return { now, today: [], week: [], month: [], all: [], days: [] }; }
}

/* Finding Ollama by itself (user, 2026-12-05: "can you add the Ollama reference for me?"): Stereo runs in a container on
   the same box as Ollama, so with no OLLAMA_URL set it tries the box's usual addresses from inside a container and uses
   the first that answers, and a model you've pulled (qwen3:8b if it's there). Checked at start and every minute while
   none answers. OLLAMA_URL set to an address uses that; set to "off", Ollama isn't used. */
const GUESSES = () => (process.env.OLLAMA_GUESSES || "http://host.containers.internal:11434,http://host.docker.internal:11434,http://172.17.0.1:11434,http://10.88.0.1:11434")
  .split(",").map((x) => x.trim().replace(/\/+$/, "")).filter(Boolean);
let found = null, models = [], lastLook = 0, looking = null;
async function look() {
  for (const u of GUESSES()) {
    try {
      const r = await fetch(u + "/api/tags", { signal: AbortSignal.timeout(2500) });
      if (!r.ok) continue;
      const j = await r.json(); models = (j.models || []).map((m) => m.name || m.model).filter(Boolean);
      if (models.length) { if (found !== u) console.log(`  Ollama found at ${u} (${models.length} model${models.length === 1 ? "" : "s"})`); found = u; return u; }
    } catch {}
  }
  found = null; return null;
}
export function findOllama({ force = false } = {}) {
  const set = String(process.env.OLLAMA_URL || "").trim();
  if (set || process.env.CI) return Promise.resolve(null);
  if (!force && (found || Date.now() - lastLook < 60e3)) return looking || Promise.resolve(found);   // none yet: look again after a minute
  lastLook = Date.now(); looking = look().finally(() => { looking = null; });
  return looking;
}
findOllama();
const ollamaUrl = () => {
  const set = String(process.env.OLLAMA_URL || "").trim();
  if (/^off$/i.test(set)) return "";
  if (set) return set.replace(/\/+$/, "");
  findOllama();   // looks again now and then while none answers
  return found || "";
};
export const ollamaFound = () => (!String(process.env.OLLAMA_URL || "").trim() && found) || null;
export const OLLAMA_MODEL = () => {
  const set = String(process.env.OLLAMA_MODEL || "").trim(); if (set) return set;
  if (!models.length || models.includes("qwen3:8b")) return "qwen3:8b";
  return models.find((m) => !/embed/i.test(m)) || models[0];
};
export const hasAI = () => !!(ollamaUrl() || process.env.ANTHROPIC_API_KEY);
// a local model has a smaller window (8k, like Open WebUI's setting, so the model isn't reloaded between the two):
// send it fewer posts at a time
export const usesOllama = () => !!ollamaUrl();
const NUM_CTX = () => +process.env.OLLAMA_NUM_CTX || 8192;
export const aiName = () => (ollamaUrl() ? `Ollama (${OLLAMA_MODEL()})` : process.env.ANTHROPIC_API_KEY ? "Claude" : null);

// A local model is slower than Claude, so it gets minutes, not seconds. An address on your own network is
// fetched directly (like slskd), not through safeFetch.
async function ollama(prompt, maxTokens, job) {
  const t0 = Date.now();
  const res = await fetch(ollamaUrl() + "/api/chat", {
    method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(15 * 60e3),
    // think: false, so thinking models (qwen3) answer straight away
    body: JSON.stringify({ model: OLLAMA_MODEL(), stream: false, think: false, messages: [{ role: "user", content: prompt }],
      options: { temperature: 0.2, num_predict: Math.min(maxTokens, 3000), num_ctx: NUM_CTX() } }),
  }).catch((e) => { throw new Error(`Ollama: ${e.message}${e.cause?.code ? " (" + e.cause.code + ")" : ""}`); });
  if (!res.ok) throw new Error(`Ollama: HTTP ${res.status}${res.status === 404 ? ` (is ${OLLAMA_MODEL()} pulled?)` : ""}`);
  const j = await res.json(), ms = Date.now() - t0, raw = String((j.message && j.message.content) || "");
  note(job, "ollama:" + OLLAMA_MODEL(), j.prompt_eval_count, j.eval_count, ms);
  last.id = logIt(job, "ollama:" + OLLAMA_MODEL(), prompt, raw, j.prompt_eval_count, j.eval_count, ms);
  return raw.replace(/<think>[\s\S]*?<\/think>/g, "");
}

async function anthropic(prompt, maxTokens, job) {
  const t0 = Date.now();
  const resp = await httpJson("https://api.anthropic.com/v1/messages", {
    headers: { "x-api-key": process.env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01",
               "content-type": "application/json" },
    body: JSON.stringify({ model: AI_MODEL, max_tokens: maxTokens, messages: [{ role: "user", content: prompt }] }),
  });
  const text = resp.content.map((c) => c.text || "").join(""), ms = Date.now() - t0;
  note(job, "claude:" + AI_MODEL, resp.usage && resp.usage.input_tokens, resp.usage && resp.usage.output_tokens, ms);
  last.id = logIt(job, "claude:" + AI_MODEL, prompt, text, resp.usage && resp.usage.input_tokens, resp.usage && resp.usage.output_tokens, ms);
  return text;
}

// ask whichever is set up: Ollama first, Claude if Ollama fails (or is the only one)
// job: which work asked ("radar-posts", "radio-names"…), for the usage counts
// last.id: the log entry of the answer just returned (pass it to kept())
export const last = { id: null };
// what the AI is working on right now, from every process (the queue on Background work shows it)
function busy(job, ai, prompt) { try { usageDb().prepare("INSERT OR REPLACE INTO ai_now (pid, job, ai, started, chars) VALUES (?, ?, ?, ?, ?)").run(process.pid, String(job), ai, Date.now(), String(prompt || "").length); } catch {} }
function free() { try { usageDb().prepare("DELETE FROM ai_now WHERE pid = ?").run(process.pid); } catch {} }
export async function askAI(prompt, maxTokens = 3000, job = "other") {
  try { return await askAI_(prompt, maxTokens, job); } finally { free(); }
}
async function askAI_(prompt, maxTokens, job) {
  last.id = null;
  busy(job, ollamaUrl() ? "ollama:" + OLLAMA_MODEL() : "claude:" + AI_MODEL, prompt);
  if (ollamaUrl()) {
    try { return await ollama(prompt, maxTokens, job); }
    catch (e) { note(job, "ollama:" + OLLAMA_MODEL(), 0, 0, 0, true); logIt(job, "ollama:" + OLLAMA_MODEL(), prompt, null, 0, 0, 0, e.message); if (!process.env.ANTHROPIC_API_KEY) throw e; console.log(`  ! ${e.message}; asking Claude instead`); }
  }
  busy(job, "claude:" + AI_MODEL, prompt);
  try { return await anthropic(prompt, maxTokens, job); }
  catch (e) { note(job, "claude:" + AI_MODEL, 0, 0, 0, true); logIt(job, "claude:" + AI_MODEL, prompt, null, 0, 0, 0, e.message); throw e; }
}

// the answer's JSON. Small models sometimes add a note after it, or give one object per line instead of a list
// (2026-12-05: "Unexpected non-whitespace character after JSON at position 93"): each complete value is read in turn,
// and several objects in a row become a list.
export function parseJson(text) {
  text = String(text || "");
  const start = text.search(/[[{]/);
  const end = Math.max(text.lastIndexOf("]"), text.lastIndexOf("}"));
  try { return JSON.parse(text.slice(start, end + 1)); } catch (e0) {
    const vals = [];
    for (let i = start; i >= 0 && i < text.length; ) {
      let depth = 0, inStr = false, esc = false, j = i;
      for (; j < text.length; j++) {
        const c = text[j];
        if (inStr) { if (esc) esc = false; else if (c === "\\") esc = true; else if (c === '"') inStr = false; continue; }
        if (c === '"') inStr = true; else if (c === "[" || c === "{") depth++; else if (c === "]" || c === "}") { if (--depth === 0) break; }
      }
      if (depth !== 0 || j >= text.length) break;
      try { vals.push(JSON.parse(text.slice(i, j + 1))); } catch {}
      const next = text.slice(j + 1).search(/[[{]/); i = next < 0 ? -1 : j + 1 + next;
    }
    // a list with one broken row (2026-12-05: "Expected ',' or '}' after property value at position 1142"): keep
    // every row that reads on its own, drop the broken one
    if (vals.length === 1 || !vals.length) {
      const t = text.slice(start), inner = []; let depth = 0, inStr = false, esc = false, from = -1;
      if (t[0] === "[") for (let j = 1; j < t.length; j++) {
        const c = t[j];
        if (inStr) { if (esc) esc = false; else if (c === "\\") esc = true; else if (c === '"') inStr = false; continue; }
        if (c === '"') inStr = true;
        else if (c === "{") { if (depth++ === 0) from = j; }
        else if (c === "}" && depth > 0) { if (--depth === 0 && from >= 0) { try { inner.push(JSON.parse(t.slice(from, j + 1))); } catch {} from = -1; } }
        else if (c === "]" && depth === 0) break;
      }
      if (inner.length && (!vals.length || !Array.isArray(vals[0]) || inner.length > vals[0].length)) return inner;
    }
    if (!vals.length) throw e0;
    if (vals.length === 1) return vals[0];
    if (Array.isArray(vals[0])) return vals.flat();
    return vals;
  }
}
