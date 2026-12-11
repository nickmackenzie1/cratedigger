// Today, the front door (2026-12-10): this week in years past from the charts and KEXP, the page as the home, and the
// shared buttons on its rows. Parts with nothing to say are left out.
import { test, expect } from '@playwright/test';
import { createServer as netServer } from 'node:net';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
const freePort = () => new Promise(r => { const s = netServer().listen(0, () => { const p = s.address().port; s.close(() => r(p)); }); });
let B, server, dir;
const iso = t => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t));   // the day at home, like the page
const yearsAgo = n => { const d = new Date(); d.setUTCFullYear(d.getUTCFullYear() - n); return d; };
test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'cadence-today-')); const PORT = await freePort(); B = `http://localhost:${PORT}`;
  // the charts: the Billboard 200 and Hot 100 #1s ten years ago this week, and a week 5 years ago that's too far off
  const c = new DatabaseSync(join(dir, 'charts.db'));
  c.exec(`CREATE TABLE ch_entries (chart TEXT NOT NULL, week TEXT NOT NULL, pos INTEGER NOT NULL, title TEXT, artist TEXT, k TEXT, ak TEXT, last INTEGER, peak INTEGER, weeks INTEGER, PRIMARY KEY (chart, week, pos)) WITHOUT ROWID;`);
  const ce = c.prepare('INSERT INTO ch_entries (chart, week, pos, title, artist, weeks) VALUES (?, ?, ?, ?, ?, ?)');
  const w10 = iso(yearsAgo(10).getTime() - 2 * 86400e3);
  ce.run('bb200', w10, 1, 'Blackstar', 'David Bowie', 3); ce.run('bb200', w10, 2, 'Other Record', 'Somebody', 9);
  ce.run('hot100', w10, 1, 'Hello', 'Adele Featuring Nobody', 7);
  ce.run('bb200', iso(yearsAgo(5).getTime() - 40 * 86400e3), 1, 'Too Far Off', 'Wrong Week', 1);
  c.close();
  // KEXP: the most played song 15 years ago this week (3 plays), another with 2
  const k = new DatabaseSync(join(dir, 'kexp.db'));
  k.exec(`CREATE TABLE kexp_plays (id INTEGER PRIMARY KEY, airdate INTEGER NOT NULL, artist TEXT, song TEXT, album TEXT, label TEXT, release_date TEXT, rotation TEXT, comment TEXT, live INTEGER, local INTEGER, request INTEGER, image TEXT, show_id INTEGER);
    CREATE TABLE kexp_meta (k TEXT PRIMARY KEY, v TEXT); INSERT INTO kexp_meta VALUES ('fix_airbreak', '1'), ('fix_inclusive', '1');`);
  const kp = k.prepare('INSERT INTO kexp_plays (airdate, artist, song) VALUES (?, ?, ?)'), t15 = Math.floor(yearsAgo(15).getTime() / 1000);
  for (let i = 0; i < 3; i++) kp.run(t15 - i * 86400, 'Elbow', 'Magnificent (She Says)');
  for (let i = 0; i < 2; i++) kp.run(t15 - i * 3600, 'Feist', 'How Come You Never Go There');
  k.close();
  server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server.js'], { env: { ...process.env, PORT: String(PORT), DATA_DIR: dir, CHARTS: '0', TRENDS: '0', KEXP_LOG: '1', KEXP_API: 'http://127.0.0.1:9', KEXP_BACKFILL_DAYS: '0', STATIONS: '0', RADIO_HISTORY: '0', YL: '0' }, stdio: 'ignore' });
  for (let i = 0; i < 150; i++) { try { if ((await fetch(B + '/api/health')).ok) break; } catch {} await new Promise(r => setTimeout(r, 100)); }
});
test.afterAll(() => { server && server.kill(); rmSync(dir, { recursive: true, force: true }); });

test('this week in years past: the charts\' #1s that week, and KEXP\'s most played song', async () => {
  const d = await (await fetch(B + '/api/radio/today')).json();
  expect(d.day).toBe(iso(Date.now()));
  const y10 = d.past.find(p => p.back === 10), y15 = d.past.find(p => p.back === 15);
  expect(y10.charts.map(c => [c.chart, c.artist, c.title])).toEqual([['Billboard 200', 'David Bowie', 'Blackstar'], ['Billboard Hot 100', 'Adele Featuring Nobody', 'Hello']]);
  expect(y15.kexp).toEqual({ artist: 'Elbow', title: 'Magnificent (She Says)', plays: 3 });
  expect(d.past.find(p => p.back === 5)).toBeUndefined();          // that chart week is too far from this week
  expect(d.wantlist).toEqual([]); expect(d.kexp).toEqual([]);      // nothing to say: left out
});

test('the page: the home, with the date, the years past and the shared buttons; empty parts left out', async ({ page }) => {
  const errs = []; page.on('pageerror', e => errs.push(String(e)));
  await page.goto(B + '/');
  // the home: opened with no page named
  await expect(page.locator('.td-day')).toHaveText(new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }), { timeout: 15000 });
  const past = page.locator('.td-c', { hasText: 'This week in years past' });
  await expect(past).toContainText('Blackstar'); await expect(past).toContainText('#1 on the Billboard 200');
  await expect(past).toContainText("KEXP's most played (3 plays)");
  await expect(past.locator('.td-y', { hasText: 'Hello' }).locator('a[data-artist="Adele"]')).toHaveCount(1);   // the lead artist, for the artist page
  await expect(past.locator('[data-facts="album"]').first()).toBeVisible();
  await expect(page.locator('.td-c', { hasText: 'Under your top price' })).toHaveCount(0);
  await expect(page.locator('.td-c', { hasText: 'KEXP played yours' })).toHaveCount(0);
  expect(await page.locator('.td').innerText()).not.toMatch(/\p{Extended_Pictographic}/u);
  expect(errs).toEqual([]);
});

// Crate mode (2026-12-10): one record at a time, full screen; arrow keys, swipe, buttons; Escape closes
test('crate mode: flip with the keys and the buttons, the shared buttons on each record, Escape closes', async ({ page }) => {
  const errs = []; page.on('pageerror', e => errs.push(String(e)));
  await page.goto(B + '/#view-crate');
  await expect(page.locator('.crs-c')).toHaveText(['New on Radar', 'Worth hunting', "This year's most listed", 'The all-time lists', 'Your shelf', 'Want to hear']);
  await page.locator('.crs-c[data-crate="want"]').click();
  await expect(page.getByText('Nothing in this crate yet')).toBeVisible();          // an empty crate says so
  await page.evaluate(() => window.CadenceCrate.open([{ artist: 'David Bowie', title: 'Blackstar', year: 2016, why: 'On 3 lists' }, { artist: 'Elbow', title: 'The Seldom Seen Kid' }, { artist: 'Feist', title: 'The Reminder' }], { title: 'Test crate' }));
  const cr = page.locator('.cr');
  await expect(cr.locator('.cr-top')).toContainText('Test crate'); await expect(cr.locator('.cr-top')).toContainText('1 of 3');
  await expect(cr.locator('h2')).toHaveText('Blackstar'); await expect(cr.locator('.cr-info')).toContainText('David Bowie · 2016');
  await expect(cr.locator('.cr-acts [data-get]')).toHaveCount(1); await expect(cr.locator('.cr-acts [data-facts="album"]')).toHaveCount(1);
  await page.keyboard.press('ArrowRight'); await expect(cr.locator('h2')).toHaveText('The Seldom Seen Kid'); await expect(cr.locator('.cr-top')).toContainText('2 of 3');
  await cr.locator('[data-cr="next"]').click(); await expect(cr.locator('h2')).toHaveText('The Reminder');
  await page.keyboard.press('ArrowRight'); await expect(cr.locator('h2')).toHaveText('The Reminder');   // the end of the crate
  await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowLeft'); await expect(cr.locator('h2')).toHaveText('Blackstar');
  // the facts drawer opens over it and keeps the keys
  await cr.locator('[data-facts]').click(); await expect(page.locator('#modal .fx')).toBeVisible();
  await page.keyboard.press('ArrowRight'); await expect(cr.locator('h2')).toHaveText('Blackstar');
  await page.locator('#modal [data-act="close-modal"]').click();
  await page.keyboard.press('Escape'); await expect(page.locator('.cr')).toHaveCount(0);
  expect(errs).toEqual([]);
});
