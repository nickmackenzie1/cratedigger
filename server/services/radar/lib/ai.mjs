// The AI that reads posts for Radar (plumbing only: nothing it writes is shown). Two options (user, 2026-12-04):
//   - Ollama on your own network (OLLAMA_URL, like http://192.168.4.25:11434, and OLLAMA_MODEL): free, stays in the house
//   - Claude (ANTHROPIC_API_KEY): used when there's no Ollama, and as the fallback when Ollama doesn't answer
// Neither set: the rules in extract.mjs and sources.mjs do the reading.
import { AI_MODEL } from "./config.mjs";
import { httpJson } from "./http.mjs";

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
async function ollama(prompt, maxTokens) {
  const res = await fetch(ollamaUrl() + "/api/chat", {
    method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(15 * 60e3),
    // think: false, so thinking models (qwen3) answer straight away
    body: JSON.stringify({ model: OLLAMA_MODEL(), stream: false, think: false, messages: [{ role: "user", content: prompt }],
      options: { temperature: 0.2, num_predict: Math.min(maxTokens, 3000), num_ctx: NUM_CTX() } }),
  }).catch((e) => { throw new Error(`Ollama: ${e.message}${e.cause?.code ? " (" + e.cause.code + ")" : ""}`); });
  if (!res.ok) throw new Error(`Ollama: HTTP ${res.status}${res.status === 404 ? ` (is ${OLLAMA_MODEL()} pulled?)` : ""}`);
  const j = await res.json();
  return String((j.message && j.message.content) || "").replace(/<think>[\s\S]*?<\/think>/g, "");
}

async function anthropic(prompt, maxTokens) {
  const resp = await httpJson("https://api.anthropic.com/v1/messages", {
    headers: { "x-api-key": process.env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01",
               "content-type": "application/json" },
    body: JSON.stringify({ model: AI_MODEL, max_tokens: maxTokens, messages: [{ role: "user", content: prompt }] }),
  });
  return resp.content.map((c) => c.text || "").join("");
}

// ask whichever is set up: Ollama first, Claude if Ollama fails (or is the only one)
export async function askAI(prompt, maxTokens = 3000) {
  if (ollamaUrl()) {
    try { return await ollama(prompt, maxTokens); }
    catch (e) { if (!process.env.ANTHROPIC_API_KEY) throw e; console.log(`  ! ${e.message}; asking Claude instead`); }
  }
  return anthropic(prompt, maxTokens);
}

export function parseJson(text) {
  const start = text.search(/[[{]/);
  const end = Math.max(text.lastIndexOf("]"), text.lastIndexOf("}"));
  return JSON.parse(text.slice(start, end + 1));
}
