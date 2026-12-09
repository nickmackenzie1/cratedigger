// DJ pages and On this day (2026-12-09): a DJ's hours, habits, signature songs, repeat segues and own words, worked
// out weekly; every year's plays on a date; the days one artist took over the station. Country left out.
import { test, expect } from '@playwright/test';
import { createServer } from 'node:http';
import { createServer as netServer } from 'node:net';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
const freePort = () => new Promise(r => { const s = netServer().listen(0, () => { const p = s.address().port; s.close(() => r(p)); }); });
let fake, B, server, dir;
const T = d => Math.floor(Date.parse(d) / 1000);
test.beforeAll(async () => {
  // a fake KEXP (nothing) and a fake Navidrome holding one song: Pinback's "AFK"
  fake = createServer((req, res) => {
    if (req.url.startsWith('/rest/search3')) { res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ 'subsonic-response': { status: 'ok', searchResult3: { song: new URL(req.url, 'http://x').searchParams.get('songOffset') === '0' ? [{ id: 'nd1', title: 'AFK', artist: 'Pinback', album: 'Summer in Abaddon', duration: 240 }] : [] } } })); }
    res.writeHead(404); res.end('{}');
  });
  await new Promise(r => fake.listen(0, '127.0.0.1', r));
  dir = mkdtempSync(join(tmpdir(), 'cadence-djs-')); const PORT = await freePort(); B = `http://localhost:${PORT}`;
  const k = new DatabaseSync(join(dir, 'kexp.db'));
  k.exec(`CREATE TABLE kexp_plays (id INTEGER PRIMARY KEY, airdate INTEGER NOT NULL, artist TEXT, song TEXT, album TEXT, label TEXT, release_date TEXT, rotation TEXT, comment TEXT, live INTEGER, local INTEGER, request INTEGER, image TEXT, show_id INTEGER);
    CREATE TABLE kexp_shows (id INTEGER PRIMARY KEY, program TEXT, tags TEXT, hosts TEXT, start INTEGER, tagline TEXT, image TEXT);
    CREATE TABLE kexp_meta (k TEXT PRIMARY KEY, v TEXT); INSERT INTO kexp_meta VALUES ('fix_airbreak', '1'), ('fix_inclusive', '1');`);
  const show = k.prepare('INSERT INTO kexp_shows (id, program, hosts) VALUES (?, ?, ?)');
  const ins = k.prepare('INSERT INTO kexp_plays (airdate, artist, song, show_id, local, request, comment) VALUES (?, ?, ?, ?, ?, ?, ?)');
  show.run(1, 'The Midday Show', 'Cheryl Waters'); show.run(2, 'Variety Mix', 'Kevin Cole'); show.run(3, "Swingin' Doors", 'Don Slack');
  // Cheryl Waters, 20 middays in 2019 (11am Seattle = 19:00 UTC in winter): her segue every day, a local song, a note
  for (let i = 0; i < 20; i++) {
    const t = T('2019-01-07T19:00:00Z') + i * 86400;
    ins.run(t, 'Pinback', 'AFK', 1, 0, 0, i === 19 ? 'A San Diego band; this record came out on Touch and Go in 2004, the same year they toured with Modest Mouse.' : null);
    ins.run(t + 240, 'Slint', 'Good Morning, Captain', 1, 0, 0, i === 18 ? 'Tickets on sale now at https://example.com' : null);
    ins.run(t + 600, 'Tacocat', 'Bridge to Hawaii', 1, 1, 0, null);
    ins.run(t + 900, 'Band ' + i, 'Song ' + i, 1, 0, 1, null);
  }
  // Kevin Cole plays Slint now and then (so it isn't all hers)
  for (let i = 0; i < 4; i++) ins.run(T('2019-03-01T01:00:00Z') + i * 86400, 'Slint', 'Good Morning, Captain', 2, 0, 0, null);
  // a country show and a country artist: never on the page
  for (let i = 0; i < 20; i++) ins.run(T('2019-01-08T02:00:00Z') + i * 86400, 'Zach Top', 'Cold Beer & Country Music', 3, 0, 0, null);
  // 2018-08-16, Seattle: Aretha Franklin all day (30 of 60 songs, 10 hours), and the same date in 2017
  for (let h = 0; h < 10; h++) for (let j = 0; j < 6; j++) ins.run(T('2018-08-16T14:00:00Z') + h * 3600 + j * 500, j % 2 ? 'Aretha Franklin' : 'Other ' + h, j % 2 ? 'Respect' : 'x' + j, null, 0, 0, null);
  ins.run(T('2017-08-16T18:00:00Z'), 'Spoon', 'The Underdog', null, 0, 0, null);
  ins.run(T('2017-08-17T08:30:00Z'), 'Not That Day', 'After Midnight', null, 0, 0, null);   // 1:30am on the 17th in Seattle
  // a weekly ritual: Morphine's "Thursday" on 100 Thursdays (9am Seattle), and once on a Monday
  for (let w = 0; w < 100; w++) ins.run(T('2010-01-07T17:00:00Z') + w * 7 * 86400, 'Morphine', 'Thursday', null, 0, 0, null);
  ins.run(T('2012-03-05T17:00:00Z'), 'Morphine', 'Thursday', null, 0, 0, null);
  k.close();
  writeFileSync(join(dir, 'no-country.json'), JSON.stringify({ artists: ['zach top'], names: { 'zach top': 'Zach Top' }, v: 2 }));
  const env = { ...process.env, DATA_DIR: dir, KEXP_LOG: '1', KEXP_LOG_DELAY: '99999999', KEXP_API: `http://127.0.0.1:${fake.address().port}`, KEXP_DJS_MIN: '10', NO_COUNTRY: '0' };
  const b = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', '-e', `
    require('./server/services/kexp-log.js').open();
    require('./server/services/kexp-djs.js').build().then(r => { console.log(JSON.stringify(r)); process.exit(0); }, e => { console.error(e); process.exit(1); });`], { env, encoding: 'utf8' });
  if (b.status) throw new Error(b.stderr);
  expect(JSON.parse(b.stdout.trim().split('\n').pop()).note).toBe('DJ pages for 1 DJs; 1 days one artist took over; 1 show themes and weekly rituals')   // Kevin Cole's 4 plays are too few; the country show's DJ none;
  server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server.js'], { env: { ...env, PORT: String(PORT), KEXP_BACKFILL_DAYS: '0', RADIO_HISTORY: '0', STATIONS: '0', NAVIDROME_URL: `http://127.0.0.1:${fake.address().port}`, NAVIDROME_USER: 'stereo', NAVIDROME_PASSWORD: 'x' }, stdio: 'ignore' });
  for (let i = 0; i < 150; i++) { try { if ((await fetch(B + '/api/health')).ok) break; } catch {} await new Promise(r => setTimeout(r, 100)); }
});
test.afterAll(() => { server && server.kill(); fake && fake.close(); rmSync(dir, { recursive: true, force: true }); });
const J = async q => (await fetch(B + '/api/radio/kexp?' + q)).json();

test('a DJ: hours, habits, signature songs, segues, own words', async () => {
  const r = await J('view=djstats&dj=Cheryl%20Waters');
  expect(r.plays).toBe(80);
  expect(r.hours.indexOf(Math.max(...r.hours))).toBe(11);                       // 11am Seattle time
  expect(r.local).toBeCloseTo(0.25); expect(r.request).toBeCloseTo(0.25);
  // AFK is all hers; Slint's song is 20 of 24 known-DJ plays (83%); both played at least 15 times
  expect(r.signatures.map(s => [s.song, s.plays, Math.round(s.share * 100)])).toEqual([['AFK', 20, 100], ['Bridge to Hawaii', 20, 100], ['Good Morning, Captain', 20, 83]]);
  expect(r.segues[0]).toMatchObject({ s1: 'AFK', s2: 'Good Morning, Captain', n: 20 });
  // her own words, the announcement with a link left out
  expect(r.said.map(c => c.comment)).toEqual([expect.stringContaining('A San Diego band')]);
  // the country show's DJ never gets a page
  expect((await J('view=djstats&dj=Don%20Slack')).none).toBe(true);
});

test('on this day, and the days one artist took over', async () => {
  const r = await J('view=day&md=08-16');
  expect(r.years.map(y => [y.year, y.plays])).toEqual([[2018, 60], [2017, 1]]);   // the 1:30am play belongs to the 17th
  expect(r.days).toEqual([{ day: '2018-08-16', artist: 'Aretha Franklin', plays: 30, total: 60, hours: 10, died: null }]);
  expect((await J('view=bigdays')).map(x => x.artist)).toEqual(['Aretha Franklin']);
});

test('the pages', async ({ page }) => {
  const errs = []; page.on('pageerror', e => errs.push(String(e)));
  await page.goto(B + '/#view-kexp-history'); await expect(page.locator('#sync')).toBeVisible({ timeout: 10000 });
  await page.getByRole('tab', { name: 'On this day' }).click();
  await page.locator('#kx-md').fill('2026-08-16'); await page.locator('#kx-md').dispatchEvent('change');
  await expect(page.locator('.kx-days')).toContainText('Aretha Franklin');
  await expect(page.locator('.kx-days')).toContainText('30 of 60 songs (50%), across 10 hours');
  await page.getByRole('tab', { name: 'Biggest days' }).click();
  await expect(page.locator('.kx-days li')).toHaveCount(1);
  // a DJ's page
  await page.getByRole('tab', { name: 'Top' }).click();
  await page.getByRole('tab', { name: 'DJs' }).click();
  await page.getByRole('tab', { name: 'All time' }).click();
  await page.locator('.kx-row', { hasText: 'Cheryl Waters' }).first().click();   // she's also in "Closest to your library"
  await expect(page.locator('.kx-habits')).toContainText('Plays most at 11 AM Seattle time');
  await expect(page.getByRole('heading', { name: 'Their signature songs' })).toBeVisible();
  await expect(page.locator('.kx-said')).toContainText('A San Diego band');
  await expect(page.getByRole('heading', { name: 'You and Cheryl Waters' })).toBeVisible();   // matched with the fake Navidrome
  await expect(page.locator('body')).not.toContainText('Zach Top');
  expect(errs).toEqual([]);
});

// Rituals (2026-12-09): a song played mostly on one weekday is a weekly ritual, labelled on the Top songs list
test('weekly rituals are found and labelled', async ({ page }) => {
  expect(await J('view=rituals')).toEqual([expect.objectContaining({ artist: 'Morphine', song: 'Thursday', kind: 'weekly', weekday: 4, plays: 101 })]);
  await page.goto(B + '/#view-kexp-history'); await expect(page.locator('#sync')).toBeVisible({ timeout: 10000 });
  await page.getByRole('tab', { name: 'Top' }).click(); await page.getByRole('tab', { name: 'Songs' }).click(); await page.getByRole('tab', { name: 'All time' }).click();
  await expect(page.locator('.kx-row', { hasText: 'Thursday' }).first()).toContainText('Thursday ritual');
});

// Your DJ (2026-12-09): each DJ matched with your Navidrome library
test('your DJ: the share of their plays that are artists you have, and their songs you don\'t', async ({ page }) => {
  const r = await J('view=yourdj');
  expect(r.list[0]).toMatchObject({ host: 'Cheryl Waters', share: 0.25, shared: [{ artist: 'Pinback', plays: 20 }] });   // 20 of her 80 plays
  expect(r.list[0].missing.map(m => m.song)).not.toContain('AFK');
  expect(r.list[0].missing.map(m => m.song)).toEqual(expect.arrayContaining(['Good Morning, Captain', 'Bridge to Hawaii']));
  await page.goto(B + '/#view-kexp-history'); await expect(page.locator('#sync')).toBeVisible({ timeout: 10000 });
  await page.getByRole('tab', { name: 'Top' }).click(); await page.getByRole('tab', { name: 'DJs' }).click(); await page.getByRole('tab', { name: 'All time' }).click();
  await expect(page.locator('.kx-you')).toContainText('Cheryl Waters');
  await expect(page.locator('.kx-you')).toContainText('25% · you share Pinback');
});
