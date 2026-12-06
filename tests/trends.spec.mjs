// Trends (2026-12-01): KEXP plays, station histories and the Billboard charts matched with the shared song matcher;
// sleepers, afterlife, forgotten number ones, songs KEXP played first, lifespans by decade, and the page.
import { test, expect } from '@playwright/test';
import { createServer } from 'node:http';
import { createServer as netServer } from 'node:net';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
const freePort = () => new Promise(r => { const s = netServer().listen(0, () => { const p = s.address().port; s.close(() => r(p)); }); });
let fake, B, server, dir;
const T = d => Math.floor(Date.parse(d) / 1000), now = Math.floor(Date.now() / 1000);
const HOT = 'chart_week,current_week,title,performer,last_week,peak_pos,wks_on_chart\n' +
  '1983-06-18,1,Every Breath You Take,The Police,,1,1\n1983-06-25,1,Every Breath You Take,The Police,1,1,2\n' +
  '1985-01-05,1,Like A Virgin,Madonna,,1,1\n' +
  '1991-11-02,6,Smells Like Teen Spirit,Nirvana,,6,1\n' +
  '2010-05-01,40,Dog Days Are Over,Florence + The Machine,,40,1\n';
test.beforeAll(async () => {
  fake = createServer((req, res) => { if (req.method === 'HEAD') { res.writeHead(200); return res.end(); } if (req.url === '/hot-100-current.csv') { res.writeHead(200); return res.end(HOT); } if (req.url === '/billboard-200-current.csv') { res.writeHead(200); return res.end('chart_week,current_week,title,performer\n'); } res.writeHead(404); res.end(); });
  await new Promise(r => fake.listen(0, '127.0.0.1', r));
  dir = mkdtempSync(join(tmpdir(), 'cadence-tr-')); const PORT = await freePort(); B = `http://localhost:${PORT}`;
  const k = new DatabaseSync(join(dir, 'kexp.db'));
  k.exec(`CREATE TABLE kexp_plays (id INTEGER PRIMARY KEY, airdate INTEGER NOT NULL, artist TEXT, song TEXT, album TEXT, label TEXT, release_date TEXT, rotation TEXT, comment TEXT, live INTEGER, local INTEGER, request INTEGER, image TEXT, show_id INTEGER);
    CREATE TABLE kexp_shows (id INTEGER PRIMARY KEY, program TEXT, tags TEXT, hosts TEXT, start INTEGER, tagline TEXT, image TEXT);
    CREATE TABLE kexp_meta (k TEXT PRIMARY KEY, v TEXT); INSERT INTO kexp_meta VALUES ('fix_airbreak', '1'), ('fix_inclusive', '1');
    INSERT INTO kexp_shows VALUES (1, 'The Morning Show', '', 'John Richards', 0, '', '');`);
  const ins = k.prepare('INSERT INTO kexp_plays (airdate, artist, song, show_id) VALUES (?, ?, ?, 1)');
  for (let y = 2003; y <= 2024; y++) ins.run(T(y + '-03-01'), 'Built to Spill', 'Carry the Zero');            // a sleeper: 22 plays, 21 years, never charted
  for (let i = 0; i < 3; i++) ins.run(now - (i + 1) * 30 * 86400, 'Nirvana', 'Smells Like Teen Spirit');       // a hit KEXP still plays
  ins.run(T('2009-01-10'), 'Florence and the Machine', 'Dog Days Are Over'); ins.run(T('2009-02-10'), 'Florence + the Machine', 'Dog Days Are Over (Radio Edit)');   // KEXP first
  ins.run(T('2005-01-01'), 'Madonna', 'Like a Virgin');
  ins.run(T('1981-05-01'), 'The Police', 'Roxanne');                                                        // years before they first charted (for Early ears)                                                     // played once long ago
  k.close();
  server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server.js'], { env: { ...process.env, PORT: String(PORT), DATA_DIR: dir, CHARTS_BASE: `http://127.0.0.1:${fake.address().port}`, CHARTS: '0', TRENDS: '0', KEXP_LOG: '1', KEXP_API: `http://127.0.0.1:${fake.address().port}`, KEXP_BACKFILL_DAYS: '0', RADIO_HISTORY: '0', STATIONS: '0', PITCHFORK: '0' }, stdio: 'ignore' });
  for (let i = 0; i < 150; i++) { try { if ((await fetch(B + '/api/health')).ok) break; } catch {} await new Promise(r => setTimeout(r, 100)); }
  // a station history: The Police played lately on another station
  await fetch(B + '/api/radio/archive').catch(() => {});
});
test.afterAll(() => { server && server.kill(); fake && fake.close(); rmSync(dir, { recursive: true, force: true }); });
const J = async (q, post) => (await fetch(B + '/api/radio' + q, post ? { method: 'POST' } : {})).json();

test('the lists', async () => {
  test.setTimeout(60000);
  expect((await J('/trends')).building).toBe(true);
  await J('/charts/import', true);
  // a station history with The Police lately (written straight into stations.db, like the collectors do)
  const st = new DatabaseSync(join(dir, 'stations.db')); st.prepare('INSERT INTO st_plays (station, at, artist, song) VALUES (?, ?, ?, ?)').run('abc:doublej', now - 86400, 'The Police', 'Every Breath You Take'); st.close();
  expect((await J('/trends/build', true)).note).toMatch(/^Trends: 4 KEXP songs, 1 from your stations/);

  const t = await J('/trends');
  expect(t.sleepers.map(r => r.song)).toEqual(['Carry the Zero']);
  expect(t.afterlife.map(r => r.title).sort()).toEqual(['Every Breath You Take', 'Smells Like Teen Spirit']);
  expect(t.forgotten.map(r => r.title)).toEqual(['Like A Virgin']); expect(t.forgotten[0].kexpEver).toBe(1);
  expect(t.early).toEqual([expect.objectContaining({ title: 'Dog Days Are Over', kexpFirst: '2009-01-10', first_week: '2010-05-01', plays: 2 })]);
  // Early ears: John Richards played both Florence (one artist, two spellings) and The Police before they charted, and first
  expect(t.ears).toEqual([expect.objectContaining({ dj: 'John Richards', artists: 2, first: 2 })]);
  expect(t.ears[0].examples.map(x => x.charted).sort()).toEqual(['1983-06-18', '2010-05-01']);
  expect(t.lifespans.map(r => r.decade)).toEqual(['1980s', '1990s', '2010s']);
  expect(t.lifespans[0]).toMatchObject({ songs: 2, numberOnes: 2 });
  expect(await J('/trends/first?artist=Florence%20and%20the%20Machine&song=Dog%20Days%20Are%20Over')).toMatchObject({ hosts: 'John Richards' });
});

test('the page', async ({ page }) => {
  const errs = []; page.on('pageerror', e => errs.push(String(e)));
  await page.goto(B + '/#view-trends'); await expect(page.locator('#sync')).toBeVisible({ timeout: 10000 });
  await page.locator('.kx-chip[data-v=sleepers]').click();
  await expect(page.locator('.tr-l li').first()).toContainText('Carry the Zero');
  await page.locator('.kx-chip[data-v=early]').click();
  await expect(page.locator('.tr-ears')).toContainText('John Richards');
  await expect(page.locator('.tr-ears tbody tr').first()).toContainText('2 artists');
  await page.getByRole('button', { name: 'Who' }).click();
  await expect(page.locator('.tr-l li').first()).toContainText('John Richards');
  await page.locator('.kx-chip[data-v=lifespans]').click();
  await expect(page.locator('.tr-t tbody tr')).toHaveCount(3);
  expect(errs).toEqual([]);
});

test('time machine: that week\'s charts and what KEXP played those hours, Seattle time', async ({ page }) => {
  const errs = []; page.on('pageerror', e => errs.push(String(e)));
  const k = await J('/kexp?view=between&day=1981-04-30&hour=15&hours=3');
  expect(k.from).toBe('1981-04-30T22:00:00.000Z');                  // 3 pm in Seattle (daylight time)
  expect(k.plays.map(p => p.song)).toEqual(['Roxanne']);
  await page.addInitScript(() => { localStorage.setItem('cadence.p.timemachine.tmDay', '"1983-06-20"'); });
  await page.goto(B + '/#view-timemachine'); await expect(page.locator('#sync')).toBeVisible({ timeout: 10000 });
  await page.getByLabel('Day').fill('1983-06-20'); await page.getByLabel('Day').dispatchEvent('change');
  await expect(page.locator('.tm-c', { hasText: 'Billboard Hot 100' })).toContainText('Every Breath You Take');
  await expect(page.locator('.tm-day')).toHaveText('Monday, June 20, 1983');
  await page.getByLabel('Day').fill('1981-04-30'); await page.getByLabel('Day').dispatchEvent('change');
  await page.getByLabel('KEXP from').selectOption('15');
  await expect(page.locator('.tm-kx')).toContainText('Roxanne');
  await expect(page.locator('.tm-kx')).toContainText('John Richards');
  await page.getByRole('button', { name: 'A year later' }).click();
  await expect(page.locator('.tm-day')).toContainText('1982');
  expect(errs).toEqual([]);
});
