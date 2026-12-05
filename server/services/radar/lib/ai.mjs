// The AI that reads posts for Radar (plumbing only: nothing it writes is shown). Two options (user, 2026-12-04):
//   - Ollama on your own network (OLLAMA_URL, like http://192.168.4.25:11434, and OLLAMA_MODEL): free, stays in the house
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
    tout INTEGER NOT NULL, ms INTEGER NOT NULL, fails INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, job, ai)) WITHOUT ROWID`);
  return udb;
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
  try { return { today: q(today), week: q(ago(6)), month: q(ago(29)), all: q("0000"), days: usageDb().prepare("SELECT day, SUM(tin) AS tin, SUM(tout) AS tout FROM ai_use WHERE day >= ? GROUP BY day ORDER BY day").all(ago(29)) }; }
  catch { return { today: [], week: [], month: [], all: [], days: [] }; }
}

const ollamaUrl = () => String(process.env.OLLAMA_URL || "").trim().replace(/\/+$/, "");
export const OLLAMA_MODEL = () => String(process.env.OLLAMA_MODEL || "").trim() || "qwen3:8b";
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
  const j = await res.json();
  note(job, "ollama:" + OLLAMA_MODEL(), j.prompt_eval_count, j.eval_count, Date.now() - t0);
  return String((j.message && j.message.content) || "").replace(/<think>[\s\S]*?<\/think>/g, "");
}

async function anthropic(prompt, maxTokens, job) {
  const t0 = Date.now();
  const resp = await httpJson("https://api.anthropic.com/v1/messages", {
    headers: { "x-api-key": process.env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01",
               "content-type": "application/json" },
    body: JSON.stringify({ model: AI_MODEL, max_tokens: maxTokens, messages: [{ role: "user", content: prompt }] }),
  });
  note(job, "claude:" + AI_MODEL, resp.usage && resp.usage.input_tokens, resp.usage && resp.usage.output_tokens, Date.now() - t0);
  return resp.content.map((c) => c.text || "").join("");
}

// ask whichever is set up: Ollama first, Claude if Ollama fails (or is the only one)
// job: which work asked ("radar-posts", "radio-names"…), for the usage counts
export async function askAI(prompt, maxTokens = 3000, job = "other") {
  if (ollamaUrl()) {
    try { return await ollama(prompt, maxTokens, job); }
    catch (e) { note(job, "ollama:" + OLLAMA_MODEL(), 0, 0, 0, true); if (!process.env.ANTHROPIC_API_KEY) throw e; console.log(`  ! ${e.message}; asking Claude instead`); }
  }
  try { return await anthropic(prompt, maxTokens, job); }
  catch (e) { note(job, "claude:" + AI_MODEL, 0, 0, 0, true); throw e; }
}

export function parseJson(text) {
  const start = text.search(/[[{]/);
  const end = Math.max(text.lastIndexOf("]"), text.lastIndexOf("}"));
  return JSON.parse(text.slice(start, end + 1));
}
