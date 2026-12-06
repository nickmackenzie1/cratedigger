// What people said about a Radar pick (user, 2026-12-05: "summarize but never make up shit"): summed up by the AI from
// the posts and replies behind it, kept only when every name, number and genre in it is in the posts and the AI's own
// check agrees; otherwise (or when there's nothing to sum up) only the people's own words, credited.
import { test, expect } from '@playwright/test';
import { createServer as netServer } from 'node:net';
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const freePort = () => new Promise(r => { const s = netServer().listen(0, () => { const p = s.address().port; s.close(() => r(p)); }); });
let dir, server, ollama, B, asked = [];
const src = (sub, title, body, replies, by) => ({ sub, title, body, by, url: `https://lemmy.example/post/${sub}`, score: 3, comments: replies.length, fedi: { kind: 'mastodon' }, commentTexts: replies, direct: true });
test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'cadence-said-'));
  const env = { ...process.env, DATA_DIR: dir, RADAR_DATA: join(dir, 'radar'), RADAR_DB: join(dir, 'cadence.db') };
  // three picks: one with plenty said, one the AI will embellish, one that's only a link
  const seed = spawnSync(process.execPath, ['--input-type=module', '-e', `
    const S = await import('./server/services/radar/lib/store.mjs'); const st = S.loadState(), t = Date.now() / 1000;
    const pick = (id, artist, song) => ({ id, key: artist.toLowerCase(), artist, song, type: 'track', score: 5, link: 'https://x', thread: 'https://x', genres: [], subs: ['indierock'], ts: t, blurb: 'x' });
    st.picks.push(pick('p1', 'Glass Lantern', 'Night Swim'), pick('p2', 'Mira Vale', 'Low Tide'), pick('p3', 'Fog Lake', 'Rattlesnake')); S.saveState(st);
    S.setKv('said:p1', { pending: true, artist: 'Glass Lantern', song: 'Night Swim', sources: ${JSON.stringify([src('indierock', 'Glass Lantern - Night Swim', 'This one has been on repeat all week, the guitars sound like a wall of fuzz and the vocals are buried in it.', ['Reminds me of Slowdive, in a good way', 'Saw them live last year, the loudest show I have been to'], 'quietkid')])} });
    S.setKv('said:p2', { pending: true, artist: 'Mira Vale', song: 'Low Tide', sources: ${JSON.stringify([src('indieheads', 'Mira Vale - Low Tide', 'New single from the new record, slow and sad and lovely. Best thing she has done.', [], 'reader')])} });
    S.setKv('said:p3', { pending: true, artist: 'Fog Lake', song: 'Rattlesnake', sources: ${JSON.stringify([src('indierock', 'Fog Lake - Rattlesnake', null, [], null)])} });
    S.setKv('saidQueue', ['p1', 'p2', 'p3']);
  `], { cwd: process.cwd(), env, encoding: 'utf8' });
  if (seed.status !== 0) throw new Error(seed.stderr);
  ollama = createServer((req, res) => { let b = ''; req.on('data', c => b += c); req.on('end', () => {
    const p = req.url === '/api/chat' ? JSON.parse(b).messages.at(-1).content : ''; asked.push(p);
    let out = '[]';
    if (p.startsWith('Below are posts')) out = p.includes('Glass Lantern') ? 'People love the fuzzy guitars and buried vocals; one compared it to Slowdive and another said the live show was the loudest they had been to.'
      : 'Fans in Montreal call it the best thing she has done, a slow and sad single.';     // "Montreal" isn't in the posts
    else if (p.startsWith('Here are some posts')) out = '{"ok": true}';
    res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ message: { content: out }, prompt_eval_count: 200, eval_count: 30 })); }); });
  await new Promise(r => ollama.listen(0, '127.0.0.1', r));
  const PORT = await freePort(); B = `http://localhost:${PORT}`;
  server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server.js'], { env: { ...env, PORT: String(PORT), TLS_DIR: join(dir, 'tls'), OLLAMA_URL: `http://127.0.0.1:${ollama.address().port}`, ANTHROPIC_API_KEY: '', RADAR_SAID_DELAY: '99999999', KEXP_LOG: '0', RADIO_HISTORY: '0', STATIONS: '0' }, stdio: 'ignore' });
  for (let i = 0; i < 150; i++) { try { if ((await fetch(B + '/api/health')).ok) break; } catch {} await new Promise(r => setTimeout(r, 100)); }
});
test.afterAll(() => { server && server.kill(); ollama && ollama.close(); rmSync(dir, { recursive: true, force: true }); });

test('summed up only from what was said, checked, with their words; nothing for a bare link', async ({ page }) => {
  const errs = []; page.on('pageerror', e => errs.push(String(e)));
  const j = async () => ((await (await fetch(B + '/api/radar/jobs')).json()).find(x => x.name === 'radar-said') || {});
  await expect.poll(async () => (await j()).name, { timeout: 15000 }).toBe('radar-said');
  await fetch(B + '/api/radar/jobs/radar-said', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'run' }) });
  await expect.poll(async () => { const x = await j(); return (x.runs || 0) > 0 && x.state !== 'running'; }, { timeout: 20000 }).toBe(true);
  expect((await j()).last.note).toBe('3 picks read, 1 summed up');
  expect(asked.filter(p => p.includes('Fog Lake'))).toEqual([]);            // a bare link: the AI isn't asked
  const d = await (await fetch(B + '/api/radar/data')).json(), by = id => d.picks.find(p => p.id === id).said;
  expect(by('p1')).toMatchObject({ text: expect.stringContaining('Slowdive'), by: expect.stringContaining('Ollama'), from: 'the post and 2 replies' });
  expect(by('p1').quotes.map(q => q.kind)).toEqual(['post', 'reply', 'reply']);
  expect(by('p2').text).toBe(null);                                          // "Montreal" was made up: no summary
  expect(by('p2').quotes[0]).toMatchObject({ who: 'reader', where: 'indieheads', text: expect.stringContaining('Best thing she has done') });
  expect(by('p3')).toBe(null);                                               // nothing said, nothing shown
  await page.goto(B + '/#view-radar'); await expect(page.locator('#sync')).toBeVisible({ timeout: 10000 });
  await page.evaluate(() => { const b = [...document.querySelectorAll('.mr-chip, button')].find(x => /Everything/.test(x.textContent)); if (b) b.click(); });
  const p1 = page.locator('.mr-pick', { hasText: 'Night Swim' });
  await expect(p1.locator('.mr-said')).toContainText('compared it to Slowdive');
  await expect(p1.locator('.mr-said')).toContainText('Summary by Ollama');
  await expect(page.locator('.mr-pick', { hasText: 'Low Tide' }).locator('.mr-said q')).toContainText('Best thing she has done');
  expect(errs).toEqual([]);
});
