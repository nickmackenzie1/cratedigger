// The FlareSolverr tab (2026-12-10): is it there, every page it opened, and a test read.
import { test, expect } from '@playwright/test';
import { createServer } from 'node:http';
import { createServer as netServer } from 'node:net';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const freePort = () => new Promise(r => { const s = netServer().listen(0, () => { const p = s.address().port; s.close(() => r(p)); }); });
let B, server, dir, fake;
test.beforeAll(async () => {
  fake = createServer((q, r) => {
    if (q.method === 'GET') { r.writeHead(200, { 'Content-Type': 'application/json' }); return r.end(JSON.stringify({ msg: 'FlareSolverr is ready!', version: '3.3.21', userAgent: 'Mozilla/5.0 (X11; Linux x86_64) Chrome/131' })); }
    let b = ''; q.on('data', c => b += c); q.on('end', () => { const u = JSON.parse(b).url; r.writeHead(200, { 'Content-Type': 'application/json' });
      r.end(JSON.stringify({ status: 'ok', message: 'Challenge solved!', version: '3.3.21', solution: { url: u, status: 200, response: '<html><title>Album of the Year</title>' + 'x'.repeat(4000) + '</html>' } })); });
  });
  await new Promise(r => fake.listen(0, '127.0.0.1', r));
  dir = mkdtempSync(join(tmpdir(), 'cadence-fs-')); const PORT = await freePort(); B = `http://localhost:${PORT}`;
  server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server.js'], { env: { ...process.env, DATA_DIR: dir, PORT: String(PORT), FLARESOLVERR_URL: `http://127.0.0.1:${fake.address().port}/v1`, FLARESOLVERR_GAP: '0', KEXP_LOG: '0', RADIO_HISTORY: '0', STATIONS: '0', CHARTS: '0', YL: '0' }, stdio: 'ignore' });
  for (let i = 0; i < 150; i++) { try { if ((await fetch(B + '/api/health')).ok) break; } catch {} await new Promise(r => setTimeout(r, 100)); }
});
test.afterAll(() => { server && server.kill(); fake && fake.close(); rmSync(dir, { recursive: true, force: true }); });

test('FlareSolverr: ready, a test read written down, and the tab', async ({ page }) => {
  const st = await (await fetch(B + '/api/jobs/browser')).json();
  expect(st.status).toMatchObject({ on: true, ok: true, version: '3.3.21', msg: 'FlareSolverr is ready!' });
  const t = await (await fetch(B + '/api/jobs/browser/test', { method: 'POST' })).json();
  expect(t).toMatchObject({ ok: true, title: 'Album of the Year' });
  const after = await (await fetch(B + '/api/jobs/browser')).json();
  expect(after.log[0]).toMatchObject({ host: 'albumoftheyear.org', ok: true, said: 'Challenge solved!', status: 200, why: 'A test from the FlareSolverr tab' });
  await page.goto(B + '/#view-jobs'); await page.locator('[data-jt="browser"]').click();
  await expect(page.locator('.jt-brok')).toContainText('FlareSolverr is ready · version 3.3.21');
  await expect(page.locator('.jt-brlog li').first()).toContainText('Challenge solved!');
  await expect(page.locator('.jt-files')).toContainText('1 of 1 got through');
});
