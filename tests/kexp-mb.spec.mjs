// MusicBrainz ids for KEXP's plays and artists (2026-12-09): KEXP's own ids tell two acts with one name apart; the
// artists come from MusicBrainz (life span, where from, genres, bands); a takeover day says when it was the day of a
// death; plainly country genres join the no-country rule, alt-country doesn't.
import { test, expect } from '@playwright/test';
import { createServer } from 'node:http';
import { createServer as netServer } from 'node:net';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
const freePort = () => new Promise(r => { const s = netServer().listen(0, () => { const p = s.address().port; s.close(() => r(p)); }); });
const A = 'aaaaaaaa-0000-4000-8000-000000000001', B2 = 'bbbbbbbb-0000-4000-8000-000000000002', C = 'cccccccc-0000-4000-8000-000000000003',
  D = 'dddddddd-0000-4000-8000-000000000004', E2 = 'eeeeeeee-0000-4000-8000-000000000005';
const T = d => Math.floor(Date.parse(d) / 1000);
// the plays as KEXP's API gives them, with ids
const PLAYS = [
  { id: 1, airdate: '2003-05-01T18:00:00Z', artist: 'Leon Thomas', song: 'The Creator Has a Master Plan', ids: [A] },
  { id: 2, airdate: '2025-06-01T18:00:00Z', artist: 'Leon Thomas', song: 'Yes It Is', ids: [B2] },
  { id: 3, airdate: '2025-06-02T18:00:00Z', artist: 'Leon Thomas', song: 'Mutt', ids: [B2] },
  { id: 4, airdate: '2019-02-01T18:00:00Z', artist: 'Plain Country Singer', song: 'Truck', ids: [D] },
  { id: 5, airdate: '2019-02-02T18:00:00Z', artist: 'Neko Case', song: 'Hold On, Hold On', ids: [E2] },
];
// 2018-08-16 (Seattle): Aretha Franklin all day, 30 of 60 songs over 10 hours
for (let h = 0; h < 10; h++) for (let j = 0; j < 6; j++) PLAYS.push({ id: 100 + h * 6 + j, airdate: new Date((T('2018-08-16T14:00:00Z') + h * 3600 + j * 500) * 1000).toISOString(), artist: j % 2 ? 'Aretha Franklin' : 'Other ' + h, song: j % 2 ? 'Respect' : 'x' + j, ids: j % 2 ? [C] : [] });
const MBA = {
  [A]: { id: A, name: 'Leon Thomas', type: 'Person', disambiguation: 'jazz vocalist', 'begin-area': { name: 'East St. Louis' }, 'life-span': { begin: '1937-10-04', end: '1999-05-08', ended: true }, genres: [{ name: 'jazz', count: 5 }] },
  [B2]: { id: B2, name: 'Leon Thomas', type: 'Person', disambiguation: 'R&B singer', 'begin-area': { name: 'Brooklyn' }, 'life-span': { begin: '1993-08-01' }, genres: [{ name: 'r&b', count: 4 }],
    relations: [{ type: 'wikidata', url: { resource: 'https://www.wikidata.org/wiki/Q1' } }] },
  [C]: { id: C, name: 'Aretha Franklin', type: 'Person', 'begin-area': { name: 'Memphis' }, 'life-span': { begin: '1942-03-25', end: '2018-08-16', ended: true }, genres: [{ name: 'soul', count: 9 }] },
  [D]: { id: D, name: 'Plain Country Singer', type: 'Person', genres: [{ name: 'country', count: 3 }] },
  [E2]: { id: E2, name: 'Neko Case', type: 'Person', genres: [{ name: 'alt-country', count: 6 }, { name: 'indie rock', count: 2 }],
    relations: [{ type: 'member of band', direction: 'backward', artist: { id: 'ffffffff-0000-4000-8000-000000000006', name: 'The New Pornographers' }, begin: '1997' }] },
};
let fake, B, server, dir, asked = [];
test.beforeAll(async () => {
  fake = createServer((req, res) => {
    const u = new URL(req.url, 'http://x'); asked.push(u.pathname);
    const send = (code, j) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(j)); };
    if (u.pathname === '/v2/plays/') {
      const before = Date.parse(u.searchParams.get('airdate_before')), lim = +u.searchParams.get('limit');
      return send(200, { results: PLAYS.filter(p => Date.parse(p.airdate) <= before).sort((a, b) => Date.parse(b.airdate) - Date.parse(a.airdate)).slice(0, lim)
        .map(p => ({ id: p.id, airdate: p.airdate, artist: p.artist, song: p.song, play_type: 'trackplay', artist_ids: p.ids, recording_id: null, release_group_id: null })) });
    }
    if (u.pathname === '/1/popularity/artist' && req.method === 'POST') {
      let body = ''; req.on('data', x => body += x); req.on('end', () => { const ids = JSON.parse(body).artist_mbids; send(200, ids.map(id => ({ artist_mbid: id, total_listen_count: id === B2 ? 900000 : null, total_user_count: id === B2 ? 41234 : null }))); });
      return;
    }
    const m = u.pathname.match(/^\/ws\/2\/artist\/([0-9a-f-]+)$/);
    if (m) return MBA[m[1]] ? send(200, MBA[m[1]]) : send(404, {});
    send(404, {});
  });
  await new Promise(r => fake.listen(0, '127.0.0.1', r));
  dir = mkdtempSync(join(tmpdir(), 'cadence-mb-')); const PORT = await freePort(); B = `http://localhost:${PORT}`;
  const k = new DatabaseSync(join(dir, 'kexp.db'));
  k.exec(`CREATE TABLE kexp_plays (id INTEGER PRIMARY KEY, airdate INTEGER NOT NULL, artist TEXT, song TEXT, album TEXT, label TEXT, release_date TEXT, rotation TEXT, comment TEXT, live INTEGER, local INTEGER, request INTEGER, image TEXT, show_id INTEGER);
    CREATE TABLE kexp_meta (k TEXT PRIMARY KEY, v TEXT); INSERT INTO kexp_meta VALUES ('fix_airbreak', '1'), ('fix_inclusive', '1');`);
  const ins = k.prepare('INSERT INTO kexp_plays (id, airdate, artist, song) VALUES (?, ?, ?, ?)');
  for (const p of PLAYS) ins.run(p.id, T(p.airdate), p.artist, p.song);
  k.close();
  const env = { ...process.env, DATA_DIR: dir, KEXP_LOG: '1', KEXP_LOG_DELAY: '99999999', KEXP_API: `http://127.0.0.1:${fake.address().port}`, MB_API: `http://127.0.0.1:${fake.address().port}`, LB_API: `http://127.0.0.1:${fake.address().port}`, LB_GAP: '1',
    MB_GAP: '0', KEXP_IDS_GAP: '1', KEXP_IDS_PAGE: '50', KEXP_IDS_FROM: '2001-01-01T00:00:00Z', KEXP_DJS_MIN: '10', NO_COUNTRY: '0', STATIONS: '0' };
  // run in a process of its own, without blocking this one (the fake KEXP and MusicBrainz answer from here)
  const b = await new Promise((ok, no) => { const c = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', '-e', `
    require('./server/services/kexp-log.js').open();
    const M = require('./server/services/kexp-mb.js');
    (async () => {
      const notes = [];
      for (let i = 0; i < 10; i++) { const r = await M.idsStep(); notes.push(r.note); if (r.done) break; }
      for (let i = 0; i < 5; i++) { const r = await M.mbStep(); notes.push(r.note); if (r.done) break; }
      for (let i = 0; i < 3; i++) { const r = await M.lbStep(); notes.push(r.note); if (r.done) break; }
      await require('./server/services/kexp-djs.js').build();
      console.log(JSON.stringify({ notes, status: M.status(), country: M.countryArtists() }));
      process.exit(0);
    })().catch(e => { console.error(e); process.exit(1); });`], { env });
    let o = '', e = ''; c.stdout.on('data', x => o += x); c.stderr.on('data', x => e += x); c.on('exit', code => code ? no(new Error(e)) : ok(o)); });
  const r = JSON.parse(b.trim().split('\n').pop());
  expect(r.status).toMatchObject({ plays: 35, artists: 5, done: true });       // the 30 Other plays have no ids
  expect(r.country).toEqual(['Plain Country Singer']);                          // alt-country (Neko Case) stays
  writeFileSync(join(dir, 'no-country.json'), JSON.stringify({ artists: [], names: {}, v: 2 }));
  server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server.js'], { env: { ...env, PORT: String(PORT), KEXP_BACKFILL_DAYS: '0', RADIO_HISTORY: '0', KEXP_IDS_DELAY: '99999999', KEXP_MB_DELAY: '99999999' }, stdio: 'ignore' });
  for (let i = 0; i < 150; i++) { try { if ((await fetch(B + '/api/health')).ok) break; } catch {} await new Promise(r => setTimeout(r, 100)); }
});
test.afterAll(() => { server && server.kill(); fake && fake.close(); rmSync(dir, { recursive: true, force: true }); });
const J = async q => (await fetch(B + '/api/radio/kexp?' + q)).json();

test('two acts with one name are told apart by KEXP\'s ids', async () => {
  const l = await J('view=mb&artist=Leon%20Thomas');
  expect(l.map(x => [x.plays, x.artist.disambiguation, x.artist.born, x.artist.died])).toEqual([[2, 'R&B singer', '1993-08-01', null], [1, 'jazz vocalist', '1937-10-04', '1999-05-08']]);
  expect(l[0].artist.wikidata).toBe('https://www.wikidata.org/wiki/Q1');
  expect(l.map(x => x.lb)).toEqual([{ listens: 900000, listeners: 41234 }, null]);   // ListenBrainz: the R&B singer's, none for the other
  const n = await J('view=mb&artist=Neko%20Case');
  expect(n[0].artist.member_of).toEqual([expect.objectContaining({ name: 'The New Pornographers', from: '1997' })]);
});

test('a takeover day on the day of a death says so', async () => {
  const r = await J('view=day&md=08-16');
  expect(r.days).toEqual([expect.objectContaining({ artist: 'Aretha Franklin', died: expect.objectContaining({ died: '2018-08-16', after: false, url: `https://musicbrainz.org/artist/${C}` }) })]);
});

test('the artist page', async ({ page }) => {
  const errs = []; page.on('pageerror', e => errs.push(String(e)));
  await page.goto(B + '/#view-kexp-history'); await expect(page.locator('#sync')).toBeVisible({ timeout: 10000 });
  await page.getByRole('tab', { name: 'Search' }).click();
  await page.locator('#kx-q').fill('Leon Thomas'); await page.locator('#kx-q').press('Enter');
  await page.locator('[data-k="artist"]', { hasText: 'Leon Thomas' }).first().click();
  await expect(page.locator('.kx-mb')).toContainText('KEXP has played 2 different artists by this name');
  await expect(page.locator('.kx-mb')).toContainText('jazz vocalist');
  await expect(page.locator('.kx-mb')).toContainText('R&B singer');
  await expect(page.locator('.kx-mb')).toContainText('41,234 listeners on ListenBrainz');
  expect(errs).toEqual([]);
});
