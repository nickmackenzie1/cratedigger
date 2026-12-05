// Radar can read posts with Ollama on your own network (user, 2026-12-04), with Claude kept as the other option.
import { test, expect } from '@playwright/test';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('Radar asks Ollama (model, no thinking, the 8k window), drops <think>, and says which AI it uses', async () => {
  let got = null;
  const srv = createServer((req, res) => { let b = ''; req.on('data', c => b += c); req.on('end', () => { got = { url: req.url, body: JSON.parse(b) };
    res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ message: { content: '<think>hmm</think>[{"i":0,"artist":"Glass Lantern"}]' }, prompt_eval_count: 120, eval_count: 30 })); }); });
  await new Promise(r => srv.listen(0, r));
  const env = { ...process.env }, dir = mkdtempSync(join(tmpdir(), 'cadence-ai-'));
  try {
    delete process.env.ANTHROPIC_API_KEY; delete process.env.OLLAMA_MODEL; process.env.DATA_DIR = dir;
    process.env.OLLAMA_URL = `http://127.0.0.1:${srv.address().port}/`;
    const ai = await import('../server/services/radar/lib/ai.mjs');
    expect(ai.hasAI()).toBe(true); expect(ai.usesOllama()).toBe(true); expect(ai.aiName()).toBe('Ollama (qwen3:8b)');
    const out = ai.parseJson(await ai.askAI('read this', 6000, 'radio-names'));
    expect(out).toEqual([{ i: 0, artist: 'Glass Lantern' }]);
    expect(got.url).toBe('/api/chat');
    expect(got.body).toMatchObject({ model: 'qwen3:8b', stream: false, think: false, options: { num_ctx: 8192, num_predict: 3000 } });
    // the tokens are counted, per job and AI
    expect(ai.usage().today).toEqual([expect.objectContaining({ job: 'radio-names', ai: 'ollama:qwen3:8b', calls: 1, tin: 120, tout: 30, fails: 0 })]);
    // nothing set: no AI, the rules do the reading
    delete process.env.OLLAMA_URL;
    expect(ai.hasAI()).toBe(false); expect(ai.aiName()).toBe(null);
    process.env.ANTHROPIC_API_KEY = 'x'; expect(ai.aiName()).toBe('Claude'); expect(ai.usesOllama()).toBe(false);
  } finally { process.env = env; srv.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('with no address set, Ollama on the same box is found by itself, with a model that is pulled', async () => {
  const srv = createServer((req, res) => { res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(req.url === '/api/tags' ? { models: [{ name: 'nomic-embed-text:latest' }, { name: 'llama3.2:3b' }] } : {})); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const env = { ...process.env };
  try {
    delete process.env.OLLAMA_URL; delete process.env.OLLAMA_MODEL; delete process.env.ANTHROPIC_API_KEY; delete process.env.CI;
    process.env.OLLAMA_GUESSES = `http://127.0.0.1:1,http://127.0.0.1:${srv.address().port}`;   // the first doesn't answer
    const ai = await import('../server/services/radar/lib/ai.mjs?found');   // a fresh copy: it looks when loaded
    await ai.findOllama({ force: true });
    expect(ai.ollamaFound()).toBe(`http://127.0.0.1:${srv.address().port}`);
    expect(ai.usesOllama()).toBe(true); expect(ai.OLLAMA_MODEL()).toBe('llama3.2:3b');   // qwen3:8b isn't pulled; not the embedding model
    process.env.OLLAMA_URL = 'off'; expect(ai.usesOllama()).toBe(false); expect(ai.hasAI()).toBe(false);
  } finally { process.env = env; srv.close(); }
});
