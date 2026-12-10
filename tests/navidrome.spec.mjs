// Navidrome on the box (2026-12-06): what's in the library plays in full through Stereo (the password never reaches the
// browser), lists save as Navidrome playlists, and a finished download makes Navidrome rescan.
import { test, expect } from '@playwright/test';
import { createServer } from 'node:http';
import { createServer as netServer } from 'node:net';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const freePort = () => new Promise(r => { const s = netServer().listen(0, () => { const p = s.address().port; s.close(() => r(p)); }); });
const SONGS = [
  { id: 's1', title: 'Night Swim', artist: 'Glass Lantern', album: 'Night Swim', duration: 241, suffix: 'flac', bitRate: 980, playCount: 12, played: '2026-12-08T20:00:00Z' },
  { id: 's2', title: 'Orbit', artist: 'Glass Lantern', album: 'Night Swim', duration: 200, suffix: 'mp3', bitRate: 320, playCount: 3, played: '2026-12-09T08:00:00Z' },
  { id: 's3', title: 'Archie, Marry Me', artist: 'Alvvays', album: 'Alvvays', duration: 200, suffix: 'flac', starred: '2026-11-01T00:00:00Z' },
];
const AUDIO = Buffer.alloc(5000, 7);
let fake, B, server, dir, calls = [];
test.beforeAll(async () => {
  fake = createServer((req, res) => {
    const u = new URL(req.url, 'http://x'), m = u.pathname.replace('/rest/', ''), q = u.searchParams;
    calls.push({ m, q: Object.fromEntries(q), songIds: q.getAll('songId'), range: req.headers.range || null });
    const okAuth = q.get('u') === 'stereo' && q.get('t') === createHash('md5').update('sekret' + q.get('s')).digest('hex');
    const sr = body => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ 'subsonic-response': { status: okAuth ? 'ok' : 'failed', version: '1.16.1', serverVersion: '0.53.3', ...(okAuth ? body : { error: { code: 40, message: 'Wrong username or password' } }) } })); };
    if (m === 'ping') return sr({});
    if (m === 'search3') { const off = +q.get('songOffset') || 0; return sr({ searchResult3: { song: SONGS.slice(off, off + (+q.get('songCount'))) } }); }
    if (m === 'createPlaylist') return sr({ playlist: { id: 'pl1', name: q.get('name') } });
    if (m === 'startScan') return sr({ scanStatus: { scanning: true } });
    if (m === 'stream') {
      if (!okAuth) { res.writeHead(401); return res.end(); }
      const r = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
      if (r) { const a = +r[1], b = r[2] ? +r[2] : AUDIO.length - 1; res.writeHead(206, { 'Content-Type': 'audio/flac', 'Content-Range': `bytes ${a}-${b}/${AUDIO.length}`, 'Content-Length': b - a + 1, 'Accept-Ranges': 'bytes' }); return res.end(AUDIO.subarray(a, b + 1)); }
      res.writeHead(200, { 'Content-Type': 'audio/flac', 'Content-Length': AUDIO.length }); return res.end(AUDIO);
    }
    res.writeHead(404); res.end();
  });
  await new Promise(r => fake.listen(0, '127.0.0.1', r));
  dir = mkdtempSync(join(tmpdir(), 'cadence-nd-')); const PORT = await freePort(); B = `http://localhost:${PORT}`;
  server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server.js'], { env: { ...process.env, PORT: String(PORT), DATA_DIR: dir, TLS_DIR: join(dir, 'tls'), NAVIDROME_URL: `http://127.0.0.1:${fake.address().port}/`, NAVIDROME_USER: 'stereo', NAVIDROME_PASSWORD: 'sekret', KEXP_LOG: '0', RADIO_HISTORY: '0', STATIONS: '0' }, stdio: 'ignore' });
  for (let i = 0; i < 150; i++) { try { if ((await fetch(B + '/api/health')).ok) break; } catch {} await new Promise(r => setTimeout(r, 100)); }
});
test.afterAll(() => { server && server.kill(); fake && fake.close(); rmSync(dir, { recursive: true, force: true }); });

test('the library, playing through Stereo, playlists', async ({ page }) => {
  const st = await (await fetch(B + '/api/radio/nd/status')).json();
  expect(st).toMatchObject({ on: true, ok: true, version: '0.53.3', songs: 3 });
  const own = await (await fetch(B + '/api/radar/get/owned', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items: [{ artist: 'Glass Lantern', title: 'Night Swim (Remastered)' }, { artist: 'Nobody', title: 'Nothing' }] }) })).json();
  expect(Object.values(own)).toEqual([{ nd: 's1', q: 'FLAC 980 kbps' }]);
  // plays through Stereo, seeking included; the password stays on the box
  const whole = await fetch(B + '/api/radio/nd/stream?id=s1');
  expect(whole.status).toBe(200); expect((await whole.arrayBuffer()).byteLength).toBe(5000);
  const part = await fetch(B + '/api/radio/nd/stream?id=s1', { headers: { Range: 'bytes=100-199' } });
  expect(part.status).toBe(206); expect(part.headers.get('content-range')).toBe('bytes 100-199/5000'); expect((await part.arrayBuffer()).byteLength).toBe(100);
  // a playlist: the songs it has, in order; the rest counted
  const pl = await (await fetch(B + '/api/radio/nd/playlist', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'KEXP segue chain', songs: [{ artist: 'Alvvays', title: 'Archie, Marry Me' }, { artist: 'Nobody', title: 'Nothing' }, { artist: 'Glass Lantern', title: 'Orbit' }] }) })).json();
  expect(pl).toMatchObject({ ok: true, songs: 2, missing: 1 });
  expect(calls.find(c => c.m === 'createPlaylist').songIds).toEqual(['s3', 's2']);
  // in the browser: a song you have plays in full from Navidrome, and Save to Navidrome is there
  const errs = []; page.on('pageerror', e => errs.push(String(e)));
  await page.goto(B + '/#view-timemachine'); await expect(page.locator('#sync')).toBeVisible({ timeout: 10000 });
  await expect.poll(() => page.evaluate(() => window.CadenceND && window.CadenceND.on)).toBe(true);
  expect(await page.evaluate(() => window.CadenceGet.fileAsync('Alvvays', 'Archie, Marry Me'))).toBe('api/radio/nd/stream?id=s3');
  const html = await page.content(); expect(html).not.toContain('sekret');
  expect(errs).toEqual([]);
});

// close the loop (2026-12-10): your plays in Navidrome, from any app, per record and per artist
test('your plays: a record\'s songs together, per artist for Radar, and on the year-end lists', async () => {
  const own = await (await fetch(B + '/api/radio/year-lists/owned', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items: [{ artist: 'Glass Lantern', title: 'Night Swim', kind: 'albums' }, { artist: 'Glass Lantern', title: 'Orbit', kind: 'songs' }, { artist: 'Alvvays', title: 'Alvvays', kind: 'albums' }] }) })).json();
  const v = Object.values(own);
  expect(v.find(x => x.plays === 15)).toBeTruthy();             // Night Swim: 12 + 3
  expect(v.find(x => x.plays === 3 && x.nd === 's2')).toBeTruthy();   // a song: its own plays
  expect(v.some(x => x.plays === 0)).toBe(false);               // Alvvays: never played, not counted as played
  // per artist, as Radar's For you gets it (in its own process here, against the same fake Navidrome)
  const { spawn } = await import('node:child_process');
  const out = await new Promise(ok => { let o = ''; const c = spawn(process.execPath, ['-e', `const ND = require('./server/services/navidrome.js'); ND.ready().then(() => { console.log(JSON.stringify(ND.artistPlays())); process.exit(0); })`], { env: { ...process.env, DATA_DIR: dir, NAVIDROME_URL: `http://127.0.0.1:${fake.address().port}/`, NAVIDROME_USER: 'stereo', NAVIDROME_PASSWORD: 'sekret' } }); c.stdout.on('data', d => o += d); c.on('close', () => ok(o)); });
  expect(JSON.parse(out.trim().split('\n').at(-1))).toEqual([{ name: 'Glass Lantern', plays: 15, songs: 2, starred: 0, last: '2026-12-09T08:00:00Z' }, { name: 'Alvvays', plays: 0, songs: 0, starred: 1, last: null }]);
});
