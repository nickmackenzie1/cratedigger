// Station histories (2026-11-30) against fake feeds: ABC's recent plays and its backfill a day at a time back to where
// the station's history starts, SomaFM channels, Radio Paradise and BBC 6 Music; kept once each in stations.db, and
// the Station histories page.
import { test, expect } from '@playwright/test';
import { createServer } from 'node:http';
import { createServer as netServer } from 'node:net';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const freePort = () => new Promise(r => { const s = netServer().listen(0, () => { const p = s.address().port; s.close(() => r(p)); }); });
let fake, F, B, server, dir, asked = [], rp = { artist: 'Ezra Collective', title: "No One's Watching Me", album: 'Dance, No One\'s Watching', year: '2024' };
const now = Date.now();
// Double J: one play an hour, for the last 3 days (fake "history" starts 3 days ago)
const ABC = Array.from({ length: 72 }, (_, i) => ({ arid: 'p' + i, played_time: new Date(now - (i + 0.5) * 3600e3).toISOString(), recording: { arid: 'r' + i, title: 'Song ' + i, artists: [{ name: i % 2 ? 'Urthboy' : 'Courtney Barnett', type: 'primary' }, ...(i === 0 ? [{ name: 'Steph Russell', type: 'featured' }] : [])], duration: 200 }, release: { arid: 'm' + i, title: 'Album ' + i, release_year: '2024', record_label: null } }));
test.beforeAll(async () => {
  fake = createServer((req, res) => {
    const u = new URL(req.url, 'http://x'); asked.push(u.pathname + u.search);
    const json = o => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (u.pathname === '/abc/plays/search.json') {
      const st = u.searchParams.get('station'), from = Date.parse(u.searchParams.get('from')), to = Date.parse(u.searchParams.get('to')), off = +u.searchParams.get('offset'), lim = +u.searchParams.get('limit');
      const all = st === 'doublej' ? ABC.filter(p => { const t = Date.parse(p.played_time); return t >= from && t < to; }).reverse() : [];
      return json({ total: all.length, offset: off, limit: lim, items: all.slice(off, off + lim) });
    }
    if (u.pathname === '/soma/indiepop.json') return json({ id: 'indiepop', songs: [{ title: 'Modern Love Stories', artist: 'Beach House', album: 'Once Twice Melody', date: String(Math.floor(now / 1000) - 60) }, { title: 'But You Want Him', artist: 'NoSo', album: 'When Are You Leaving?', date: String(Math.floor(now / 1000) - 300) }] });
    if (u.pathname === '/cur/2023.csv') { res.writeHead(200, { 'Content-Type': 'text/csv' }); return res.end('id,artist,title,album,played_at,song_id,record_co,album_mbid\n7,The Shins,"Turn a Square","89.3 In Studio Performance",2023-07-04 12:00:00,1,Sub Pop,abc-123\n8,"Kid606","Done with the Scene, Live",Resilience,2023-12-22 23:56:00,2,,\n'); }
    if (u.pathname === '/cur/2022.csv') { res.writeHead(200, { 'Content-Type': 'text/csv' }); return res.end('id,artist,title,album,played_at\n1,Lizzo,Juice,Cuz I Love You,2022-01-02 08:00:00\n'); }
    if (u.pathname.startsWith('/curpage/')) { const day = u.pathname.slice(9); res.writeHead(200, { 'Content-Type': 'text/html' });
      return res.end(`<html><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { data: { songs: [{ id: 'p-' + day, artist: 'Boygenius', title: 'Not Strong Enough', album: { title: 'The Record' }, played_at: day + 'T09:30:00-06:00' }] } } } })}</script></html>`); }
    if (u.pathname === '/ih/rows') { const off = +u.searchParams.get('offset'); const all = [
        { _primaryKey: '1_1', playedAt: '2026-11-20T10:00:00Z', stationId: '1', title: 'The Pretender', artist: 'Foo Fighters', album: 'Echoes, Silence, Patience & Grace', stationName: 'Q104.3', stationFormat: 'ROCKCLASSIC', stationState: 'NY', stationPrimaryGenreName: 'Classic Rock' },
        { _primaryKey: '2_1', playedAt: '2026-11-20T10:05:00Z', stationId: '2', title: 'Down Under', artist: 'Men at Work', album: 'Business As Usual', stationName: 'Kiss Country 99.9', stationFormat: null, stationState: 'FL', stationPrimaryGenreName: 'Country' },
        { _primaryKey: '3_1', playedAt: '2026-11-20T10:07:00Z', stationId: '3', title: 'Grace', artist: 'IDLES', album: 'Tangk', stationName: 'ALT 92.3', stationFormat: 'ALTERNATIVE', stationState: 'NY', stationPrimaryGenreName: 'Alternative' },
        { _primaryKey: '4_1', playedAt: '2026-11-20T10:09:00Z', stationId: '4', title: 'Not Like Us', artist: 'Kendrick Lamar', album: 'GNX', stationName: 'Power 105.1', stationFormat: 'URBAN', stationState: 'NY', stationPrimaryGenreName: 'Hip Hop and R&B' },
        { _primaryKey: '5_1', playedAt: '2026-11-20T10:10:00Z', stationId: '5', title: 'News at ten', artist: 'WCBS', album: '', stationName: 'WCBS 880', stationFormat: 'NEWSTALK', stationState: 'NY', stationPrimaryGenreName: 'News & Talk' }];
      return json({ num_rows_total: all.length, rows: all.slice(off, off + 2).map((row, i) => ({ row_idx: off + i, row, truncated_cells: [] })) }); }
    // KCRW: one day of the main stream per request; a "[Break]" row isn't a play
    if (u.pathname.startsWith('/kcrw/Music/date/')) { const [y, m, d] = u.pathname.split('/').slice(-3); const day = `${y}-${m}-${d}`;
      return json(day === '2026-12-01' ? [] : [{ play_id: 'k' + day, artist: '[Break]', title: null, datetime: day + 'T10:00:00-08:00' },
        { play_id: 1000 + +d, artist: 'Khruangbin', title: 'Maria También', album: 'Con Todo El Mundo', label: 'Dead Oceans', year: 2018, datetime: day + 'T10:04:00-08:00', program_title: 'Morning Becomes Eclectic', host: 'Anne Litt' }]); }
    if (u.pathname === '/rp/now_playing') return json({ time: 78, ...rp, cover: 'https://img.radioparadise.com/covers/l/1.jpg' });
    if (u.pathname === '/bbc/services/bbc_6music/segments/latest') return json({ data: [{ id: 'seg2', segment_type: 'music', titles: { primary: 'Wet Leg', secondary: 'Catch These Fists' } }, { id: 'seg1', segment_type: 'music', titles: { primary: 'IDLES', secondary: 'Grace' } }, { id: 'x', segment_type: 'speech', titles: { primary: 'News' } }] });
    res.writeHead(404); res.end('{}');
  });
  await new Promise(r => fake.listen(0, '127.0.0.1', r)); F = `http://127.0.0.1:${fake.address().port}`;
  dir = mkdtempSync(join(tmpdir(), 'cadence-st-')); const PORT = await freePort(); B = `http://localhost:${PORT}`;
  server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server.js'], { env: { ...process.env, PORT: String(PORT), DATA_DIR: dir, ABC_API: F + '/abc', SOMAFM_SONGS: F + '/soma', SOMAFM_CHANNELS: 'indiepop', RP_API: F + '/rp', BBC_API: F + '/bbc', CURRENT_CSV: F + '/cur', CURRENT_PAGE: F + '/curpage', CURRENT_FIRST_YEAR: '2022', CURRENT_LAST_YEAR: '2023', IHEART_API: F + '/ih', KCRW_API: F + '/kcrw', KCRW_SINCE: '2026-11-28', IHEART_GAP_MS: '0', IHEART_PAGES_PER_STEP: '1', STATIONS: '0', KEXP_LOG: '0', RADIO_HISTORY: '0' }, stdio: 'ignore' });
  for (let i = 0; i < 150; i++) { try { if ((await fetch(B + '/api/health')).ok) break; } catch {} await new Promise(r => setTimeout(r, 100)); }
});
test.afterAll(() => { server && server.kill(); fake && fake.close(); rmSync(dir, { recursive: true, force: true }); });
const run = async what => (await fetch(B + '/api/radio/archive/run?what=' + what, { method: 'POST' })).json();
const plays = async (id, n = 200) => (await fetch(`${B}/api/radio/archive/plays?id=${id}&limit=${n}`)).json();

test('ABC recent and backfill, SomaFM, Radio Paradise and 6 Music: each play kept once', async () => {
  test.setTimeout(60000);
  expect((await run('abc')).note).toBe('ABC: 4 new plays');                 // the last 4 hours
  expect((await run('abc')).note).toBe('ABC: 0 new plays');                 // not twice
  const p = await plays('abc:doublej'); expect(p[0]).toMatchObject({ song: 'Song 0', artist: 'Courtney Barnett', album: 'Album 0', year: 2024 });
  expect(asked.some(x => x.includes('station=doublej') && x.includes('limit=100'))).toBe(true);
  for (let i = 0; i < 4; i++) await run('abc-back');                        // each ABC station steps back a day; Double J goes first
  await expect.poll(async () => (await plays('abc:doublej', 500)).length, { timeout: 30000 }).toBeGreaterThanOrEqual(24);
  const st = (await (await fetch(B + '/api/radio/archive')).json());
  expect(st.list.find(s => s.id === 'abc:doublej')).toMatchObject({ name: 'Double J' });
  expect(st.list.find(s => s.id === 'abc:doublej').backfill).toMatch(/^\d{4}-\d\d-\d\d$/);
  expect((await run('soma')).note).toBe('SomaFM: 2 new plays on 1 channels');
  expect((await run('soma')).note).toBe('SomaFM: 0 new plays on 1 channels');
  expect((await plays('soma:indiepop'))[0]).toMatchObject({ artist: 'Beach House', song: 'Modern Love Stories', album: 'Once Twice Melody' });
  expect((await run('rp')).note).toBe('Radio Paradise: 1 new'); expect((await run('rp')).note).toBe('Radio Paradise: same song');
  expect((await plays('rp:main'))[0]).toMatchObject({ artist: 'Ezra Collective', album: "Dance, No One's Watching", year: 2024 });
  expect((await run('bbc')).note).toBe('6 Music: 2 new'); expect((await run('bbc')).note).toBe('6 Music: 0 new');
  expect((await plays('bbc:6music')).map(x => x.song)).toEqual(['Catch These Fists', 'Grace']);
  const top = await (await fetch(B + '/api/radio/archive/top?id=abc:doublej&days=30')).json();
  expect(top.map(t => t.artist).sort()).toEqual(['Courtney Barnett', 'Urthboy']);
  expect((await (await fetch(B + '/api/radio/archive/artist?name=urthboy')).json()).stations[0]).toMatchObject({ id: 'abc:doublej', kind: 'history' });   // the artist page's "On other stations" (2026-12-09)
});

test('The Current: the dataset a year at a time (Minneapolis time), then its daily pages', async () => {
  expect((await run('current-pages')).note).toBe('Waiting for the dataset');
  expect((await run('current-csv')).note).toBe('The Current 2023: 2 new of 2');
  expect((await run('current-csv')).note).toBe('The Current 2022: 1 new of 1');
  expect((await run('current-csv')).note).toBe('The Current: all of 2005–2023 is in');
  const p = await plays('mpr:current');
  expect(p.find(x => x.artist === 'The Shins')).toMatchObject({ song: 'Turn a Square', album: '89.3 In Studio Performance', label: 'Sub Pop', at: '2023-07-04T17:00:00.000Z' });
  expect(p.find(x => x.artist === 'Kid606')).toMatchObject({ song: 'Done with the Scene, Live', at: '2023-12-23T05:56:00.000Z' });
  expect((await run('current')).note).toBe('The Current: 2 new plays');                       // today and yesterday's pages
  expect((await run('current')).note).toBe('The Current: 0 new plays');
  expect((await plays('mpr:current'))[0]).toMatchObject({ artist: 'Boygenius', song: 'Not Strong Enough', album: 'The Record' });
  expect((await run('current-pages')).note).toMatch(/^The Current: at \d{4}-\d\d-\d\d \(3 new\)$/);   // back from the day before yesterday
});

test('iHeart: the free sample read page by page, kept by genre (no country, talk or news), once each', async () => {
  expect((await run('iheart')).note).toBe('iHeart: 2 of 5 read (1 new)');
  expect((await run('iheart')).note).toBe('iHeart: 4 of 5 read (2 new)');
  expect((await run('iheart')).note).toBe('iHeart: read all 5 sample plays, 0 new');            // news and talk left out
  expect((await run('iheart')).note).toBe('iHeart: 2 of 5 read (0 new)');                       // the next week's read starts over; nothing twice
  expect((await plays('iheart:rock')).map(x => x.artist).sort()).toEqual(['Foo Fighters', 'IDLES']);
  expect((await plays('iheart:hiphop'))[0]).toMatchObject({ artist: 'Kendrick Lamar', show: 'Power 105.1' });
  expect(await plays('iheart:classic')).toEqual([]);                                             // country isn't kept
});

test('the weekly backup: a copy in backups/ that opens, once a day', async () => {
  expect((await run('backup')).note).toMatch(/^Station histories copied to backups \(\d+ MB\)$/);
  expect((await run('backup')).note).toBe('Station histories: already copied today');
  const { readdirSync } = await import('node:fs'); const { DatabaseSync } = await import('node:sqlite');
  const f = readdirSync(join(dir, 'backups')).find(x => /^stations-.*\.db$/.test(x)); expect(f).toBeTruthy();
  const b = new DatabaseSync(join(dir, 'backups', f)); expect(b.prepare("SELECT COUNT(*) AS n FROM st_plays WHERE station = 'abc:doublej'").get().n).toBeGreaterThan(0); b.close();
});

test('the Station histories page', async ({ page }) => {
  const errs = []; page.on('pageerror', e => errs.push(String(e)));
  await page.goto(B + '/#view-stations'); await expect(page.locator('#sync')).toBeVisible({ timeout: 10000 });
  await page.locator('.st-st', { hasText: 'Double J' }).click();
  await expect(page.locator('.st-d')).toContainText('Most played', { timeout: 10000 });
  await expect(page.locator('.st-top')).toContainText('Courtney Barnett');
  await expect(page.locator('.st-d .rd-pl li').first()).toContainText('Song 0');
  expect(errs).toEqual([]);
});

// The Current's playlist pages since 2024 (found 2026-12-09): no __NEXT_DATA__, the plays come inside
// self.__next_f.push([1, "…"]) strings, each with play_id, played_at and a song {title, artist, album}
test("The Current's newer page format is read", () => {
  const play = (id, t, title, artist, album) => ({ service_id: 1, play_id: id, played_at: t, additional_text: null, song: { song_id: 1, title, duration: '3:07', album_mbid: null, artist, artist_ulid: 'x', album, songs_by_artist: null } });
  const inner = '0:["$","div",null,{"plays":' + JSON.stringify([play(53196883, '2026-12-08T23:52:25.000-06:00', 'Roses', 'CHVRCHES', "All The King's Men"), play(53196843, '2026-12-08T23:48:46.000-06:00', 'Lonely in the Future', 'The Strokes', 'Reality Awaits')]) + '}]';
  const html = `<html><script>self.__next_f.push([1,${JSON.stringify(inner)}])</script></html>`;
  const out = execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', '-e', `const S = require('./server/services/stations.js'); console.log(JSON.stringify(S.currentPagePlays(${JSON.stringify(html)})))`], { encoding: 'utf8', env: { ...process.env, STATIONS: '0' } });
  expect(JSON.parse(out.trim().split('\n').at(-1))).toEqual([
    { at: Date.parse('2026-12-08T23:52:25-06:00') / 1000, artist: 'CHVRCHES', song: 'Roses', album: "All The King's Men", src: 'pg:53196883' },
    { at: Date.parse('2026-12-08T23:48:46-06:00') / 1000, artist: 'The Strokes', song: 'Lonely in the Future', album: 'Reality Awaits', src: 'pg:53196843' }]);
});

test('KCRW: recent plays, the history back to its start, breaks left out', async () => {
  const r = await run('kcrw'); expect(r.note).toMatch(/^KCRW: [12] new plays$/);                 // today and yesterday
  for (let i = 0; i < 6; i++) { const b = await run('kcrw-back'); if (b.done) break; }
  const p = await plays('kcrw:music');
  expect(p[0]).toMatchObject({ artist: 'Khruangbin', song: 'Maria También', album: 'Con Todo El Mundo', label: 'Dead Oceans', year: 2018, show: 'Morning Becomes Eclectic · Anne Litt' });
  expect(p.some(x => /break/i.test(x.artist))).toBe(false);
  expect(new Set(p.map(x => x.at)).size).toBe(p.length);                                           // each day once
  const st = (await (await fetch(B + '/api/radio/archive')).json()).list.find(s => s.id === 'kcrw:music');
  expect(st).toMatchObject({ name: 'KCRW', backfill: 'done' });
});
