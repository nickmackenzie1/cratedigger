// Marrying the data (2026-12-09): one song across KEXP, the other stations, every chart, the year-end lists, on the
// song page and the artist page.
import { test, expect } from '@playwright/test';
import { createServer as netServer } from 'node:net';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
const freePort = () => new Promise(r => { const s = netServer().listen(0, () => { const p = s.address().port; s.close(() => r(p)); }); });
const T = d => Math.floor(Date.parse(d) / 1000);
let B, server, dir;
test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'cadence-facts-')); const PORT = await freePort(); B = `http://localhost:${PORT}`;
  const k = new DatabaseSync(join(dir, 'kexp.db'));
  k.exec(`CREATE TABLE kexp_plays (id INTEGER PRIMARY KEY, airdate INTEGER NOT NULL, artist TEXT, song TEXT, album TEXT, label TEXT, release_date TEXT, rotation TEXT, comment TEXT, live INTEGER, local INTEGER, request INTEGER, image TEXT, show_id INTEGER);
    CREATE TABLE kexp_shows (id INTEGER PRIMARY KEY, program TEXT, tags TEXT, hosts TEXT, start INTEGER, tagline TEXT, image TEXT);
    CREATE TABLE kexp_meta (k TEXT PRIMARY KEY, v TEXT); INSERT INTO kexp_meta VALUES ('fix_airbreak', '1'), ('fix_inclusive', '1');
    INSERT INTO kexp_shows VALUES (1, 'The Morning Show', NULL, 'John Richards', NULL, NULL, NULL);`);
  const ins = k.prepare('INSERT INTO kexp_plays (airdate, artist, song, album, show_id) VALUES (?, ?, ?, ?, ?)');
  ins.run(T('2020-01-01T18:00:00Z'), 'Old Band', 'Old Song', 'Old', null);
  ins.run(T('2021-06-15T16:00:00Z'), 'Wet Leg', 'Chaise Longue', 'Wet Leg', 1); ins.run(T('2021-07-15T16:00:00Z'), 'Wet Leg', 'Chaise Longue', 'Wet Leg', null);
  for (let i = 0; i < 9; i++) ins.run(Math.floor(Date.now() / 1000) - 86400 * (i + 2), 'DIIV', 'Soul-net', 'Zirp!', null);   // KEXP's recent rotation
  k.exec(`CREATE TABLE kexp_songs (k TEXT PRIMARY KEY, artist TEXT, song TEXT, plays INTEGER NOT NULL, first_at INTEGER, last_at INTEGER) WITHOUT ROWID;
    INSERT INTO kexp_songs VALUES ('wet leg|chaise longue', 'Wet Leg', 'Chaise Longue', 2, ${T('2021-06-15T16:00:00Z')}, ${T('2021-07-15T16:00:00Z')});`);
  k.close();
  const s = new DatabaseSync(join(dir, 'stations.db'));
  s.exec(`CREATE TABLE st_plays (id INTEGER PRIMARY KEY, station TEXT NOT NULL, at INTEGER NOT NULL, artist TEXT, song TEXT, album TEXT, year INTEGER, label TEXT, show TEXT, src_id TEXT, extra TEXT);
    CREATE TABLE st_meta (k TEXT PRIMARY KEY, v TEXT); CREATE TABLE st_counts (station TEXT PRIMARY KEY, n INTEGER NOT NULL, first INTEGER, last INTEGER) WITHOUT ROWID; INSERT INTO st_meta VALUES ('counts_ready', '1');`);
  s.prepare('INSERT INTO st_plays (station, at, artist, song) VALUES (?, ?, ?, ?)').run('mpr:current', T('2019-01-01T00:00:00Z'), 'Someone', 'Else');
  for (const d of ['2021-06-29', '2021-07-02', '2021-08-10']) s.prepare('INSERT INTO st_plays (station, at, artist, song, album) VALUES (?, ?, ?, ?, ?)').run('mpr:current', T(d + 'T16:00:00Z'), 'Wet Leg', 'Chaise Longue', 'Wet Leg');
  // three plays this week by an artist the stations never played before: a Radar signal
  for (let i = 0; i < 3; i++) s.prepare('INSERT INTO st_plays (station, at, artist, song) VALUES (?, ?, ?, ?)').run(i ? 'kcrw:music' : 'mpr:current', Math.floor(Date.now() / 1000) - 86400 * (i + 1), 'Brand New Act', 'First Single');
  s.prepare('INSERT INTO st_counts VALUES (?, ?, ?, ?)').run('mpr:current', 4, T('2019-01-01T00:00:00Z'), T('2021-08-10T16:00:00Z'));
  s.close();
  const c = new DatabaseSync(join(dir, 'charts.db'));
  c.exec(`CREATE TABLE ch_entries (chart TEXT NOT NULL, week TEXT NOT NULL, pos INTEGER NOT NULL, title TEXT, artist TEXT, k TEXT, ak TEXT, last INTEGER, peak INTEGER, weeks INTEGER, PRIMARY KEY (chart, week, pos)) WITHOUT ROWID;
    CREATE TABLE ch_songs (chart TEXT NOT NULL, k TEXT NOT NULL, ak TEXT, title TEXT, artist TEXT, peak INTEGER, peak_week TEXT, first_week TEXT, last_week TEXT, weeks INTEGER, PRIMARY KEY (chart, k)) WITHOUT ROWID;
    INSERT INTO ch_entries (chart, week, pos, title, artist) VALUES ('uk_singles', '2019-01-04', 1, 'x', 'x'), ('uk_singles', '2022-02-04', 56, 'Chaise Longue', 'Wet Leg'),
      ('nacc', '2026-12-08', 1, 'ZIRP!', 'DIIV'), ('nacc', '2026-12-08', 2, 'The Holy Cross Tigers', 'Twisted Teens');
    INSERT INTO ch_entries (chart, week, pos, title, artist, k) VALUES ('uk_vinyl_albums', '${new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10)}', 3, 'Zirp!', 'DIIV', 'diiv|zirp'), ('uk_vinyl_albums', '${new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10)}', 9, 'Only Vinyl', 'Wax Band', 'wax band|only vinyl');
    INSERT INTO ch_songs VALUES ('uk_singles', 'wet leg|chaise longue', 'wet leg', 'Chaise Longue', 'Wet Leg', 56, '2022-02-04', '2022-02-04', '2022-02-11', 2),
      ('uk_albums', 'wet leg|wet leg', 'wet leg', 'Wet Leg', 'Wet Leg', 1, '2022-04-15', '2022-04-15', '2022-06-01', 8);`);
  c.close();
  const y = new DatabaseSync(join(dir, 'yearlists.db'));
  y.exec(`CREATE TABLE yl_sites (id TEXT PRIMARY KEY, name TEXT NOT NULL, start TEXT NOT NULL, mine INTEGER NOT NULL DEFAULT 0, off INTEGER NOT NULL DEFAULT 0, last INTEGER, note TEXT);
    CREATE TABLE yl_pages (url TEXT PRIMARY KEY, site TEXT NOT NULL, year INTEGER NOT NULL, title TEXT, kind TEXT, status TEXT NOT NULL DEFAULT 'todo', how TEXT, entries INTEGER, ranked INTEGER, dropped INTEGER, found INTEGER, read_at INTEGER, note TEXT);
    CREATE TABLE yl_entries (url TEXT NOT NULL, n INTEGER NOT NULL, pos INTEGER, artist TEXT NOT NULL, title TEXT NOT NULL, extra TEXT, kind TEXT, ak TEXT, k TEXT, PRIMARY KEY (url, n)) WITHOUT ROWID;
    INSERT INTO yl_sites (id, name, start) VALUES ('npr.org', 'NPR Music', '[]');
    INSERT INTO yl_pages (url, site, year, title, kind, status) VALUES ('https://npr.example/best-2022', 'npr.org', 2022, 'The 50 Best Albums of 2022', 'albums', 'read');
    INSERT INTO yl_entries VALUES ('https://npr.example/best-2022', 1, 7, 'Wet Leg', 'Wet Leg', NULL, 'albums', 'wet leg', 'wet leg|wet leg');
    INSERT INTO yl_sites (id, name, start) VALUES ('pitchfork.com', 'Pitchfork', '[]');
    INSERT INTO yl_pages (url, site, year, title, kind, status) VALUES ('https://npr.example/best-now', 'npr.org', ${new Date().getUTCMonth() >= 5 ? new Date().getUTCFullYear() : new Date().getUTCFullYear() - 1}, 'Best albums', 'albums', 'read'),
      ('https://pf.example/best-now', 'pitchfork.com', ${new Date().getUTCMonth() >= 5 ? new Date().getUTCFullYear() : new Date().getUTCFullYear() - 1}, 'Best albums', 'albums', 'read');
    INSERT INTO yl_entries VALUES ('https://npr.example/best-now', 1, 2, 'DIIV', 'Zirp!', NULL, 'albums', 'diiv', 'diiv|zirp'), ('https://pf.example/best-now', 1, 5, 'DIIV', 'Zirp!', NULL, 'albums', 'diiv', 'diiv|zirp');`);
  y.close();
  server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server.js'], { env: { ...process.env, DATA_DIR: dir, PORT: String(PORT), KEXP_LOG: '1', KEXP_LOG_DELAY: '99999999', KEXP_BACKFILL_DAYS: '0', RADIO_HISTORY: '0', STATIONS: '0', CHARTS: '0', YL: '0', YL_BUILTIN: '0', KEXP_API: 'http://127.0.0.1:9' }, stdio: 'ignore' });
  for (let i = 0; i < 150; i++) { try { if ((await fetch(B + '/api/health')).ok) break; } catch {} await new Promise(r => setTimeout(r, 100)); }
});
test.afterAll(() => { server && server.kill(); rmSync(dir, { recursive: true, force: true }); });

test('a song across every source: stations, charts (song and album), year-end lists', async () => {
  const f = await (await fetch(B + '/api/radio/facts/song?artist=Wet%20Leg&title=Chaise%20Longue')).json();
  expect(f.album).toBe('Wet Leg');                                              // the album KEXP's plays name
  expect(f.stations.map(s => [s.id, s.plays, s.first, s.last])).toEqual([['mpr:current', 3, '2021-06', '2021-08']]);
  expect(f.charts.map(c => [c.chart, c.what, c.peak])).toEqual([['uk_singles', 'song', 56], ['uk_albums', 'album', 1]]);
  expect(f.lists).toEqual([expect.objectContaining({ pos: 7, site: 'NPR Music', year: 2022, kind: 'albums' })]);
  const a = await (await fetch(B + '/api/radio/facts/artist?artist=wet%20leg')).json();
  expect(a.lists.map(l => l.title)).toEqual(['Wet Leg']);
});

test('the song page shows them', async ({ page }) => {
  await page.goto(B + '/#view-radar'); await expect(page.locator('#sync')).toBeVisible({ timeout: 10000 });
  await page.evaluate(() => window.CadenceSong.open('Wet Leg', 'Chaise Longue'));
  await expect(page.locator('.so-sec', { hasText: 'Heard it first' })).toContainText('with John Richards');
  await expect(page.locator('.so-sec', { hasText: 'Heard it first' })).toContainText('89.3 The Current2 weeks later'.replace('Current2', 'Current 2'));
  await expect(page.locator('.so-sec', { hasText: 'On other stations' })).toContainText('3 plays');
  await expect(page.locator('.so-sec', { hasText: 'On the charts' })).toContainText('the album Wet Leg · peaked at #1');
  await expect(page.locator('.so-sec', { hasText: 'On year-end lists' })).toContainText('#7 The 50 Best Albums of 2022');
});

test("a record across the sources, chart rows with KEXP's lead, and Radar's new sources", async () => {
  const a = await (await fetch(B + '/api/radio/facts/album?artist=Wet%20Leg&album=Wet%20Leg')).json();
  expect(a.kexp.plays).toBe(2);
  expect(a.stations.map(s => [s.id, s.plays])).toEqual([['mpr:current', 3]]);
  expect(a.charts.map(c => [c.chart, c.peak])).toEqual([['uk_albums', 1]]);
  expect(a.lists.map(l => l.pos)).toEqual([7]);
  const w = await (await fetch(B + '/api/radio/charts/week?chart=uk_singles&date=2022-02-06')).json();
  expect(w.list.find(r => r.title === 'Chaise Longue').kexp).toMatchObject({ lead: 234 });   // KEXP had it 234 days before it charted
  const { execFileSync } = await import('node:child_process');
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', `
    const { SOURCES } = await import('./server/services/radar/lib/sources.mjs');
    console.log(JSON.stringify({ nacc: await SOURCES.nacc.fetch(), st: await SOURCES.stations.fetch() }));`], { env: { ...process.env, DATA_DIR: dir }, encoding: 'utf8' });
  const r = JSON.parse(out.trim().split('\n').at(-1));
  expect(r.nacc.map(x => [x.rank, x.artist, x.title])).toEqual([[1, 'DIIV', 'ZIRP!'], [2, 'Twisted Teens', 'The Holy Cross Tigers']]);
  expect(r.st.map(x => [x.artist, x.metric])).toEqual([['Brand New Act', 3]]);   // Wet Leg was played before this week: not new
});

test("an artist's journey: every first, in date order", async () => {
  const j = await (await fetch(B + '/api/radio/kexp?view=journey&artist=Wet%20Leg')).json();
  expect(j.events.map(e => [e.date, e.kind, e.text])).toEqual([
    ['2021-06-15', 'kexp', 'KEXP played them for the first time'],
    ['2021-06-29', 'station', 'First played on 89.3 The Current'],
    ['2022-02-04', 'chart', 'Entered the UK Official Singles Chart'],
    ['2022-04-15', 'chart', 'Entered the UK Official Albums Chart'],
    ['2022-12-31', 'lists', 'On 1 year-end list for 2022']]);
  expect(j.events[0].detail).toBe('Chaise Longue · The Morning Show · with John Richards');
  expect(j.events[3].late).toBe(true);   // no UK albums week here before KEXP's first play
});

test('records worth hunting: where the lists, the vinyl chart and KEXP agree', async () => {
  const h = await (await fetch(B + '/api/radar/records/hunting')).json();
  expect(h.list.map(r => r.title)).toEqual(['Zirp!', 'Only Vinyl']);                         // agreeing puts it first
  expect(h.list[0]).toMatchObject({ lists: 2, best: 2, vinyl: { peak: 3, weeks: 1 }, kexp: 9 });
});
