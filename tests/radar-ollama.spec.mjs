// Radar can read posts with Ollama on your own network (user, 2026-12-04), with Claude kept as the other option.
import { test, expect } from '@playwright/test';
import { createServer } from 'node:http';

test('Radar asks Ollama (model, no thinking, the 8k window), drops <think>, and says which AI it uses', async () => {
  let got = null;
  const srv = createServer((req, res) => { let b = ''; req.on('data', c => b += c); req.on('end', () => { got = { url: req.url, body: JSON.parse(b) };
    res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ message: { content: '<think>hmm</think>[{"i":0,"artist":"Glass Lantern"}]' } })); }); });
  await new Promise(r => srv.listen(0, r));
  const env = { ...process.env };
  try {
    delete process.env.ANTHROPIC_API_KEY; delete process.env.OLLAMA_MODEL;
    process.env.OLLAMA_URL = `http://127.0.0.1:${srv.address().port}/`;
    const ai = await import('../server/services/radar/lib/ai.mjs');
    expect(ai.hasAI()).toBe(true); expect(ai.usesOllama()).toBe(true); expect(ai.aiName()).toBe('Ollama (qwen3:8b)');
    const out = ai.parseJson(await ai.askAI('read this', 6000));
    expect(out).toEqual([{ i: 0, artist: 'Glass Lantern' }]);
    expect(got.url).toBe('/api/chat');
    expect(got.body).toMatchObject({ model: 'qwen3:8b', stream: false, think: false, options: { num_ctx: 8192, num_predict: 3000 } });
    // nothing set: no AI, the rules do the reading
    delete process.env.OLLAMA_URL;
    expect(ai.hasAI()).toBe(false); expect(ai.aiName()).toBe(null);
    process.env.ANTHROPIC_API_KEY = 'x'; expect(ai.aiName()).toBe('Claude'); expect(ai.usesOllama()).toBe(false);
  } finally { process.env = env; srv.close(); }
});
