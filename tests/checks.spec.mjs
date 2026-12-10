// "Check outside services" on Background work (2026-11-19): every service asked once, keys that aren't set say so,
import { createRequire } from "node:module"; const require = createRequire(import.meta.url);
// and the page lists the answers. (No internet in CI: the services simply don't answer, which is a fine answer.)
import { test, expect } from '@playwright/test';
import { createServer as netServer } from 'node:net';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const freePort = () => new Promise(r => { const s = netServer().listen(0, () => { const p = s.address().port; s.close(() => r(p)); }); });
let server, dir, B;
test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'cadence-ck-')); const PORT = await freePort(); B = `http://localhost:${PORT}`;
  const env = { ...process.env, PORT: String(PORT), DATA_DIR: dir, TLS_DIR: join(dir, 'x') };
  for (const k of ['TMDB_API_KEY', 'TMDB_TOKEN', 'GAMESDB_API_KEY', 'TASTEDIVE_API_KEY', 'LASTFM_API_KEY']) delete env[k];
  server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server.js'], { env, stdio: 'ignore' });
  for (let i = 0; i < 150; i++) { try { if ((await fetch(B + '/api/health')).ok) break; } catch {} await new Promise(r => setTimeout(r, 100)); }
});
test.afterAll(() => { server && server.kill(); rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); });

test('the readers used by the checks find a song in each station page format', async () => {
  const R = require('../server/services/radio.js');
  expect(R.parseSpinitron('<span class="artist">A</span><span class="song">B</span>', null)).toMatchObject({ artist: 'A', song: 'B' });
  expect(R.parseWfuv('<tr><td>11/19, 1:35am</td><td>Song</td><td>Band</td></tr>', null)).toMatchObject({ artist: 'Band', song: 'Song' });
});

test('Background work: Check outside services lists every service, and keys that aren’t set say so', async ({ page }) => {
  test.setTimeout(60000);
  const d = await (await fetch(B + '/api/checks', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).json();
  const ids = d.results.map(r => r.id);
  for (const id of ['radiobrowser', 'kexp', 'wxyc', 'wfuv', 'listenbrainz', 'lrclib', 'musicbrainz']) expect(ids).toContain(id);
  for (const r of d.results) expect(['ok', 'nokey', 'unreadable', 'down']).toContain(r.state);
  expect(d.results.find(r => r.id === 'lastfm')).toMatchObject({ state: 'nokey' });
  // the page shows the last check and can run another
  await page.goto(B + '/#view-jobs');
  await page.locator('[data-jt="checks"]').click();   // its own tab (2026-12-09)
  await expect(page.locator('#jb-check')).toBeVisible({ timeout: 15000 });
  await expect(page.locator('.jb-ck-l li')).toHaveCount(d.results.length);
  await page.click('#jb-check');
  await expect(page.locator('#jb-check')).toBeEnabled({ timeout: 40000 });
  await expect(page.locator('.jb-ck-l li.ck-nokey').first()).toContainText('No key');
});

// Background work laid out again (2026-12-09: "a mess… long ass scrolling… lacking information and size it takes"):
// tabs, every job in a group as one line that opens, filters and search, and a Storage tab with sizes on disk
test('Background work: tabs, grouped one-line jobs, search, and storage', async ({ page }) => {
  await page.goto(B + '/#view-jobs');
  await page.locator('[data-jt="jobs"]').click();
  await expect(page.locator('.jt-g').first()).toBeVisible({ timeout: 15000 });
  const groups = await page.locator('.jt-gh b').allTextContents();
  expect(groups).not.toContain('Other');                                   // every job lands in a named group
  const row = page.locator('.jt-r').first(); await row.locator('.jt-main').click();
  await expect(row.locator('.jt-more')).toContainText('since the server started');
  await expect(row.locator('[data-ja="run"]')).toBeVisible();
  await page.fill('#jt-q', 'zzzz-no-such-job'); await expect(page.locator('.jt-bar2 ~ p')).toHaveText('No job matches that.');
  await page.fill('#jt-q', '');
  await page.locator('[data-jt="storage"]').click();
  await expect(page.locator('.jt-files li').first()).toBeVisible({ timeout: 10000 });
  await expect(page.locator('.jt-files')).toContainText('cadence.db');
  expect(await page.locator('#view').evaluate(el => el.scrollHeight)).toBeLessThan(6000);   // was over 11,000 px
});
