// The House theme is the default (2026-12-04 fix: a new Life space starts on Calm, and the first version only switched
// from Cadence, so it never took). A theme you pick yourself afterwards stays.
import { test, expect } from '@playwright/test';
import { createServer as netServer } from 'node:net';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const freePort = () => new Promise(r => { const s = netServer().listen(0, () => { const p = s.address().port; s.close(() => r(p)); }); });
let server, dir, B;
test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'cadence-house-')); const PORT = await freePort(); B = `http://localhost:${PORT}`;
  server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server.js'], { env: { ...process.env, PORT: String(PORT), DATA_DIR: dir, TLS_DIR: join(dir, 'x') }, stdio: 'ignore' });
  for (let i = 0; i < 150; i++) { try { if ((await fetch(B + '/api/health')).ok) break; } catch {} await new Promise(r => setTimeout(r, 100)); }
});
test.afterAll(() => { server && server.kill(); rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); });

test('a fresh start opens in the House theme, dark; a theme picked afterwards stays', async ({ page }) => {
  await page.goto(B + '/#view-want');
  await expect(page.locator('html')).toHaveAttribute('data-skin', 'house');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('.hs-bar').first()).toContainText('THE HOUSE');
  await page.evaluate(() => window.CadenceThemes.apply('calm'));
  await page.reload();
  await expect(page.locator('#side-head .brand')).toBeVisible();
  await page.waitForTimeout(500);
  await expect(page.locator('html')).toHaveAttribute('data-skin', 'calm');
});
