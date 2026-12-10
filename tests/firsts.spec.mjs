// Heard it first and Early ears (2026-12-09): KEXP's first play of a song or artist next to each other station's first
// play and each chart's first week (only where that history here starts earlier); this week's KEXP songs nobody else has.
import { test, expect } from '@playwright/test';
import { createServer as netServer } from 'node:net';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
const freePort = () => new Promise(r => { const s = netServer().listen(0, () => { const p = s.address().port; s.close(() => r(p)); }); });
let B, server, dir;
const T = d => Math.floor(Date.parse(d) / 1000);
test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'cadence-firsts-')); const PORT = await freePort(); B = `http://localhost:${PORT}`;
  const now = Math.floor(Date.now() / 1000);
  const k = new DatabaseSync(join(dir, 'kexp.db'));
  k.exec(`CREATE TABLE kexp_plays (id INTEGER PRIMARY KEY, airdate INTEGER NOT NULL, artist TEXT, song TEXT, album TEXT, label TEXT, release_date TEXT, rotation TEXT, comment TEXT, live INTEGER, local INTEGER, request INTEGER, image TEXT, show_id INTEGER);
    CREATE TABLE kexp_shows (id INTEGER PRIMARY KEY, program TEXT, tags TEXT, hosts TEXT, start INTEGER, tagline TEXT, image TEXT);
    CREATE TABLE kexp_meta (k TEXT PRIMARY KEY, v TEXT); INSERT INTO kexp_meta VALUES ('fix_airbreak', '1'), ('fix_inclusive', '1');`);
  k.prepare('INSERT INTO kexp_shows (id, program, hosts) VALUES (?, ?, ?)').run(1, 'The Morning Show', 'John Richards, Owen Murphy');
  const ins = k.prepare('INSERT INTO kexp_plays (airdate, artist, song, show_id) VALUES (?, ?, ?, ?)');
  ins.run(T('2020-01-01T18:00:00Z'), 'Old Band', 'Old Song', null);                       // where the saved history starts
  ins.run(T('2021-06-15T16:00:00Z'), 'Wet Leg', 'Chaise Longue', 1);                      // KEXP's first play
  ins.run(T('2021-06-20T16:00:00Z'), 'Wet Leg', 'Chaise Longue', null);
  for (let i = 0; i < 2; i++) ins.run(now - 86400 * (i + 1), 'Wet Leg', 'Chaise Longue', null);   // this week, but the Current has it
  for (let i = 0; i < 3; i++) ins.run(now - 86400 * (i + 1) - 600, 'New Band', 'Fresh', null);    // this week, nobody else
  ins.run(now - 3600, 'Pinback', 'AFK', null);                                            // once: not enough
  for (let i = 0; i < 5; i++) ins.run(now - 7200 * (i + 1), 'KEXP', 'Station ID', null);  // talk
  k.close();
  const s = new DatabaseSync(join(dir, 'stations.db'));
  s.exec(`CREATE TABLE st_plays (id INTEGER PRIMARY KEY, station TEXT NOT NULL, at INTEGER NOT NULL, artist TEXT, song TEXT, album TEXT, year INTEGER, label TEXT, show TEXT, src_id TEXT, extra TEXT);
    CREATE INDEX st_plays_artist ON st_plays(artist COLLATE NOCASE);
    CREATE TABLE st_meta (k TEXT PRIMARY KEY, v TEXT);
    CREATE TABLE st_counts (station TEXT PRIMARY KEY, n INTEGER NOT NULL, first INTEGER, last INTEGER) WITHOUT ROWID;
    CREATE TABLE st_songs (k TEXT NOT NULL, station TEXT NOT NULL, month TEXT NOT NULL, artist TEXT, song TEXT, plays INTEGER NOT NULL, PRIMARY KEY (k, station, month)) WITHOUT ROWID;
    INSERT INTO st_meta VALUES ('counts_ready', '1');`);
  const sp = s.prepare('INSERT INTO st_plays (station, at, artist, song) VALUES (?, ?, ?, ?)');
  sp.run('mpr:current', T('2020-01-01T00:00:00Z'), 'Someone', 'Something');               // the Current's history starts before KEXP's first play
  sp.run('mpr:current', T('2021-06-29T16:00:00Z'), 'Wet Leg', 'Chaise Longue');           // 14 days after KEXP
  sp.run('mpr:current', T('2021-06-30T16:00:00Z'), 'Wet Leg', 'Chaise Longue');
  sp.run('kcrw:music', T('2022-01-01T00:00:00Z'), 'Wet Leg', 'Chaise Longue');            // KCRW's history starts later: not compared
  s.prepare('INSERT INTO st_counts VALUES (?, ?, ?, ?)').run('mpr:current', 3, T('2020-01-01T00:00:00Z'), T('2021-06-30T16:00:00Z'));
  s.prepare('INSERT INTO st_counts VALUES (?, ?, ?, ?)').run('kcrw:music', 1, T('2022-01-01T00:00:00Z'), T('2022-01-01T00:00:00Z'));
  const ss = s.prepare('INSERT INTO st_songs VALUES (?, ?, ?, ?, ?, ?)');
  ss.run('someone|something', 'mpr:current', '2020-01', 'Someone', 'Something', 1);
  ss.run('wet leg|chaise longue', 'mpr:current', '2021-06', 'Wet Leg', 'Chaise Longue', 2);
  ss.run('wet leg|chaise longue', 'kcrw:music', '2022-01', 'Wet Leg', 'Chaise Longue', 1);
  s.close();
  const c = new DatabaseSync(join(dir, 'charts.db'));
  c.exec(`CREATE TABLE ch_entries (chart TEXT NOT NULL, week TEXT NOT NULL, pos INTEGER NOT NULL, title TEXT, artist TEXT, k TEXT, ak TEXT, last INTEGER, peak INTEGER, weeks INTEGER, PRIMARY KEY (chart, week, pos)) WITHOUT ROWID;
    CREATE TABLE ch_songs (chart TEXT NOT NULL, k TEXT NOT NULL, ak TEXT, title TEXT, artist TEXT, peak INTEGER, peak_week TEXT, first_week TEXT, last_week TEXT, weeks INTEGER, PRIMARY KEY (chart, k)) WITHOUT ROWID;
    INSERT INTO ch_entries (chart, week, pos, title, artist) VALUES ('uk_singles', '2020-01-03', 1, 'Old', 'Old');
    INSERT INTO ch_songs VALUES ('uk_singles', 'wet leg|chaise longue', 'wet leg', 'Chaise Longue', 'Wet Leg', 56, '2022-02-04', '2022-02-04', '2022-02-11', 2);`);
  c.close();
  const env = { ...process.env, DATA_DIR: dir, KEXP_LOG: '1', KEXP_LOG_DELAY: '99999999', KEXP_API: 'http://127.0.0.1:9', NO_COUNTRY: '0' };
  server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server.js'], { env: { ...env, PORT: String(PORT), KEXP_BACKFILL_DAYS: '0', RADIO_HISTORY: '0', STATIONS: '0' }, stdio: 'ignore' });
  for (let i = 0; i < 150; i++) { try { if ((await fetch(B + '/api/health')).ok) break; } catch {} await new Promise(r => setTimeout(r, 100)); }
});
test.afterAll(() => { server && server.kill(); rmSync(dir, { recursive: true, force: true }); });
const J = async q => (await fetch(B + '/api/radio/kexp?' + q)).json();

test('heard it first: a song, against stations and charts whose history starts earlier', async () => {
  const r = await J('view=first&artist=Wet%20Leg&song=Chaise%20Longue');
  expect(r.kexp).toMatchObject({ first: '2021-06-15T16:00:00.000Z', program: 'The Morning Show', dj: 'John Richards', fromStart: false });
  expect(r.others.map(x => [x.name, x.days, x.peak])).toEqual([['89.3 The Current', 14, null], ['UK Official Singles Chart', 233, 56]]);
  expect(r.later).toBe(1);   // KCRW: its history here starts after KEXP's first play
  const a = await J('view=first&artist=wet%20leg');   // an artist, any spelling
  expect(a.kexp).toMatchObject({ song: 'Chaise Longue', dj: 'John Richards' });
  expect(a.others[0]).toMatchObject({ name: '89.3 The Current', days: 14, song: 'Chaise Longue' });
  // already there when the history starts: not called a first play
  expect((await J('view=first&artist=Old%20Band')).kexp.fromStart).toBe(true);
});

test('early ears: this week\'s songs no other station or chart has', async ({ page }) => {
  const r = await J('view=early&days=7');
  expect(r.list.map(x => [x.song, x.plays])).toEqual([['Fresh', 3]]);
  expect(r.stations).toBe(2);
  await page.goto(B + '/#view-kexp-history'); await expect(page.locator('#sync')).toBeVisible({ timeout: 10000 });
  await page.getByRole('tab', { name: 'New to KEXP' }).click();
  await expect(page.getByRole('heading', { name: 'Early ears' })).toBeVisible();
  await page.locator('.kx-row', { hasText: 'Fresh' }).first().click();
  await expect(page.locator('.kx-first')).toContainText('No other station or chart we keep had this song before then, or since.');
  // a song with others to compare: the gap, in plain words
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByRole('tab', { name: 'Search' }).click();
  await page.locator('#kx-q').fill('Chaise'); await page.locator('#kx-q').press('Enter');
  await page.getByRole('tab', { name: 'By song' }).click();
  await page.locator('.kx-row', { hasText: 'Chaise Longue' }).first().click();
  await expect(page.locator('.kx-first')).toContainText('with John Richards');
  await expect(page.locator('.kx-fl')).toContainText('89.3 The Current 2 weeks later');
  await expect(page.locator('.kx-fl')).toContainText('UK Official Singles Chart 8 months later · peaked at 56');
  await expect(page.locator('.kx-first')).toContainText("1 more station or chart has it too, but their history here starts after KEXP's first play");
});
