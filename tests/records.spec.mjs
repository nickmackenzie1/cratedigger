// Your records (2026-11-30), against a fake Discogs and a KEXP history seeded on disk: the overview and value, the
// shelf and crates, Pull a record with its songs from the music folder, ratings and notes going back to Discogs,
// KEXP and your shelf, top prices on wants, the listening booth, the collector lists, and the record store.
import { test, expect } from '@playwright/test';
import { createServer } from 'node:http';
import { createServer as netServer } from 'node:net';
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
const freePort = () => new Promise(r => { const s = netServer().listen(0, () => { const p = s.address().port; s.close(() => r(p)); }); });
const rel = (id, artist, title, year, o = {}) => ({ id, instance_id: 1000 + id, folder_id: o.folder ?? 1, rating: o.rating || 0, date_added: o.added || '2026-03-01T10:00:00Z', notes: o.notes || [],
  basic_information: { id, master_id: o.master ?? id + 500, title, year, artists: [{ name: artist }], formats: [{ name: 'Vinyl', descriptions: ['LP', 'Album'] }], labels: [{ id: o.label || 77, name: o.labelName || 'Sub Pop', catno: 'SP' + id }], thumb: '', cover_image: '', genres: ['Rock'] } });
const COLLECTION = [
  rel(1, 'Wet Leg', 'Wet Leg', 2022, { folder: 3, added: '2026-02-01T10:00:00Z', notes: [{ field_id: 1, value: '12' }] }),
  rel(2, 'Alvvays', 'Antisocialites', 2017, { rating: 4, added: '2026-05-01T10:00:00Z' }),
  rel(3, 'Nirvana', 'Bleach', 2009, { master: 900, added: '2025-06-01T10:00:00Z' }),
  rel(4, 'Mudhoney', 'Superfuzz Bigmuff', 1988, { added: '2026-08-01T10:00:00Z' }),
];
const WANTS = [{ id: 50, rating: 0, notes: 'Top price: 30', date_added: '2026-10-01T00:00:00Z', basic_information: { id: 50, master_id: 650, title: 'Blue Rev', year: 2022, artists: [{ name: 'Alvvays' }], formats: [{ name: 'Vinyl' }], labels: [{ id: 88, name: 'Polyvinyl', catno: 'PRC-450' }], thumb: '', cover_image: '' } }];
let fake, F, PORT, B, server, dir, asked = [];
const RELEASES = {
  1: { title: 'Wet Leg', artists: [{ name: 'Wet Leg' }], community: { have: 9000, want: 2000 }, lowest_price: 31, num_for_sale: 40, tracklist: [{ title: 'Being in Love' }, { title: 'Chaise Longue' }], videos: [] },
  2: { title: 'Antisocialites', artists: [{ name: 'Alvvays' }], community: { have: 3000, want: 2500 }, lowest_price: 45, num_for_sale: 12, tracklist: [{ title: 'In Undertow' }, { title: 'Dreams Tonite' }], videos: [] },
  3: { title: 'Bleach', artists: [{ name: 'Nirvana' }], community: { have: 50000, want: 4000 }, lowest_price: 28, num_for_sale: 300, tracklist: [{ title: 'Blew' }], videos: [] },
  4: { title: 'Superfuzz Bigmuff', artists: [{ name: 'Mudhoney' }], community: { have: 400, want: 1200 }, lowest_price: 150, num_for_sale: 2, tracklist: [{ title: 'Need' }], videos: [] },
  50: { title: 'Blue Rev', artists: [{ name: 'Alvvays' }], community: { have: 8000, want: 6000 }, lowest_price: 25, num_for_sale: 6, tracklist: [{ title: 'Pharmacist' }, { title: 'Belinda Says' }], videos: [{ uri: 'https://www.youtube.com/watch?v=abcdefghijk', title: 'Alvvays - Belinda Says', duration: 200 }] },
  7001: { title: 'Lot\'s of Hope', artists: [{ name: 'Pom Pom Squad' }], community: { have: 300, want: 100 }, lowest_price: 30, num_for_sale: 3, tracklist: [{ position: 'A1', title: 'Lux', duration: '3:30' }, { position: 'A2', title: 'Head Over Heels', duration: '2:00' }, { type_: 'heading', title: 'Side B' }, { position: 'B1', title: 'Second Mind', duration: '' }], videos: [] },
};
const SEC = d => Math.floor(Date.parse(d) / 1000);
test.beforeAll(async () => {
  fake = createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x'); let body = ''; for await (const c of req) body += c;
    asked.push(req.method + ' ' + u.pathname + u.search + (body ? ' ' + body : ''));
    const json = (o, code = 200) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    const P = u.pathname, M = req.method;
    if (P === '/oauth/identity') return json({ username: 'nickm' });
    if (P === '/users/nickm/collection/folders/0/releases') return json({ pagination: { page: 1, pages: 1 }, releases: COLLECTION });
    if (P === '/users/nickm/wants') return json({ pagination: { page: 1, pages: 1 }, wants: WANTS });
    if (P === '/users/nickm/collection/folders' && M === 'GET') return json({ folders: [{ id: 0, name: 'All', count: 4 }, { id: 1, name: 'Uncategorized', count: 3 }, { id: 3, name: 'Sunday morning', count: 1 }] });
    if (P === '/users/nickm/collection/folders' && M === 'POST') return json({ id: 9, name: JSON.parse(body).name, count: 0 }, 201);
    if (P === '/users/nickm/collection/fields') return json({ fields: [{ id: 1, name: 'Paid', type: 'textarea', public: false }, { id: 2, name: 'Found at', type: 'textarea', public: false }] });
    if (P === '/users/nickm/collection/value') return json({ minimum: 'CA$120.00', median: 'CA$254.50', maximum: 'CA$410.00' });
    let m;
    if ((m = /^\/releases\/(\d+)$/.exec(P)) && RELEASES[m[1]]) { const r = RELEASES[m[1]]; return json({ id: +m[1], year: 2020, labels: [{ id: 77, name: 'Sub Pop', catno: 'SP' + m[1] }], formats: [{ name: 'Vinyl', descriptions: ['LP'] }], ...r }); }
    if ((m = /^\/marketplace\/stats\/(\d+)$/.exec(P))) return json({ lowest_price: { value: +m[1] === 50 ? 24.5 : 30, currency: 'CAD' }, num_for_sale: 5 });
    if (P === '/masters/900/versions') return json({ versions: [{ id: 3, title: 'Bleach', label: 'Sub Pop', catno: 'SP34', country: 'US', released: '2009', format: 'LP, Album, RE', major_formats: ['Vinyl'] }, { id: 31, title: 'Bleach', label: 'Sub Pop', catno: 'SP34', country: 'US', released: '1989', format: 'LP, Album', major_formats: ['Vinyl'], stats: { community: { in_collection: 4000, in_wantlist: 9000 } } }] });
    if ((m = /^\/masters\/(\d+)\/versions$/.exec(P))) return json({ versions: [] });
    if (P === '/labels/77') return json({ id: 77, name: 'Sub Pop' });
    if (P === '/labels/77/releases') return json({ pagination: { pages: 1 }, releases: [{ id: 801, artist: 'Mudhoney', title: 'Every Good Boy Deserves Fudge', year: 1991, catno: 'SP105', format: 'LP, Album' }, { id: 802, artist: 'Nirvana', title: 'Bleach', year: 1989, catno: 'SP34', format: 'LP, Album' }, { id: 803, artist: 'Tad', title: 'God\'s Balls', year: 1989, catno: 'SP27', format: 'LP' }, { id: 804, artist: 'Someone', title: 'A Single', year: 1990, catno: 'SP9', format: '7"' }] });
    if (P === '/database/search') { const bc = u.searchParams.get('barcode'), q = u.searchParams.get('q') || '';
      if (bc === '0123456789012' || /pom pom/i.test(q)) return json({ results: [{ id: 7001, title: 'Pom Pom Squad - Lot\'s of Hope', year: '2021', country: 'US', format: ['Vinyl', 'LP'], label: ['City Slang'], catno: 'SLANG123', community: { have: 300, want: 100 } }] });
      if (/Superfuzz/i.test(u.searchParams.get('release_title') || '')) return json({ results: [{ id: 4, title: 'Mudhoney - Superfuzz Bigmuff' }] });
      if (/Hounds/i.test(u.searchParams.get('release_title') || '')) return json({ results: [{ id: 7002, title: 'X - Y' }] });
      return json({ results: [] }); }
    if (P === '/users/nickm/collection/folders/1/releases/7001' && M === 'POST') return json({ instance_id: 9999, resource_url: '' }, 201);
    if (/^\/users\/nickm\/collection\/folders\/\d+\/releases\/\d+\/instances\/\d+(\/fields\/\d+)?$/.test(P) && M === 'POST') { res.writeHead(204); return res.end(); }
    if (P === '/1/submit-listens' && M === 'POST') return json({ status: 'ok' });
    if (P === '/users/nickm/wants/50' && M === 'POST') return json({ id: 50, notes: JSON.parse(body).notes });
    if (P === '/users/nickm/wants/7001' && M === 'PUT') return json({ id: 7001 }, 201);
    res.writeHead(404); res.end('{}');
  });
  await new Promise(r => fake.listen(0, '127.0.0.1', r)); F = `http://127.0.0.1:${fake.address().port}`;
  dir = mkdtempSync(join(tmpdir(), 'cadence-rec-')); PORT = await freePort(); B = `http://localhost:${PORT}`;
  // KEXP history: Wet Leg's record (heavy rotation), a Mudhoney record you don't own, and rotation you don't own
  const k = new DatabaseSync(join(dir, 'kexp.db'));
  k.exec(`CREATE TABLE kexp_plays (id INTEGER PRIMARY KEY, airdate INTEGER NOT NULL, artist TEXT, song TEXT, album TEXT, label TEXT, release_date TEXT, rotation TEXT, comment TEXT, live INTEGER, local INTEGER, request INTEGER, image TEXT, show_id INTEGER);
    CREATE TABLE kexp_shows (id INTEGER PRIMARY KEY, program TEXT, tags TEXT, hosts TEXT, start INTEGER, tagline TEXT, image TEXT);
    CREATE TABLE kexp_meta (k TEXT PRIMARY KEY, v TEXT); INSERT INTO kexp_meta VALUES ('fix_airbreak', '1'), ('fix_inclusive', '1');`);
  k.prepare("INSERT INTO kexp_shows VALUES (1, 'The Morning Show', '', 'John Richards', 0, '', '')").run();
  const ins = k.prepare('INSERT INTO kexp_plays (airdate, artist, song, album, rotation, show_id) VALUES (?, ?, ?, ?, ?, 1)');
  for (let i = 0; i < 30; i++) ins.run(SEC('2021-10-01') + i * 86400, 'Wet Leg', 'Chaise Longue', 'Wet Leg', 'Heavy');
  for (let i = 0; i < 12; i++) ins.run(SEC('1992-01-01') + i * 86400, 'Mudhoney', 'Suck You Dry', 'Piece of Cake', 'Medium');
  for (let i = 0; i < 20; i++) ins.run(SEC('2015-03-01') + i * 86400, 'Courtney Barnett', 'Pedestrian at Best', 'Sometimes I Sit and Think, and Sometimes I Just Sit', 'Heavy');
  k.close();
  // the music folder: Wet Leg's record
  const music = join(dir, 'music'); mkdirSync(join(music, 'Wet Leg', 'Wet Leg'), { recursive: true });
  writeFileSync(join(music, 'Wet Leg', 'Wet Leg', '01 Being in Love.mp3'), Buffer.alloc(2048)); writeFileSync(join(music, 'Wet Leg', 'Wet Leg', '02 Chaise Longue.mp3'), Buffer.alloc(2048));
  server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server.js'], { env: { ...process.env, PORT: String(PORT), DATA_DIR: dir, DISCOGS_TOKEN: 'tok-abc123', DISCOGS_API: F, DISCOGS_GAP_MS: '0', LISTENBRAINZ_TOKEN: 'lbtok', LISTENBRAINZ_API: F, KEXP_LOG: '1', KEXP_API: F, KEXP_BACKFILL_DAYS: '0', MUSIC_DIR: music, RADIO_HISTORY: '0' }, stdio: 'ignore' });
  for (let i = 0; i < 150; i++) { try { if ((await fetch(B + '/api/health')).ok) break; } catch {} await new Promise(r => setTimeout(r, 100)); }
});
test.afterAll(() => { server && server.kill(); fake && fake.close(); rmSync(dir, { recursive: true, force: true }); });
const J = async (p, body) => { const r = await fetch(B + '/api/radar/records' + p, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}); return r.json(); };

test('the NAS side: sync, details, KEXP and your shelf, prices, collector, the store', async () => {
  test.setTimeout(90000);
  expect((await J('')).pending).toBe(true);
  expect((await J('/build', {})).ok).toBe(true);
  const ov = await J('');
  expect(ov).toMatchObject({ on: true, records: 4, wants: 1, curr: 'CAD', fields: { paid: { id: 1 }, found: { id: 2 } }, details: { cached: 5, total: 5 } });
  expect(ov.folders.map(f => f.name)).toEqual(['Uncategorized', 'Sunday morning']);
  expect(ov.value.latest).toMatchObject({ min: 120, med: 254.5, max: 410 });
  expect(asked.some(x => /\/releases\/1\?curr_abbr=CAD/.test(x))).toBe(true);
  // the shelf by crate
  expect((await J('/shelf?folder=3')).list.map(r => r.title)).toEqual(['Wet Leg']);
  // Pull a record: Wet Leg has its songs in the music folder, in tracklist order
  const p = await J('/pull', { rid: 1 });
  expect(p.record).toMatchObject({ title: 'Wet Leg', have: 9000, lowest: 31 });
  expect(p.files).toEqual(['Wet Leg/Wet Leg/01 Being in Love.mp3', 'Wet Leg/Wet Leg/02 Chaise Longue.mp3']);
  expect((await J('/pulled', { rid: 1 })).times).toBe(1);
  // rating and notes go to Discogs
  await J('/rate', { iid: 1002, rating: 5 });
  expect(asked.some(x => x.startsWith('POST /users/nickm/collection/folders/1/releases/2/instances/1002 {"rating":5}'))).toBe(true);
  await J('/note', { iid: 1001, field: 'found', value: 'Value Village' });
  expect(asked.some(x => x.startsWith('POST /users/nickm/collection/folders/3/releases/1/instances/1001/fields/2'))).toBe(true);
  await J('/move', { iid: 1002, to: 3 });
  expect((await J('/shelf?folder=3')).list.map(r => r.title).sort()).toEqual(['Antisocialites', 'Wet Leg']);
  expect((await J('/crate', { name: 'Dinner' })).id).toBe(9);
  // KEXP and your shelf
  const radio = await J('/radio');
  expect(radio.played).toEqual([expect.objectContaining({ title: 'Wet Leg', plays: 30, heavy: 30, firstBy: 'John Richards', firstShow: 'The Morning Show' })]);
  expect(radio.deep.map(r => r.title)).toEqual(['Piece of Cake']);
  expect(radio.missing.map(r => r.title)).toContain('Sometimes I Sit and Think, and Sometimes I Just Sit');
  expect(radio.missing.map(r => r.title)).not.toContain('Wet Leg');
  // wants: the top price from the want's notes, and its price
  const w = await J('/wants');
  expect(w.list[0]).toMatchObject({ title: 'Blue Rev', top: 30, lowest: 24.5, forSale: 5 });
  await J('/top', { rid: 50, top: 22 });
  expect(asked.some(x => x.startsWith('POST /users/nickm/wants/50 {"notes":"Top price: 22"}'))).toBe(true);
  const b = await J('/booth?rid=50');
  expect(b.tracks).toEqual(['Pharmacist', 'Belinda Says']); expect(b.videos[0].uri).toContain('abcdefghijk');
  // collector: Sub Pop's run, Bleach's first pressing, rare pulls
  const c = await J('/collector');
  const sp = c.runs.find(l => l.name === 'Sub Pop');
  expect(sp.missing.map(m => m.title)).toEqual(['Every Good Boy Deserves Fudge', 'God\'s Balls']);   // not Bleach (yours), not the 7"
  expect(c.pressings[0]).toMatchObject({ title: 'Bleach', myYear: 2009, first: { year: 1989, rid: 31 } });
  expect(c.rare[0].title).toBe('Superfuzz Bigmuff');
  expect(c.valuable[0].title).toBe('Superfuzz Bigmuff');
  const y = await J('/year?y=2026');
  expect(y).toMatchObject({ year: 2026, count: 3 });
  expect(y.first.title).toBe('Wet Leg'); expect(y.valuable.title).toBe('Superfuzz Bigmuff'); expect(y.kexp.title).toBe('Wet Leg');
  expect(y.deal).toMatchObject({ title: 'Wet Leg', paid: 12, lowest: 31 });
  // record store: a barcode, the sticker price, then buying it with what you paid and where
  const s = await J('/lookup?barcode=0123456789012&sticker=20');
  expect(s.results[0]).toMatchObject({ rid: 7001, artist: 'Pom Pom Squad', title: 'Lot\'s of Hope', ownThis: false, lowest: 30, verdict: { kind: 'find' } });
  const a = await J('/add', { rid: 7001, paid: '20', found: 'Brian\'s Record Option' });
  expect(a).toMatchObject({ ok: true, iid: 9999, saved: ['paid', 'found'] });
  expect(asked.some(x => x.startsWith('POST /users/nickm/collection/folders/1/releases/7001/instances/9999/fields/1'))).toBe(true);
  expect((await J('/lookup?q=pom%20pom')).results[0].ownThis).toBe(true);
});

test('the page: tabs, pulling a record, the rotation, top prices, the booth, the year cards and the store', async ({ page }) => {
  test.setTimeout(90000);
  const errs = []; page.on('pageerror', e => errs.push(String(e)));
  await page.goto(B + '/#view-records'); await expect(page.locator('#sync')).toBeVisible({ timeout: 10000 });
  await expect(page.locator('.rc-sum')).toContainText('5 records', { timeout: 15000 });
  await expect(page.locator('.rc-sum')).toContainText('worth about');
  // the shelf: value, crates, a record opened
  await expect(page.getByText('What your shelf is worth')).toBeVisible();
  await expect(page.locator('.rc-chips, .kx-chips').filter({ hasText: 'Sunday morning' })).toBeVisible();
  await page.getByRole('button', { name: 'Pull a record' }).click();
  await expect(page.locator('.rc-pull.on .rc-pt')).toBeVisible();
  await page.locator('.rc-tile', { hasText: 'Superfuzz Bigmuff' }).click();
  await expect(page.locator('.rc-open')).toContainText('400 people have it');
  // on the radio
  await page.locator('.kx-chip[data-v=radio]').click();
  await expect(page.getByText('KEXP has played 1 of your 5 records')).toBeVisible({ timeout: 15000 });
  await expect(page.locator('.rc-card', { hasText: 'Your records on the radio' })).toContainText('John Richards');
  await expect(page.locator('.rc-card', { hasText: "KEXP rotation you don't own" })).toContainText('Courtney Barnett');
  // wantlist: under your top price, the booth
  await page.locator('.kx-chip[data-v=wants]').click();
  await expect(page.locator('.rc-li', { hasText: 'Blue Rev' })).toContainText('From', { timeout: 15000 });
  await page.locator('.rc-li', { hasText: 'Blue Rev' }).getByRole('button', { name: 'Listen' }).click();
  await expect(page.locator('.rc-booth')).toContainText('Belinda Says');
  await expect(page.locator('.rc-booth .rc-vid')).toHaveCount(1);
  // collector: the year's cards turn over
  await page.locator('.kx-chip[data-v=collector]').click();
  const card = page.locator('.rc-holo', { hasText: 'Most valuable' }).first(); await expect(card).toBeVisible({ timeout: 15000 });
  await card.click(); await expect(card).toHaveClass(/flip/);
  await expect(page.locator('.rc-run', { hasText: 'Sub Pop' })).toBeVisible();
  // record store
  await page.locator('.kx-chip[data-v=store]').click();
  await page.getByLabel('Barcode, catalogue number or name').fill('pom pom');
  await page.getByLabel('Sticker price').fill('50');
  await page.getByRole('button', { name: 'Look it up' }).click();
  await expect(page.locator('.rc-hit')).toContainText('You own this pressing', { timeout: 15000 });
  await expect(page.locator('.rc-verdict')).toHaveText('Discogs has it for less (before shipping)');
  expect(errs).toEqual([]);
});

test('on the turntable: find a record, log a side, its songs timed back from now and sent on', async ({ page }) => {
  const errs = []; page.on('pageerror', e => errs.push(String(e)));
  const sd = await J('/sides?rid=7001');
  expect(sd.tracks.map(t => [t.pos, t.title, t.secs])).toEqual([['A1', 'Lux', 210], ['A2', 'Head Over Heels', 120], ['B1', 'Second Mind', null]]);
  await page.goto(B + '/#view-records'); await expect(page.locator('#sync')).toBeVisible({ timeout: 10000 });
  await page.locator('[data-r=tab][data-v=turntable]').click();
  await page.getByLabel("Find the record you're playing").fill('0123456789012');
  await page.getByRole('button', { name: 'Find it' }).click();
  await page.getByRole('button', { name: 'This one' }).first().click();
  await expect(page.getByRole('button', { name: /I played side A/ })).toContainText('(2 songs, 6 min)');
  const before = Math.floor(Date.now() / 1000);
  await page.getByRole('button', { name: /I played side A/ }).click();
  await expect(page.locator('.rc-card', { hasText: 'Recent spins' })).toContainText("Lot's of Hope");
  await expect(page.locator('.rc-card', { hasText: 'Recent spins' })).toContainText('Side A · 2 songs');
  // sent to ListenBrainz: the second song ends now, the first ended when the second began
  await expect.poll(() => asked.filter(x => x.startsWith('POST /1/submit-listens')).length, { timeout: 10000 }).toBeGreaterThanOrEqual(1);
  const sent = asked.filter(x => x.startsWith('POST /1/submit-listens')).flatMap(x => JSON.parse(x.slice(x.indexOf(' {') + 1)).payload);
  const lux = sent.find(p => p.track_metadata.track_name === 'Lux'), hh = sent.find(p => p.track_metadata.track_name === 'Head Over Heels');
  expect(lux.track_metadata).toMatchObject({ artist_name: 'Pom Pom Squad', additional_info: { media_player: 'Turntable', release_name: "Lot's of Hope" } });
  expect(hh.listened_at - lux.listened_at).toBe(210);
  expect(Math.abs(hh.listened_at + 120 - before)).toBeLessThan(15);
  expect((await J('/spins')).recent[0]).toMatchObject({ rid: 7001, side: 'A', songs: 2, mins: 6 });
  expect(errs).toEqual([]);
});

test('a photo of a barcode is read in the browser (the iPhone way)', async ({ page }) => {
  const errs = []; page.on('pageerror', e => errs.push(String(e)));
  await page.goto(B + '/#view-records'); await expect(page.locator('#sync')).toBeVisible({ timeout: 10000 });
  await page.locator('[data-r=tab][data-v=turntable]').click();
  // draw an EAN-13 barcode for 0123456789012 and hand it to the photo input as a PNG
  const png = await page.evaluate(() => {
    const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
    const G = L.map(c => c.split('').reverse().map(b => b === '1' ? '0' : '1').join('').split('').reverse().join('')).map(c => c.split('').reverse().join(''));
    const R = L.map(c => c.split('').map(b => b === '1' ? '0' : '1').join(''));
    const PAR = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];
    const d = '0123456789012'.split('').map(Number);
    let bits = '101'; for (let i = 1; i <= 6; i++) bits += PAR[d[0]][i - 1] === 'L' ? L[d[i]] : G[d[i]];
    bits += '01010'; for (let i = 7; i <= 12; i++) bits += R[d[i]]; bits += '101';
    const c = document.createElement('canvas'), m = 3; c.width = (bits.length + 20) * m; c.height = 160; const x = c.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.fillStyle = '#000';
    [...bits].forEach((b, i) => { if (b === '1') x.fillRect((i + 10) * m, 10, m, 140); });
    return c.toDataURL('image/png').split(',')[1];
  });
  await page.locator('input[data-r=tt-photo]').setInputFiles({ name: 'barcode.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  await expect(page.getByLabel("Find the record you're playing")).toHaveValue('123456789012', { timeout: 15000 });   // read as a UPC-A; found either way
  await expect(page.getByRole('button', { name: 'This one' }).first()).toBeVisible();
  expect(errs).toEqual([]);
});
