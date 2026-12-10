// Beets (2026-12-10): Downloads hands records to beets-flask through an inbox inside the music folder; Stereo reads
// beets' library file to learn where each went and what it matched; the Beets page and the Downloads rows show it.
import { test, expect } from '@playwright/test';
import { createServer as netServer } from 'node:net';
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync, renameSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
const freePort = () => new Promise(r => { const s = netServer().listen(0, () => { const p = s.address().port; s.close(() => r(p)); }); });
const HOST = '/var/home/admin/music';
// the parts of beets' library that Stereo reads (beets' own column names)
const beetsDb = f => { const d = new DatabaseSync(f); d.exec(`CREATE TABLE albums (id INTEGER PRIMARY KEY, albumartist TEXT, album TEXT, year INTEGER, label TEXT, mb_albumid TEXT, albumtype TEXT, added REAL, artpath BLOB);
  CREATE TABLE items (id INTEGER PRIMARY KEY, path BLOB, album_id INTEGER, title TEXT, artist TEXT, album TEXT, track INTEGER, disc INTEGER, year INTEGER, label TEXT, mb_albumid TEXT, mb_trackid TEXT, added REAL, format TEXT, bitrate INTEGER, samplerate INTEGER, bitdepth INTEGER);`); return d; };
let dir, B, server;
const env = () => ({ ...process.env, DATA_DIR: join(dir, 'data'), MUSIC_DIR: join(dir, 'music'), BEETS_INBOX: join(dir, 'music', '.inbox'), BEETS_DB: join(dir, 'beets', 'library.db'), BEETS_HOST_MUSIC: HOST, BEETS_URL: 'http://192.168.4.25:5001' });
test.beforeAll(() => { dir = mkdtempSync(join(tmpdir(), 'cadence-beets-')); for (const d of ['data', 'music', 'beets', 'dl']) mkdirSync(join(dir, d), { recursive: true }); });
test.afterAll(() => { server && server.kill(); rmSync(dir, { recursive: true, force: true }); });

test('a record goes to the inbox, beets files it, and Stereo follows it to its new place', async () => {
  // a finished download (two files), handed over the way Downloads does it
  for (const n of ['01 Catch These Fists.flac', '02 Liquidize.flac']) writeFileSync(join(dir, 'dl', n), Buffer.alloc(3000, 1));
  const run = code => new Promise(ok => { let o = ''; const c = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', '-e', code], { env: env() }); c.stdout.on('data', x => o += x); c.stderr.on('data', x => o += x); c.on('close', () => ok(o)); });
  const out1 = await run(`const G = require('./server/services/getmusic.js'), S = G._test.st();
    const j = { id: 'r1', kind: 'album', artist: 'Wet Leg', title: 'Moisturizer', album: 'Moisturizer', status: 'getting', at: Date.now() }; S.jobs.unshift(j);
    G._test.place(j, { source: 'Usenet', quality: 100, files: ${JSON.stringify(['01 Catch These Fists.flac', '02 Liquidize.flac'].map(n => ({ path: join(dir, 'dl', n), name: n })))}, cleanup: async () => {} })
      .then(() => { console.log(JSON.stringify({ files: j.files, beets: j.beets, step: j.steps.at(-1).text, ndignore: require('fs').existsSync(${JSON.stringify(join(dir, 'music', '.inbox', '.ndignore'))}) })); setTimeout(() => process.exit(0), 400); });`);
  const r1 = JSON.parse(out1.trim().split('\n').at(-1));
  expect(r1.files).toEqual(['.inbox/Wet Leg - Moisturizer/01 Catch These Fists.flac', '.inbox/Wet Leg - Moisturizer/02 Liquidize.flac']);
  expect(r1.beets).toMatchObject({ state: 'inbox', dir: '.inbox/Wet Leg - Moisturizer' });
  expect(r1.step).toBe('Handed to beets: 2 files in .inbox/Wet Leg - Moisturizer');
  expect(r1.ndignore).toBe(true);                                                    // Navidrome leaves the inbox alone

  // beets files it: moved into the library, with what it matched (paths as beets sees the box)
  const lib = join(dir, 'music', 'Wet Leg', 'Moisturizer (2025)'); mkdirSync(lib, { recursive: true });
  for (const [i, n] of ['01 Catch These Fists.flac', '02 Liquidize.flac'].entries()) renameSync(join(dir, 'music', '.inbox', 'Wet Leg - Moisturizer', n), join(lib, `0${i + 1} ${n.slice(3)}`));
  rmSync(join(dir, 'music', '.inbox', 'Wet Leg - Moisturizer'), { recursive: true });
  const d = beetsDb(join(dir, 'beets', 'library.db')), now = Date.now() / 1000;
  d.prepare("INSERT INTO albums VALUES (1, 'Wet Leg', 'Moisturizer', 2025, 'Domino', 'mb-123', 'album', ?, X'2f61727470617468')").run(now);
  const it = d.prepare('INSERT INTO items (path, album_id, title, artist, album, track, disc, added, format, samplerate, bitdepth) VALUES (?, 1, ?, ?, ?, ?, 1, ?, ?, 44100, 16)');
  it.run(Buffer.from(`${HOST}/Wet Leg/Moisturizer (2025)/01 Catch These Fists.flac`), 'catch these fists', 'Wet Leg', 'Moisturizer', 1, now, 'FLAC');
  it.run(Buffer.from(`${HOST}/Wet Leg/Moisturizer (2025)/02 Liquidize.flac`), 'liquidize', 'Wet Leg', 'Moisturizer', 2, now, 'FLAC');
  d.close();
  const out2 = await run(`const G = require('./server/services/getmusic.js'), S = G._test.st(), r = G.beetsCheck(), j = S.jobs.find(x => x.id === 'r1');
    console.log(JSON.stringify({ r, files: j.files, beets: j.beets, step: j.steps.at(-1).text, prov: Object.keys(S.prov) })); setTimeout(() => process.exit(0), 400);`);
  const r2 = JSON.parse(out2.trim().split('\n').at(-1));
  expect(r2.r).toEqual({ filed: 1, waiting: 0 });
  expect(r2.files).toEqual(['Wet Leg/Moisturizer (2025)/01 Catch These Fists.flac', 'Wet Leg/Moisturizer (2025)/02 Liquidize.flac']);
  expect(r2.beets).toMatchObject({ state: 'filed', title: 'Moisturizer', year: 2025, label: 'Domino', link: 'https://musicbrainz.org/release/mb-123', tracks: 2, format: 'FLAC 16-bit/44.1 kHz', cover: true });
  expect(r2.step).toBe('Filed by beets: Wet Leg – Moisturizer (2025, Domino), 2 tracks');
  expect(r2.prov.sort()).toEqual(r2.files);                                         // where each file came from follows it
});

test('the Beets page and the Downloads row: waiting, filed, and Pick a match in beets-flask', async ({ page }) => {
  mkdirSync(join(dir, 'music', '.inbox', 'Mystery Band - Unknown Record'), { recursive: true });
  writeFileSync(join(dir, 'music', '.inbox', 'Mystery Band - Unknown Record', '01 a.mp3'), Buffer.alloc(100));
  const PORT = await freePort(), Bh = `http://localhost:${PORT}`;
  server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server.js'], { env: { ...env(), PORT: String(PORT), TLS_DIR: join(dir, 'tls') }, stdio: 'ignore' });
  for (let i = 0; i < 150; i++) { try { if ((await fetch(Bh + '/api/health')).ok) break; } catch {} await new Promise(r => setTimeout(r, 100)); }
  for (let i = 0; i < 100; i++) { try { if ((await fetch(Bh + '/api/radar/beets')).ok) break; } catch {} await new Promise(r => setTimeout(r, 200)); }
  const api = await (await fetch(Bh + '/api/radar/beets')).json();
  expect(api.status).toMatchObject({ on: true, dbFound: true, url: 'http://192.168.4.25:5001' });
  expect(api.waiting).toEqual([expect.objectContaining({ folder: 'Mystery Band - Unknown Record', files: 1 })]);
  expect(api.recent.list[0]).toMatchObject({ kind: 'album', title: 'Moisturizer', tracks: 2, year: 2025 });
  await page.goto(Bh + '/#view-beets');
  await expect(page.locator('.bt-c', { hasText: 'Waiting in the inbox' })).toContainText('Mystery Band - Unknown Record');
  await expect(page.locator('.bt-c', { hasText: 'Waiting in the inbox' }).locator('a', { hasText: 'Pick a match' })).toHaveAttribute('href', 'http://192.168.4.25:5001');
  await expect(page.locator('.bt-c', { hasText: 'Your downloads in beets' })).toContainText('Filed as Moisturizer (2025, Domino)');
  await expect(page.locator('.bt-c', { hasText: 'Filed by beets lately' })).toContainText('1 record and 2 songs');
  await page.goto(Bh + '/#view-downloads');
  await expect(page.locator('.dl-r', { hasText: 'Moisturizer' }).locator('.dl-bt')).toContainText('Filed by beets as Moisturizer · Wet Leg · 2025 · Domino · 2 tracks · FLAC 16-bit/44.1 kHz · with cover');
});

// beets copies (2026-12-10: so an import can be undone in beets-flask): the inbox copy isn't "waiting", and is cleared later
test('copy mode: a filed record left in the inbox is not waiting, and its copy is cleared after the keep time', async () => {
  const run = (code, extra = {}) => new Promise(ok => { let o = ''; const c = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', '-e', code], { env: { ...env(), ...extra } }); c.stdout.on('data', x => o += x); c.stderr.on('data', x => o += x); c.on('close', () => ok(o)); });
  writeFileSync(join(dir, 'dl', '01 Dearly Missed.flac'), Buffer.alloc(2000, 2)); writeFileSync(join(dir, 'dl', '02 Bathwater.flac'), Buffer.alloc(2000, 2));
  await run(`const G = require('./server/services/getmusic.js'), S = G._test.st(), j = { id: 'r2', kind: 'album', artist: 'Searows', title: 'Death in the Business of Whaling', album: 'Death in the Business of Whaling', status: 'getting', at: Date.now() }; S.jobs.unshift(j);
    G._test.place(j, { source: 'Soulseek', quality: 100, files: ${JSON.stringify(['01 Dearly Missed.flac', '02 Bathwater.flac'].map(n => ({ path: join(dir, 'dl', n), name: n })))}, cleanup: async () => {} }).then(() => setTimeout(() => process.exit(0), 400));`);
  const box = join(dir, 'music', '.inbox', 'Searows - Death in the Business of Whaling'); expect(readdirSync(box).sort()).toEqual(['01 Dearly Missed.flac', '02 Bathwater.flac']);
  // beets copies into the library and leaves the inbox as it was
  const d = new DatabaseSync(join(dir, 'beets', 'library.db')), now = Date.now() / 1000;
  d.prepare("INSERT INTO albums VALUES (2, 'Searows', 'Death in the Business of Whaling', 2025, 'Last Recordings on Earth', 'mb-456', 'album', ?, NULL)").run(now);
  d.prepare("INSERT INTO items (path, album_id, title, artist, album, track, disc, added, format, bitrate) VALUES (?, 2, 'Dearly Missed', 'Searows', 'Death in the Business of Whaling', 1, 1, ?, 'FLAC', 900000)").run(Buffer.from(`${HOST}/Searows/Death in the Business of Whaling/01 Dearly Missed.flac`), now);
  d.close();
  const r = await run(`const G = require('./server/services/getmusic.js'); console.log(JSON.stringify(G.beetsCheck())); setTimeout(() => process.exit(0), 400);`);
  expect(JSON.parse(r.trim().split('\n').at(-1))).toEqual({ filed: 1, waiting: 0 });
  expect(existsSync(box)).toBe(true);                                                   // kept, for undo
  // a keep time already past: cleared, and said so
  const r2 = await run(`const G = require('./server/services/getmusic.js'), S = G._test.st(); G.beetsCheck(); const j = S.jobs.find(x => x.id === 'r2'); console.log(JSON.stringify({ step: j.steps.at(-1).text, cleared: !!j.beets.cleared })); setTimeout(() => process.exit(0), 400);`, { BEETS_KEEP_DAYS: '0.0000001' });
  expect(JSON.parse(r2.trim().split('\n').at(-1))).toEqual({ step: 'Cleared its copy from the beets inbox (filed a week ago)', cleared: true });
  expect(existsSync(box)).toBe(false);
});

// newer beets (2.14, in beets-flask 2.0): paths relative to the music folder, and columns come and go between versions
test('a newer beets library: relative paths, and a column that is gone', async () => {
  const f = join(dir, 'beets', 'new-library.db'), d = new DatabaseSync(f), now = Date.now() / 1000;
  d.exec(`CREATE TABLE albums (id INTEGER PRIMARY KEY, albumartist TEXT, album TEXT, year INTEGER, label TEXT, mb_albumid TEXT, albumtype TEXT, added REAL);
    CREATE TABLE items (id INTEGER PRIMARY KEY, path BLOB, album_id INTEGER, title TEXT, artist TEXT, album TEXT, track INTEGER, disc INTEGER, year INTEGER, label TEXT, mb_albumid TEXT, mb_trackid TEXT, added REAL, format TEXT, bitrate INTEGER, samplerate INTEGER, bitdepth INTEGER);`);
  d.prepare("INSERT INTO albums VALUES (1, 'Geese', 'Getting Killed', 2025, 'Partisan', 'mb-789', 'album', ?)").run(now);
  d.prepare("INSERT INTO items (path, album_id, title, artist, album, track, disc, added, format, bitrate) VALUES (?, 1, 'Trinidad', 'Geese', 'Getting Killed', 1, 1, ?, 'MP3', 320000)").run(Buffer.from('Geese/Getting Killed/01 Trinidad.mp3'), now);
  d.close();
  const out = await new Promise(ok => { let o = ''; const c = spawn(process.execPath, ['-e', `const B = require('./server/services/beets.js'); console.log(JSON.stringify({ m: B.match({ kind: 'album', artist: 'Geese', album: 'Getting Killed', title: 'Getting Killed', beets: { at: Date.now() - 60000 } }), r: B.recent(5).list[0] }));`], { env: { ...env(), BEETS_DB: f } }); c.stdout.on('data', x => o += x); c.on('close', () => ok(o)); });
  const r = JSON.parse(out.trim().split('\n').at(-1));
  expect(r.m).toMatchObject({ title: 'Getting Killed', year: 2025, label: 'Partisan', files: ['Geese/Getting Killed/01 Trinidad.mp3'], format: 'MP3 320 kbps', cover: false });
  expect(r.r).toMatchObject({ title: 'Getting Killed', tracks: 1, cover: false });
});
