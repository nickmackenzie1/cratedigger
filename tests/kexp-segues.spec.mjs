// KEXP segues (2026-11-30): songs played back to back in the same show more than once, who did it first, a DJ's
// weekly opener left out unless asked for, sets of three or four in the same order, and the Segues tab.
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
const T = d => Math.floor(Date.parse(d) / 1000);
test.beforeAll(async () => {
  fake = createServer((req, res) => { res.writeHead(404); res.end('{}'); });
  await new Promise(r => fake.listen(0, '127.0.0.1', r));
  dir = mkdtempSync(join(tmpdir(), 'cadence-seg-')); const PORT = await freePort(); B = `http://localhost:${PORT}`;
  const k = new DatabaseSync(join(dir, 'kexp.db'));
  k.exec(`CREATE TABLE kexp_plays (id INTEGER PRIMARY KEY, airdate INTEGER NOT NULL, artist TEXT, song TEXT, album TEXT, label TEXT, release_date TEXT, rotation TEXT, comment TEXT, live INTEGER, local INTEGER, request INTEGER, image TEXT, show_id INTEGER);
    CREATE TABLE kexp_shows (id INTEGER PRIMARY KEY, program TEXT, tags TEXT, hosts TEXT, start INTEGER, tagline TEXT, image TEXT);
    CREATE TABLE kexp_meta (k TEXT PRIMARY KEY, v TEXT); INSERT INTO kexp_meta VALUES ('fix_airbreak', '1'), ('fix_inclusive', '1');`);
  const show = k.prepare('INSERT INTO kexp_shows (id, program, hosts) VALUES (?, ?, ?)'), ins = k.prepare('INSERT INTO kexp_plays (airdate, artist, song, show_id) VALUES (?, ?, ?, ?)');
  const play = (start, sid, songs) => songs.forEach(([a, s], i) => ins.run(start + i * 240, a, s, sid));
  show.run(1, 'The Afternoon Show', 'Cheryl Waters'); show.run(2, 'The Morning Show', 'John Richards'); show.run(3, 'Sonarchy', 'Jim Beckmann');
  // the segue: Cheryl Waters in 2009, John Richards in 2014 (with "the" spelled differently), and a set of three twice
  play(T('2009-03-04T21:00:00Z'), 1, [['Radiohead', 'Reckoner'], ['Bon Iver', 'Skinny Love'], ['Fleet Foxes', 'Mykonos']]);
  play(T('2014-06-10T15:00:00Z'), 2, [['radiohead', 'Reckoner'], ['Bon Iver', 'Skinny love'], ['Fleet Foxes', 'Mykonos']]);
  // a weekly opener: one DJ, the same two songs, three weeks running
  for (let w = 0; w < 3; w++) play(T('2020-01-05T06:00:00Z') + w * 7 * 86400, 3, [['Sonic Youth', 'Theme'], ['Sonic Youth', 'Teen Age Riot']]);
  // not a segue: the same songs an hour apart
  ins.run(T('2015-01-01T10:00:00Z'), 'Radiohead', 'Reckoner', 2); ins.run(T('2015-01-01T11:00:00Z'), 'Bon Iver', 'Skinny Love', 2);
  k.close();
  server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server.js'], { env: { ...process.env, PORT: String(PORT), DATA_DIR: dir, KEXP_LOG: '1', KEXP_API: `http://127.0.0.1:${fake.address().port}`, KEXP_BACKFILL_DAYS: '0', RADIO_HISTORY: '0', STATIONS: '0' }, stdio: 'ignore' });
  for (let i = 0; i < 150; i++) { try { if ((await fetch(B + '/api/health')).ok) break; } catch {} await new Promise(r => setTimeout(r, 100)); }
});
test.afterAll(() => { server && server.kill(); fake && fake.close(); rmSync(dir, { recursive: true, force: true }); });
const J = async q => (await fetch(B + '/api/radio/kexp-segues' + q)).json();

test('pairs, who did them first, the weekly opener left out, and sets', async () => {
  test.setTimeout(60000);
  expect((await J('')).building).toBe(true);
  expect((await (await fetch(B + '/api/radio/kexp-segues/build', { method: 'POST' })).json()).note).toMatch(/^KEXP segues: \d+ pairs/);
  const all = await J('?many=0');
  const top = all.pairs.map(p => p.songs.map(s => s.song).join(' > '));
  expect(top).toContain('Reckoner > Skinny Love'); expect(top).toContain('Skinny Love > Mykonos'); expect(top).toContain('Theme > Teen Age Riot');
  const rk = all.pairs.find(p => p.songs[0].song === 'Reckoner');
  expect(rk).toMatchObject({ n: 2, djs: 2, firstBy: 'Cheryl Waters', firstShow: 'The Afternoon Show' });
  expect(rk.first.slice(0, 4)).toBe('2009'); expect(rk.last.slice(0, 4)).toBe('2014');
  // by more than one DJ (the default): the weekly opener drops out
  expect((await J('')).pairs.map(p => p.songs[1].song)).not.toContain('Teen Age Riot');
  const sets = (await J('?view=sets')).sets;
  expect(sets[0].songs.map(s => s.song)).toEqual(['Reckoner', 'Skinny Love', 'Mykonos']);
  const who = await J(`/who?a1=Radiohead&s1=Reckoner&a2=Bon%20Iver&s2=Skinny%20Love`);
  expect(who.map(w => w.hosts)).toEqual(['Cheryl Waters', 'John Richards']);
  const ar = await J('/around?artist=Bon%20Iver&song=Skinny%20Love');
  expect(ar.into[0].songs[0].song).toBe('Reckoner'); expect(ar.outOf[0].songs[1].song).toBe('Mykonos');
});

test('the Segues tab on KEXP history', async ({ page }) => {
  const errs = []; page.on('pageerror', e => errs.push(String(e)));
  await page.goto(B + '/#view-kexp-history'); await expect(page.locator('#sync')).toBeVisible({ timeout: 10000 });
  await page.locator('.kx-chip[data-v=segues]').click();
  const row = page.locator('.kx-seg li', { hasText: 'Reckoner' }).first();
  await expect(row).toContainText('first by Cheryl Waters in 2009', { timeout: 10000 });
  await row.getByRole('button', { name: 'Who and when' }).click();
  await expect(row.locator('.kx-who li')).toHaveCount(2);
  await page.locator('.kx-chip[data-v=sets]').click();
  await expect(page.locator('.kx-seg li').first()).toContainText('Mykonos');
  expect(errs).toEqual([]);
});
