// CFRC's live now-playing feed (2026-11-30): Radiomast pushes each new title as Server-Sent Events on
// <stream>/metadata. The music side keeps the connection open, logs each track once as it starts (show names between
// songs aren't plays), keeps CFRC's history on without being asked, and reconnects when the feed drops.
import { test, expect } from '@playwright/test';
import { createServer } from 'node:http';
import { createServer as netServer } from 'node:net';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const freePort = () => new Promise(r => { const s = netServer().listen(0, () => { const p = s.address().port; s.close(() => r(p)); }); });
let fake, F, B, server, dir, clients = [], connects = 0;
const say = t => { for (const c of clients) c.write(`data: ${JSON.stringify({ metadata: t })}\n\n`); };
test.beforeAll(async () => {
  fake = createServer((req, res) => {
    if (req.url !== '/cfrc/metadata') { res.writeHead(404); return res.end(); }
    connects++; res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' }); res.write(': hi\n\n');
    clients.push(res); req.on('close', () => { clients = clients.filter(c => c !== res); });
  });
  await new Promise(r => fake.listen(0, '127.0.0.1', r)); F = `http://127.0.0.1:${fake.address().port}`;
  dir = mkdtempSync(join(tmpdir(), 'cadence-live-')); const PORT = await freePort(); B = `http://localhost:${PORT}`;
  server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server.js'], { env: { ...process.env, PORT: String(PORT), DATA_DIR: dir, RADIO_HISTORY: '1', RADIO_LIVE_BASE: F, RADIO_FOLLOW_DELAY: '600000', KEXP_LOG: '0' }, stdio: 'ignore' });
  for (let i = 0; i < 150; i++) { try { if ((await fetch(B + '/api/health')).ok) break; } catch {} await new Promise(r => setTimeout(r, 100)); }
  await fetch(B + '/api/radio/stations').catch(() => {});   // wakes the music side
});
test.afterAll(() => { server && server.kill(); for (const c of clients) c.destroy(); fake && fake.close(); rmSync(dir, { recursive: true, force: true }); });

test('CFRC: each track logged once as it starts, shows kept apart, history always on, reconnects', async () => {
  test.setTimeout(60000);
  await expect.poll(() => clients.length, { timeout: 20000 }).toBe(1);
  say('Alvvays - Belinda Says'); say('Alvvays - Belinda Says'); say('CFRC 101.9fm - Frisson Radio (Syndicated)'); say('The Tragically Hip - Bobcaygeon');
  const plays = async () => (await (await fetch(B + '/api/radio/history?id=cfrc')).json());
  await expect.poll(async () => (await plays()).plays.map(p => p.raw), { timeout: 10000 }).toEqual(['The Tragically Hip - Bobcaygeon', 'Alvvays - Belinda Says']);
  const h = await plays(); expect(h.follow).toBe(true); expect(h.plays[0]).toMatchObject({ artist: 'The Tragically Hip', song: 'Bobcaygeon' });
  await expect.poll(async () => (await (await fetch(B + "/api/radio/live")).json())[0], { timeout: 10000 }).toMatchObject({ id: 'cfrc', connected: true, show: 'CFRC 101.9fm - Frisson Radio (Syndicated)', now: { song: 'Bobcaygeon' } });
  expect((await (await fetch(B + '/api/radio/now?id=cfrc')).json())).toMatchObject({ song: 'Bobcaygeon' });
  // the feed drops: it comes back and carries on
  for (const c of clients) c.destroy(); clients = [];
  await expect.poll(() => clients.length, { timeout: 20000 }).toBe(1);
  expect(connects).toBe(2);
  await new Promise(r => setTimeout(r, 7000));   // a drop reconnects once, not once per event
  expect(connects).toBe(2); expect(clients.length).toBe(1);
  say('Gowan - A Criminal Mind');
  await expect.poll(async () => (await plays()).plays[0].raw, { timeout: 10000 }).toBe('Gowan - A Criminal Mind');
});
