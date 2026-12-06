// KEXP segues (2026-11-30): songs played back to back in the same show more than once, who did it first, a DJ's
// weekly opener left out unless asked for, sets of three or four in the same order, and the Segues tab.
import { test, expect } from '@playwright/test';
import { createServer } from 'node:http';
import { createServer as netServer } from 'node:net';
import { spawn, spawnSync } from 'node:child_process';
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
  // every pair is kept (not a top list), paged, with how far the history goes
  const one = await J('?many=0&limit=1');
  expect(one.pairs).toHaveLength(1); expect(one.shown).toBe(all.pairs.length); expect(new Date(one.from).getUTCFullYear()).toBe(2009);
  expect((await J('?many=0&limit=1&offset=1')).pairs[0]).toEqual(all.pairs[1]);
  const sets = (await J('?view=sets')).sets;
  expect(sets[0].songs.map(s => s.song)).toEqual(['Reckoner', 'Skinny Love', 'Mykonos']);
  const who = await J(`/who?a1=Radiohead&s1=Reckoner&a2=Bon%20Iver&s2=Skinny%20Love`);
  expect(who.map(w => w.hosts)).toEqual(['Cheryl Waters', 'John Richards']);
  const ar = await J('/around?artist=Bon%20Iver&song=Skinny%20Love');
  expect(ar.into[0].songs[0].song).toBe('Reckoner'); expect(ar.outOf[0].songs[1].song).toBe('Mykonos');
});

test('chains: segues joined end to end, and the other stations added with the toggle', async () => {
  test.setTimeout(60000);
  const c = await J('/chains?min=2');
  expect(c.chains[0].songs.map(s => s.song)).toEqual(['Reckoner', 'Skinny Love', 'Mykonos']);
  expect(c.chains[0].links.map(l => l.n)).toEqual([2, 2]);
  expect(c.full).toBeUndefined();
  expect((await J('')).full).toBeGreaterThan(0);
  // a station plays Mykonos into Holocene twice: with the toggle the chain grows by one, and says where that link came from
  const out = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', '-e', `
    const S = require('./server/services/stations.js'), d = S.open(), now = Math.floor(Date.now() / 1000);
    const ins = d.prepare('INSERT INTO st_plays (station, at, artist, song) VALUES (?, ?, ?, ?)');
    for (const t of [now - 9 * 86400, now - 2 * 86400]) { ins.run('rp:main', t, 'Fleet Foxes', 'Mykonos'); ins.run('rp:main', t + 280, 'Bon Iver', 'Holocene'); }
    require('./server/services/station-segues.js').build().then(r => console.log(JSON.stringify(r)), e => { console.error(e); process.exit(1); });
  `], { env: { ...process.env, DATA_DIR: dir }, encoding: 'utf8' });
  expect(out.status, out.stderr).toBe(0);
  expect(out.stdout).toMatch(/1 segues done more than once/);
  const off = await J('/chains?min=2');
  expect(off.chains[0].len).toBe(3);
  const on = await J('/chains?min=2&stations=1');
  expect(on.chains[0].songs.map(s => s.song)).toEqual(['Reckoner', 'Skinny Love', 'Mykonos', 'Holocene']);
  expect(on.chains[0].links[2]).toMatchObject({ n: 2, kexp: 0 });
  expect(on.chains[0].links[2].stations.length).toBe(1);
  const pairs = (await J('?many=0&stations=1')).pairs;
  expect(pairs.find(p => p.songs[1].song === 'Holocene').stations[0]).toMatchObject({ id: 'rp:main', n: 2 });
  // from a song
  const from = await J('/chains?min=2&stations=1&a=Bon%20Iver&s=Skinny%20Love');
  expect(from.chains[0].songs.map(s => s.song)).toEqual(['Skinny Love', 'Mykonos', 'Holocene']);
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
  await page.locator('.kx-chip[data-v=chains]').click();
  await expect(page.locator('.kx-chain').first()).toContainText('songs', { timeout: 10000 });
  await expect(page.locator('.kx-chain').first().getByRole('button', { name: /Play all/ })).toBeVisible();
  expect(errs).toEqual([]);
});

test('nightly, only the new plays: the same segues as going through the whole history again', () => {
  const d2 = mkdtempSync(join(tmpdir(), 'cadence-seginc-'));
  const out = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', '-e', `
    const K = require('./server/services/kexp-log.js'), d = K.open(), SG = require('./server/services/kexp-segues.js');
    d.prepare("INSERT OR REPLACE INTO kexp_shows (id, program, hosts) VALUES (1, 'The Afternoon Show', 'Cheryl Waters'), (2, 'The Morning Show', 'John Richards'), (3, 'Midday', 'Kevin Cole')").run();
    const ins = d.prepare('INSERT INTO kexp_plays (id, airdate, artist, song, show_id) VALUES (?, ?, ?, ?, ?)'); let id = 0;
    const play = (start, sid, songs) => songs.forEach(([a, s], i) => ins.run(++id, start + i * 240, a, s, sid));
    const day = 86400, now = Math.floor(Date.now() / 1000);
    play(now - 400 * day, 1, [['Radiohead', 'Reckoner'], ['Bon Iver', 'Skinny Love'], ['Fleet Foxes', 'Mykonos']]);
    play(now - 300 * day, 2, [['Radiohead', 'Reckoner'], ['Bon Iver', 'Skinny Love']]);
    play(now - 200 * day, 3, [['Alvvays', 'Archie, Marry Me'], ['Big Thief', 'Not']]);   // once so far
    (async () => {
      await SG.build({ full: true });
      d.prepare("UPDATE kexp_meta SET v = ? WHERE k = 'seg_upto'").run(now - 4 * day);   // as if that pass was four days ago
      // new plays (since then): the known pair again, the once-only pair a second time (now a segue), and a new set of three twice
      play(now - 3 * day, 3, [['Radiohead', 'Reckoner'], ['bon iver', 'Skinny Love']]);
      play(now - 2.5 * day, 1, [['alvvays', 'Archie, Marry Me'], ['Big Thief', 'Not'], ['Wet Leg', 'Chaise Longue']]);
      play(now - 1.5 * day, 2, [['Alvvays', 'Archie, Marry Me'], ['Big Thief', 'Not'], ['Wet Leg', 'Chaise Longue']]);
      const inc = await SG.build();
      const a = SG.kept();
      await SG.build({ full: true });
      const b = SG.kept();
      const strip = v => JSON.stringify({ pairs: v.pairs, sets: v.sets });
      console.log(JSON.stringify({ note: inc.note, same: strip(a) === strip(b), a: { pairs: a.pairs.length, sets: a.sets.length }, b: { pairs: b.pairs.length, sets: b.sets.length },
        rk: a.pairs.find(p => p.songs[0].song === 'Reckoner'), alv: a.pairs.find(p => p.songs[0].song === 'Archie, Marry Me') }));
    })().catch(e => { console.error(e); process.exit(1); });
  `], { env: { ...process.env, DATA_DIR: d2, KEXP_LOG: '1', KEXP_LOG_DELAY: '99999999', KEXP_SEGUE_SETTLE: '86400', KEXP_API: 'http://127.0.0.1:9' }, encoding: 'utf8' });
  rmSync(d2, { recursive: true, force: true });
  expect(out.status, out.stderr).toBe(0);
  const r = JSON.parse(out.stdout.trim().split('\n').pop());
  expect(r.note).toMatch(/added the new plays/);
  expect(r.rk).toMatchObject({ n: 3, djs: 3, firstBy: 'Cheryl Waters' });
  expect(r.alv).toMatchObject({ n: 3, djs: 3 });
  expect(r.a).toEqual(r.b);
  expect(r.same).toBe(true);
});
