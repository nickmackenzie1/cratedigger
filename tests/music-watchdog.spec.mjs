// The music side getting stuck (2026-12-01): a request it doesn't answer in time gets "Music is busy" instead of hanging,
// the rest of the app keeps answering, and with no heartbeat the main app restarts it and notes it on the Problems page.
import { test, expect } from '@playwright/test';
import { createServer as netServer } from 'node:net';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const freePort = () => new Promise(r => { const s = netServer().listen(0, () => { const p = s.address().port; s.close(() => r(p)); }); });
let B, server, dir;
test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'cadence-wd-')); const PORT = await freePort(); B = `http://localhost:${PORT}`;
  server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server.js'], { env: { ...process.env, PORT: String(PORT), DATA_DIR: dir, MUSIC_ANSWER_MS: '2000', MUSIC_STUCK_MS: '6000', MUSIC_TEST_HANG: '1', KEXP_LOG: '0', RADIO_HISTORY: '0', STATIONS: '0' }, stdio: 'ignore' });
  for (let i = 0; i < 150; i++) { try { if ((await fetch(B + '/api/health')).ok) break; } catch {} await new Promise(r => setTimeout(r, 100)); }
  await fetch(B + '/api/radio/stations').catch(() => {});
});
test.afterAll(() => { server && server.kill(); rmSync(dir, { recursive: true, force: true }); });

test('stuck music side: busy answer, app still answering, restarted and noted', async () => {
  test.setTimeout(60000);
  fetch(B + '/api/radio/test-hang').catch(() => {});                       // holds up the music side's event loop
  const t0 = Date.now(); const r = await fetch(B + '/api/radio/stations');
  expect(r.status).toBe(504); expect((await r.json()).error).toBe('Music is busy. Try again in a moment.'); expect(Date.now() - t0).toBeLessThan(5000);
  expect((await fetch(B + '/api/health')).ok).toBe(true);
  await expect.poll(async () => (await fetch(B + '/api/radio/stations')).status, { timeout: 40000, intervals: [1000] }).toBe(200);
  const pr = await (await fetch(B + '/api/problems')).json();
  expect(JSON.stringify(pr)).toContain('stopped answering');
});
