// Data health (2026-12-09): each source's newest data against how often it usually brings something new, so a source
// that stops (the charts at 2026-09-26, The Current at 2024-01-01) is named on the Background work page.
import { test, expect } from '@playwright/test';
import { createServer as netServer } from 'node:net';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
const freePort = () => new Promise(r => { const s = netServer().listen(0, () => { const p = s.address().port; s.close(() => r(p)); }); });
let B, server, dir;
test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'cadence-health-')); const PORT = await freePort(); B = `http://localhost:${PORT}`;
  const now = Math.floor(Date.now() / 1000);
  const k = new DatabaseSync(join(dir, 'kexp.db'));
  k.exec(`CREATE TABLE kexp_plays (id INTEGER PRIMARY KEY, airdate INTEGER NOT NULL, artist TEXT, song TEXT, album TEXT, label TEXT, release_date TEXT, rotation TEXT, comment TEXT, live INTEGER, local INTEGER, request INTEGER, image TEXT, show_id INTEGER);
    CREATE TABLE kexp_meta (k TEXT PRIMARY KEY, v TEXT); INSERT INTO kexp_meta VALUES ('fix_airbreak', '1'), ('fix_inclusive', '1');`);
  k.prepare('INSERT INTO kexp_plays (id, airdate, artist, song) VALUES (1, ?, ?, ?)').run(now - 600, 'Wet Leg', 'Chaise Longue');   // ten minutes ago
  k.close();
  const c = new DatabaseSync(join(dir, 'charts.db'));
  c.exec(`CREATE TABLE ch_entries (chart TEXT, week TEXT, pos INTEGER, title TEXT, artist TEXT, last_pos INTEGER, peak INTEGER, weeks INTEGER, k TEXT, ak TEXT, PRIMARY KEY (chart, week, pos));
    INSERT INTO ch_entries (chart, week, pos, title, artist) VALUES ('hot100', '2026-09-26', 1, 'A Song', 'An Artist');`);   // ten weeks old
  c.close();
  server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server.js'], { env: { ...process.env, DATA_DIR: dir, PORT: String(PORT), KEXP_LOG: '1', KEXP_LOG_DELAY: '99999999', KEXP_API: 'http://127.0.0.1:9', KEXP_BACKFILL_DAYS: '0', RADIO_HISTORY: '0', STATIONS: '0', CHARTS: '0' }, stdio: 'ignore' });
  for (let i = 0; i < 150; i++) { try { if ((await fetch(B + '/api/health')).ok) break; } catch {} await new Promise(r => setTimeout(r, 100)); }
});
test.afterAll(() => { server && server.kill(); rmSync(dir, { recursive: true, force: true }); });

test('a source that has gone quiet is named', async ({ page }) => {
  const l = await (await fetch(B + '/api/radio/health')).json();
  expect(l.find(x => x.name === "KEXP's playlist")).toMatchObject({ quiet: false });
  expect(l.find(x => x.name === 'Billboard Hot 100')).toMatchObject({ quiet: true, last: expect.stringMatching(/^2026-09-26/) });
  await page.goto(B + '/#view-jobs'); await expect(page.locator('#sync')).toBeVisible({ timeout: 10000 });
  await expect(page.locator('.jt-heads')).toContainText('gone quiet (see Sources)');   // the line at the top (2026-12-09)
  await page.locator('[data-jt="sources"]').click();
  await expect(page.locator('.jb-health')).toContainText('have gone quiet');
  await expect(page.locator('.jb-hq')).toContainText('Billboard Hot 100');
});
