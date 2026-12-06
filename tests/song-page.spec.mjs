// Song pages and What KEXP DJs have said (2026-12-05): every comment on a song, the same words once with how many
// times, gig and thank-you notes kept apart; the comments made searchable in the background (and kept up to date);
// the song page, opened from KEXP history, and the DJ notes tab.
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
  // MusicBrainz, Wikidata, Wikipedia and Genius, as they answer
  const ANS = {
    '/ws/2/recording/?': { recordings: [{ id: 'rec1', score: 100, title: 'Skinny Love', 'artist-credit': [{ name: 'Bon Iver', artist: { id: 'a1', name: 'Bon Iver' } }] },
      { id: 'rec9', score: 100, title: 'Skinny Love', 'artist-credit': [{ name: 'Birdy', artist: { id: 'a9', name: 'Birdy' } }] }] },
    '/ws/2/recording/rec1': { relations: [
      { type: 'producer', 'target-type': 'artist', artist: { id: 'p1', name: 'Justin Vernon' }, attributes: [] },
      { type: 'instrument', 'target-type': 'artist', artist: { id: 'p1', name: 'Justin Vernon' }, attributes: ['guitar'] },
      { type: 'engineer', 'target-type': 'artist', artist: { id: 'p2', name: 'Brian Joseph' }, attributes: [] },
      { type: 'performance', 'target-type': 'work', work: { id: 'w1', title: 'Skinny Love', relations: [
        { type: 'composer', 'target-type': 'artist', artist: { id: 'p1', name: 'Justin Vernon' } },
        { type: 'wikidata', 'target-type': 'url', url: { resource: 'https://www.wikidata.org/wiki/Q1234' } }] } }] },
    '/wiki/Special:EntityData/Q1234.json': { entities: { Q1234: { sitelinks: { enwiki: { title: 'Skinny Love' } } } } },
    '/w/api.php': { query: { pages: { 1: { title: 'Skinny Love', extract: '"Skinny Love" is a song by Bon Iver.\n\n== Background ==\nWritten in a cabin in Wisconsin.\n\n=== Recording ===\nTaped on old gear.\n\n== Track listing ==\n1. Skinny Love\n' } } } },
    '/search': { response: { hits: [{ result: { id: 9, title: 'Skinny Love', primary_artist: { name: 'Bon Iver' } } }] } },
    '/songs/9': { response: { song: { id: 9, url: 'https://genius.com/Bon-iver-skinny-love-lyrics', title: 'Skinny Love', primary_artist: { name: 'Bon Iver' }, description: { plain: 'The breakout single from the cabin record.' },
      song_relationships: [{ relationship_type: 'covered_by', songs: [{ title: 'Skinny Love', primary_artist: { name: 'Birdy' }, url: 'https://genius.com/birdy', release_date_for_display: 'January 2011' }] }, { relationship_type: 'samples', songs: [] }],
      producer_artists: [{ id: 5, name: 'Justin Vernon' }], writer_artists: [] } } },
  };
  fake = createServer((req, res) => {
    const u = req.url, hit = Object.keys(ANS).find(k => k.endsWith('?') ? u.startsWith(k) : u.split('?')[0] === k);
    if (hit && (!u.startsWith('/search') && !u.startsWith('/songs') || req.headers.authorization === 'Bearer gtoken')) { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify(ANS[hit])); }
    res.writeHead(404); res.end('{}');
  });
  await new Promise(r => fake.listen(0, '127.0.0.1', r));
  dir = mkdtempSync(join(tmpdir(), 'cadence-song-')); const PORT = await freePort(); B = `http://localhost:${PORT}`;
  const k = new DatabaseSync(join(dir, 'kexp.db'));
  k.exec(`CREATE TABLE kexp_plays (id INTEGER PRIMARY KEY, airdate INTEGER NOT NULL, artist TEXT, song TEXT, album TEXT, label TEXT, release_date TEXT, rotation TEXT, comment TEXT, live INTEGER, local INTEGER, request INTEGER, image TEXT, show_id INTEGER);
    CREATE TABLE kexp_shows (id INTEGER PRIMARY KEY, program TEXT, tags TEXT, hosts TEXT, start INTEGER, tagline TEXT, image TEXT);
    CREATE TABLE kexp_meta (k TEXT PRIMARY KEY, v TEXT); INSERT INTO kexp_meta VALUES ('fix_airbreak', '1'), ('fix_inclusive', '1');`);
  const show = k.prepare('INSERT INTO kexp_shows (id, program, hosts) VALUES (?, ?, ?)'), ins = k.prepare('INSERT INTO kexp_plays (airdate, artist, song, album, comment, show_id) VALUES (?, ?, ?, ?, ?, ?)');
  show.run(1, 'The Afternoon Show', 'Cheryl Waters'); show.run(2, 'The Morning Show', 'John Richards');
  const story = 'Recorded in a cabin in Wisconsin over one winter, after the band broke up.';
  ins.run(T('2008-02-01T21:00:00Z'), 'Bon Iver', 'Skinny Love', 'For Emma, Forever Ago', story, 1);
  ins.run(T('2008-02-03T21:00:00Z'), 'Bon Iver', 'Skinny Love', 'For Emma, Forever Ago', story + ' ', 1);           // the same words again
  ins.run(T('2008-05-10T15:00:00Z'), 'bon iver', 'skinny love', 'For Emma, Forever Ago', 'Bon Iver plays the Showbox tonight, tickets still available!', 2);
  ins.run(T('2009-01-10T15:00:00Z'), 'Bon Iver', 'Skinny Love', 'For Emma, Forever Ago', null, 2);
  ins.run(T('2012-03-01T15:00:00Z'), 'Fleet Foxes', 'Mykonos', 'Sun Giant', 'From Seattle, harmonies learned singing in the car.', 2);
  k.close();
  server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server.js'], { env: { ...process.env, PORT: String(PORT), DATA_DIR: dir, KEXP_LOG: '1', KEXP_CFTS_DELAY: '99999999', KEXP_API: `http://127.0.0.1:${fake.address().port}`, RADAR_MB_API: `http://127.0.0.1:${fake.address().port}`, WIKIDATA_API: `http://127.0.0.1:${fake.address().port}`, WIKIPEDIA_API: `http://127.0.0.1:${fake.address().port}`, GENIUS_API: `http://127.0.0.1:${fake.address().port}`, GENIUS_TOKEN: 'gtoken', SONG_INFO: '0', KEXP_BACKFILL_DAYS: '0', RADIO_HISTORY: '0', STATIONS: '0' }, stdio: 'ignore' });
  for (let i = 0; i < 150; i++) { try { if ((await fetch(B + '/api/health')).ok) break; } catch {} await new Promise(r => setTimeout(r, 100)); }
});
test.afterAll(() => { server && server.kill(); fake && fake.close(); rmSync(dir, { recursive: true, force: true }); });
const J = async q => (await fetch(B + '/api/radio/kexp?' + q)).json();

test('what KEXP DJs have said, and searching every comment', async () => {
  const said = await J('view=said&artist=Bon%20Iver&song=Skinny%20Love');
  expect(said.length).toBe(2);
  expect(said[0]).toMatchObject({ times: 2, hosts: ['Cheryl Waters'], program: 'The Afternoon Show', notice: false });
  expect(said[0].comment).toMatch(/^Recorded in a cabin/);
  expect(said[1]).toMatchObject({ notice: true, hosts: ['John Richards'] });
  // not searchable until the index is built (in the background)
  expect(await J('view=said-search&q=wisconsin')).toEqual({ ready: false, list: [] });
  const out = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', '-e', `
    const K = require('./server/services/kexp-log.js'); let r; do { r = K.cftsStep(); } while (r.again);
    // a play saved after the index is done is searchable straight away
    K.open().prepare("INSERT INTO kexp_plays (airdate, artist, song, comment, show_id) VALUES (?, 'Alvvays', 'Archie, Marry Me', 'Toronto band, the singer grew up on Cape Breton', 1)").run(${T('2014-07-01T21:00:00Z')});
    console.log(JSON.stringify(r));
  `], { env: { ...process.env, DATA_DIR: dir, KEXP_LOG: '1', KEXP_LOG_DELAY: '99999999', KEXP_API: 'http://127.0.0.1:9' }, encoding: 'utf8' });
  expect(out.status, out.stderr).toBe(0);
  const w = await J('view=said-search&q=wisconsin');
  expect(w.ready).toBe(true); expect(w.list.map(x => x.song)).toEqual(['Skinny Love', 'Skinny Love']);
  expect(w.list[0]).toMatchObject({ artist: 'Bon Iver', hosts: 'Cheryl Waters' });
  expect((await J('view=said-search&q=cape%20breton')).list.map(x => x.artist)).toEqual(['Alvvays']);
  expect((await J('view=said-search&q=harmon')).list.map(x => x.song)).toEqual(['Mykonos']);     // word starts
});

test('the song page from KEXP history, and the DJ notes tab', async ({ page }) => {
  const errs = []; page.on('pageerror', e => errs.push(String(e)));
  await page.goto(B + '/#view-kexp-history'); await expect(page.locator('#sync')).toBeVisible({ timeout: 10000 });
  await page.evaluate(() => window.CadenceKexpHistory.song('Bon Iver', 'Skinny Love'));
  await page.getByRole('link', { name: 'Everything about this song' }).click();
  await expect(page).toHaveURL(/#view-song$/);
  await expect(page.locator('.so-head h2')).toHaveText('Skinny Love');
  await expect(page.locator('.so-facts').first()).toContainText('4 KEXP plays, 2008–2009');
  const sec = page.locator('.so-sec', { hasText: 'What KEXP DJs have said' });
  await expect(sec.locator('> .so-said blockquote')).toHaveCount(1);
  await expect(sec).toContainText('Cheryl Waters · The Afternoon Show · Feb 1, 2008 · said 2 times');
  await expect(sec.locator('.so-more summary')).toContainText('Other notes: gigs, sessions, thank-yous (1)');
  // the DJ notes tab
  await page.goBack();
  await page.locator('.kx-back').click();
  await page.locator('.kx-chip[data-v=said]').click();
  await page.getByLabel('Search what KEXP DJs have said').fill('seattle');
  await page.getByLabel('Search what KEXP DJs have said').press('Enter');
  await expect(page.locator('.kx-said li')).toHaveCount(1);
  await page.locator('.kx-said li button', { hasText: 'Mykonos' }).click();
  await expect(page.locator('.so-head h2')).toHaveText('Mykonos');
  expect(errs).toEqual([]);
});

test('Genius, Wikipedia and MusicBrainz credits on the song page, and a person\'s page', async ({ page }) => {
  const errs = []; page.on('pageerror', e => errs.push(String(e)));
  const SI = async (part, a = 'Bon Iver', t = 'Skinny Love') => (await fetch(`${B}/api/radio/song-info/${part}?artist=${encodeURIComponent(a)}&title=${encodeURIComponent(t)}`)).json();
  const m = await SI('credits');
  expect(m.writers).toEqual([{ name: 'Justin Vernon', id: 'p1', role: 'Written by' }]);
  expect(m.credits.map(c => [c.name, c.role])).toEqual([['Justin Vernon', 'Producer'], ['Justin Vernon', 'guitar'], ['Brian Joseph', 'Engineer']]);
  const w = await SI('wiki');
  expect(w.lead).toBe('"Skinny Love" is a song by Bon Iver.');
  expect(w.sections.map(x => x.title)).toEqual(['Background']); expect(w.sections[0].text).toContain('Taped on old gear.');
  const g = await SI('genius');
  expect(g.description).toBe('The breakout single from the cabin record.');
  expect(g.relationships).toEqual([{ type: 'covered_by', label: 'Covered by', songs: [{ title: 'Skinny Love', artist: 'Birdy', url: 'https://genius.com/birdy', year: '2011' }] }]);
  expect((await SI('genius', 'Nobody', 'Nothing')).none).toBe(true);
  await page.goto(B + '/#view-kexp-history'); await expect(page.locator('#sync')).toBeVisible({ timeout: 10000 });
  await page.evaluate(() => window.CadenceSong.open('Bon Iver', 'Skinny Love'));
  await expect(page.locator('.so-sec', { hasText: 'On Genius' })).toContainText('The breakout single');
  const wiki = page.locator('.so-sec', { hasText: 'On Wikipedia' });
  await expect(wiki).toContainText('is a song by Bon Iver'); await expect(wiki.locator('summary')).toHaveText(['Background']);
  await expect(page.locator('.so-sec', { hasText: 'Samples, covers and remixes' })).toContainText('Covered by');
  const cr = page.locator('.so-sec', { hasText: 'Credits' });
  await expect(cr.locator('dt')).toHaveText(['Written by', 'Producer, guitar', 'Engineer']);
  await cr.getByRole('link', { name: 'Justin Vernon' }).first().click();
  await expect(page).toHaveURL(/#view-person$/);
  await expect(page.locator('.so-head h2')).toHaveText('Justin Vernon');
  await expect(page.locator('.so-pl li')).toContainText(['Skinny Love']);
  await expect(page.locator('.so-pl li').first()).toContainText('Skinny Love · Bon Iver · Written by, Producer, guitar');
  // the cover is kept as a link for the long way round
  const db = new DatabaseSync(join(dir, 'songinfo.db'), { readOnly: true });
  expect(db.prepare('SELECT a1, a2, kind FROM si_links').all().map(r => ({ ...r }))).toEqual([{ a1: 'Bon Iver', a2: 'Birdy', kind: 'cover' }]);
  db.close();
  expect(errs).toEqual([]);
});

test('the long way round: through a cover and a shared credit, each step with its source', async ({ page }) => {
  const errs = []; page.on('pageerror', e => errs.push(String(e)));
  for (const part of ['credits', 'genius']) await fetch(`${B}/api/radio/song-info/${part}?artist=Bon%20Iver&title=Skinny%20Love`);   // as a song page would
  const db = new DatabaseSync(join(dir, 'songinfo.db'));
  db.prepare("INSERT OR REPLACE INTO si_credits (k, artist, title, pid, person, role, src) VALUES ('volcano choir|byegone', 'Volcano Choir', 'Byegone', 'p1', 'Justin Vernon', 'Vocals', 'MusicBrainz')").run();
  db.close();
  const LW = async q => (await fetch(B + '/api/radio/long-way?' + q)).json();
  const r = await LW('fa=Birdy&ta=Volcano%20Choir');
  expect(r.found).toBe(true);
  expect(r.steps.map(s => s.kind)).toEqual(['cover', 'credit']);
  expect(r.steps[0]).toMatchObject({ from: { artist: 'Birdy' }, to: { artist: 'Bon Iver' }, forward: false, src: 'Genius' });
  expect(r.steps[1]).toMatchObject({ person: 'Justin Vernon', to: { artist: 'Volcano Choir', title: 'Byegone' } });
  expect((await LW('fa=Birdy&ta=Nobody')).missing).toBe('to');
  await page.goto(B + '/#view-kexp-history'); await expect(page.locator('#sync')).toBeVisible({ timeout: 10000 });
  await page.evaluate(() => window.CadenceSong.open('Bon Iver', 'Skinny Love'));
  await page.getByRole('button', { name: 'The long way round from here' }).click();
  await expect(page).toHaveURL(/#view-longway$/);
  await expect(page.getByLabel('From', { exact: true })).toHaveValue('Bon Iver – Skinny Love');
  await page.getByLabel('To', { exact: true }).fill('Volcano Choir');
  await page.getByRole('button', { name: 'Find the way' }).click();
  await expect(page.locator('.lw > li')).toHaveCount(2);
  await expect(page.locator('.lw-w')).toContainText('is also on the next (vocals) · MusicBrainz');
  expect(errs).toEqual([]);
});
