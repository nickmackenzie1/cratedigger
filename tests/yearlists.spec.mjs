// Year-end lists (2026-12-08): a site's index read for its best-of lists, each list read from its headings, from the
// data a script-built page carries, or by the AI (kept only where the names are on the page), then checked against
// KEXP's playlist: the picks on more than one site, the ones KEXP played first and the ones no station played.
import { test, expect } from '@playwright/test';
import { createServer } from 'node:http';
import { createServer as netServer } from 'node:net';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
const freePort = () => new Promise(r => { const s = netServer().listen(0, () => { const p = s.address().port; s.close(() => r(p)); }); });
const T = d => Math.floor(Date.parse(d + 'T18:00:00Z') / 1000);

const page = (title, body) => `<!doctype html><html><head><title>${title}</title></head><body><nav><a href="/">Home</a></nav><h1>${title}</h1>${body}<h3>Related Stories</h3></body></html>`;
const PAGES = {
  '/lists/2026/': page('Year in review 2026', `<a href="/2026/best-albums-of-2026/">The 10 Best Albums Of 2026</a> <a href="/2026/best-songs-2026/">Best songs of 2026</a>
    <a href="/2026/news-tour/">Band announces tour</a> <a href="/2025/best-albums-of-2025/">Best Albums Of 2025</a> <a href="/2026/top-picks-2026/">Our top picks of 2026</a>
    <a href="/2026/staff-favourites-2026/">Staff favourites 2026</a> <a href="https://elsewhere.example/best-2026/">Best of 2026 elsewhere</a>`),
  '/2026/best-albums-of-2026/': page('The 10 Best Albums Of 2026', ['3. Searows – Death in the Business of Whaling (Last Recordings)', '2. Built to Spill – Carry the Zero (Warner)', '1. Lambchop – Punching the Clown (Merge)', '4. Hiss Golden Messenger – Jump for Joy', '5. Glob Deejay – Rave Notes'].map(x => `<h2>${x}</h2><p>Words about it.</p>`).join('')),
  '/2026/best-songs-2026/': page('Best songs of 2026', '<ul>' + ['Built to Spill - “Carry the Zero”', 'Wet Leg – “Catch These Fists”', 'Searows – “Dearly Missed”', 'Mk.gee – “Alesis”', 'Nilüfer Yanya – “Method Actor”'].map(x => `<li>${x}</li>`).join('') + '</ul>'),
  // built by script: the list only in the page's data
  '/2026/top-picks-2026/': page('Our top picks of 2026', `<div id="app"></div><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { picks: [{ name: 'Searows – Death in the Business of Whaling' }, { name: 'Lambchop – Punching the Clown' }, { name: 'Tomberlin – Projected Self' }, { name: 'Squirrel Flower – Tomorrow’s Fire' }, { name: 'Waxahatchee – Tigers Blood' }] } })}</script>`),
  // prose only: for the AI
  '/rank/best-of-2026': page('Best Albums of 2026: the ranking', ['1. Searows – Death in the Business of Whaling', '2. Tomberlin – Projected Self', '3. Mk.gee – Two Star & the Dream Police', '4. Wet Leg – Moisturizer', '5. Lambchop – Punching the Clown'].map(x => `<h3>${x}</h3>`).join('')),
  '/2026/staff-favourites-2026/': page('Staff favourites 2026', '<p>Nothing beat Searows and their record Death in the Business of Whaling this year. We also loved Lambchop, whose Punching the Clown we played all winter, and Tomberlin for Projected Self.</p>'),
};
let fake, B, server, dir;
test.beforeAll(async () => {
  fake = createServer(async (req, res) => {
    if (req.url.startsWith('/checked/')) { res.writeHead(403, { 'Content-Type': 'text/html' }); return res.end('<html><head><title>Just a moment...</title></head><body><script src="https://challenges.cloudflare.com/x.js"></script></body></html>'); }
    if (PAGES[req.url]) { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end(PAGES[req.url]); }
    if (req.url === '/api/tags') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ models: [{ name: 'qwen3:8b' }] })); }
    if (req.url === '/api/chat') {
      let body = ''; for await (const c of req) body += c; const p = JSON.parse(body).messages.at(-1).content;
      const rows = p.includes('Staff favourites') ? [{ pos: null, artist: 'Searows', title: 'Death in the Business of Whaling', kind: 'album' }, { artist: 'Lambchop', title: 'Punching the Clown', kind: 'album' }, { artist: 'Tomberlin', title: 'Projected Self', kind: 'album' }, { artist: 'Phoebe Bridgers', title: 'Punisher', kind: 'album' }] : [];
      res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ message: { content: JSON.stringify(rows) }, prompt_eval_count: 100, eval_count: 40 }));
    }
    res.writeHead(404); res.end();
  });
  await new Promise(r => fake.listen(0, '127.0.0.1', r)); const F = `http://127.0.0.1:${fake.address().port}`;
  dir = mkdtempSync(join(tmpdir(), 'cadence-yl-')); const PORT = await freePort(); B = `http://localhost:${PORT}`;
  const k = new DatabaseSync(join(dir, 'kexp.db'));
  k.exec(`CREATE TABLE kexp_plays (id INTEGER PRIMARY KEY, airdate INTEGER NOT NULL, artist TEXT, song TEXT, album TEXT, label TEXT, release_date TEXT, rotation TEXT, comment TEXT, live INTEGER, local INTEGER, request INTEGER, image TEXT, show_id INTEGER);
    CREATE TABLE kexp_meta (k TEXT PRIMARY KEY, v TEXT); INSERT INTO kexp_meta VALUES ('fix_airbreak', '1'), ('fix_inclusive', '1');`);
  const ins = k.prepare('INSERT INTO kexp_plays (airdate, artist, song, album) VALUES (?, ?, ?, ?)');
  ins.run(T('2025-03-01'), 'Searows', 'Dearly Missed', 'Death in the Business of Whaling'); ins.run(T('2026-02-01'), 'Searows', 'Dearly Missed', 'Death in the Business of Whaling');
  ins.run(T('2026-05-01'), 'Lambchop', 'Punching the Clown', 'Punching the Clown (Deluxe Edition)');
  k.close();
  server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server.js'], { env: { ...process.env, PORT: String(PORT), DATA_DIR: dir, YL_TEST_ORIGIN: F + ',' + F.replace('127.0.0.1', 'localhost'), YL_RANKING_SITES: 'localhost', YL_BUILTIN: '0', YL_YEAR: '2026', YL_GAP_MS: '10', YL_STEP_HERE: '1', OLLAMA_URL: F, ANTHROPIC_API_KEY: '', CHARTS: '0', KEXP_LOG: '1', KEXP_API: F, KEXP_BACKFILL_DAYS: '0', RADIO_HISTORY: '0', STATIONS: '0', PITCHFORK: '0', RPM: '0' }, stdio: 'ignore' });
  for (let i = 0; i < 150; i++) { try { if ((await fetch(B + '/api/health')).ok) break; } catch {} await new Promise(r => setTimeout(r, 100)); }
  globalThis.F = F;
});
test.afterAll(() => { server && server.kill(); fake && fake.close(); rmSync(dir, { recursive: true, force: true }); });
const api = async (p, body) => (await fetch(B + '/api/radio/year-lists' + p, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {})).json();

test('the lists found and read, then checked against KEXP', async () => {
  test.setTimeout(60000);
  expect(await api('/sites', { action: 'add', url: globalThis.F + '/lists/2026/', name: 'Test Weekly' })).toMatchObject({ ok: true });
  expect((await api('/step', {})).note).toBe('Year-end lists: Test Weekly: 4 new lists');     // not the 2025 one, the news, or another site
  let n; for (let i = 0; i < 6 && !/lists read/.test(n = (await api('/step', {})).note); i++);
  expect(n).toBe('Year-end lists: 4 lists read for 2026');
  const L = await api('/lists');
  const by = Object.fromEntries(L.lists.map(l => [l.title, l]));
  expect(by['The 10 Best Albums Of 2026']).toMatchObject({ ranked: true, kind: 'albums', how: 'page' });
  expect(by['The 10 Best Albums Of 2026'].picks[0]).toEqual({ pos: 3, artist: 'Searows', title: 'Death in the Business of Whaling', extra: 'Last Recordings', kind: 'albums' });
  expect(by['Best songs of 2026'].picks.map(p => p.title)).toContain('Carry the Zero');
  expect(by['Our top picks of 2026']).toMatchObject({ how: 'page data' });
  expect(by['Staff favourites 2026']).toMatchObject({ how: 'AI, checked against the page', dropped: 1 });   // Phoebe Bridgers isn't on the page
  expect(by['Staff favourites 2026'].picks.map(p => p.artist)).toEqual(['Searows', 'Lambchop', 'Tomberlin']);
  const v = await api('');
  expect(v).toMatchObject({ year: 2026, lists: 4, sites: 1 });
  const most = v.consensus.find(g => g.title === 'Death in the Business of Whaling');
  expect(most.on.length).toBe(3);
  expect(most.kexp).toMatchObject({ first: '2025-03-01', n: 2 });                       // KEXP had it the year before
  expect(v.calledIt.map(g => g.title)).toContain('Death in the Business of Whaling');
  expect(v.all.find(g => g.title === 'Punching the Clown' && g.kind === 'albums').kexp).toMatchObject({ first: '2026-05-01' });   // the deluxe edition counts
  expect(v.unplayed.map(g => g.artist)).toContain('Tomberlin');
  expect(v.unplayed.map(g => g.artist)).not.toContain('Searows');
  // Who called it (2026-12-10): KEXP played that record first (no station or chart here has it)
  const wc = v.whoCalled.picks.find(x => x.title === 'Death in the Business of Whaling');
  expect(wc.first).toMatchObject({ who: 'KEXP', where: 'KEXP', date: '2025-03-01' });
  expect(v.whoCalled.board[0]).toMatchObject({ who: 'KEXP' });
});

test('a ranking shows beside the picks, not as one more list', async () => {
  expect((await api('/sites', { action: 'add', url: globalThis.F.replace('127.0.0.1', 'localhost') + '/rank/best-of-2026', name: 'The Ranking' })).ok).toBe(true);
  for (let i = 0; i < 4; i++) await api('/step', {});
  const v = await api('');
  expect(v).toMatchObject({ lists: 4, sites: 1, rankings: [{ name: 'The Ranking', n: 5 }] });
  expect(v.consensus.find(g => g.title === 'Death in the Business of Whaling')).toMatchObject({ sites: 1, rank: { pos: 1 } });
  expect(v.byRank.map(g => g.title).slice(0, 3)).toEqual(['Death in the Business of Whaling', 'Projected Self', 'Two Star & the Dream Police']);
  expect(v.byRank[2]).toMatchObject({ on: [], kexp: { plays: 0 } });          // only on the ranking: still shown there, checked like the rest
});

test('the page', async ({ page }) => {
  const errs = []; page.on('pageerror', e => errs.push(String(e)));
  await page.goto(B + '/#view-yearlists'); await expect(page.locator('#sync')).toBeVisible({ timeout: 10000 });
  await expect(page.getByText('4 lists from 1 publication')).toBeVisible();
  const r = page.locator('.yl-r', { hasText: 'Death in the Business of Whaling' }).first();
  await expect(r).toContainText('Test Weekly: The 10 Best Albums Of 2026 #3');
  await expect(r).toContainText('KEXP first played it March 1, 2025 (2 plays)');
  await expect(r).toContainText('Album of the Year #1');
  // Facts (2026-12-10): the shared drawer, from any row
  await r.locator('[data-facts]').click();
  await expect(page.locator('#modal .fx')).toContainText('On year-end lists'); await expect(page.locator('#modal .fx')).toContainText('Test Weekly');
  await expect(page.locator('#modal .fx-acts [data-pv]')).toHaveCount(1); await expect(page.locator('#modal .fx-acts [data-facts]')).toHaveCount(0);
  await page.locator('#modal [data-act="close-modal"]').click();
  await page.getByRole('tab', { name: 'By Album of the Year' }).click();
  await expect(page.locator('.yl-r').nth(1)).toContainText('Projected Self');
  await page.getByRole('tab', { name: 'Who called it' }).click();
  await expect(page.locator('.yl-board')).toContainText('KEXP');
  await expect(page.locator('.yl-r', { hasText: 'Death in the Business of Whaling' })).toContainText('First: KEXP, March 1, 2025');
  await page.getByRole('tab', { name: 'You and the critics' }).click();
  await expect(page.locator('.yl-you')).toContainText('You have 0 of the');
  // All time: the all-time lists sheet (seeded here as the monthly job would leave it)
  const y = new DatabaseSync(join(dir, 'yearlists.db')), L = JSON.stringify([{ id: 'rs', list: "Rolling Stone's 500 Greatest Albums of All Time", year: 2020, pos: 225 }, { id: 'dimery', list: '1001 Albums You Must Hear Before You Die (Robert Dimery)', year: 2016, pos: null }]);
  y.prepare('INSERT INTO canon VALUES (?, ?, ?, ?, ?, ?, ?)').run('wilco|yhf', 'wilco', 'Wilco', 'Yankee Hotel Foxtrot', 2002, 2, L); y.close();
  await page.getByRole('tab', { name: 'All time' }).click();
  const c = page.locator('.yl-r', { hasText: 'Yankee Hotel Foxtrot' });
  await expect(c).toContainText('Wilco · 2002'); await expect(c).toContainText('on 2 lists'); await expect(c).toContainText('Rolling Stone #225'); await expect(c).toContainText('1001 Albums');
  await expect(page.locator('.yl-note')).toContainText('u/PMc1579');
  await expect(page.locator('.yl-you')).toContainText('You have 0 of the top 1.');
  await page.getByRole('tab', { name: 'KEXP had it first' }).click();
  await expect(page.locator('.yl-r', { hasText: 'Searows' }).first()).toBeVisible();
  await page.getByRole('tab', { name: 'No station played' }).click();
  await expect(page.locator('.yl-r', { hasText: 'Tomberlin' })).toBeVisible();
  await page.getByRole('tab', { name: 'Every list' }).click();
  await expect(page.locator('details', { hasText: 'Staff favourites 2026' })).toContainText('read with the AI, checked against the page');
  await page.getByRole('tab', { name: 'Sites' }).click();
  await expect(page.locator('.yl-s li', { hasText: 'Test Weekly' })).toContainText('4 lists read');
  expect(errs).toEqual([]);
});

// Page furniture (2026-12-09): menus, prices and paywall boxes on every list page of a site were read as picks. An
// entry on 80% or more of a site's lists, a site's own words, or an "artist" with no letters is left out; a real pick
// on two of three lists stays.
test('page furniture is not a pick', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cadence-ylchrome-'));
  try {
    const out = execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', '-e', `
      const Y = require('./server/services/yearlists.js'), d = Y.open();
      d.prepare("INSERT OR REPLACE INTO yl_sites (id, name, start) VALUES ('pf', 'Pitchfork', 'https://pitchfork.com/')").run();
      const page = d.prepare("INSERT INTO yl_pages (url, site, year, title, kind, status) VALUES (?, 'pf', 2026, ?, 'albums', 'read')");
      const SK = require('./server/lib/songkey'), e = d.prepare('INSERT INTO yl_entries (url, n, pos, artist, title, kind, ak, k) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
      const add = (url, n, a, t) => e.run(url, n, n, a, t, 'albums', SK.artistKey(a), SK.songKey(a, t));
      for (const [i, url] of ['u1', 'u2', 'u3'].entries()) {
        page.run(url, 'List ' + i);
        add(url, 1, 'Menu 1', 'Main Menu'); add(url, 2, '$25', '$50'); add(url, 3, 'Everywhere Inc', 'Same Footer Text');
        add(url, 4, 'Band ' + i, 'Record ' + i);
        if (i < 2) add(url, 5, 'Wet Leg', 'Moisturizer');
      }
      console.log(JSON.stringify(Y.lists(2026).lists.map(l => l.picks.map(p => p.artist))));`], { env: { ...process.env, DATA_DIR: dir, YL: '0' }, encoding: 'utf8' });
    expect(JSON.parse(out.trim().split('\n').at(-1))).toEqual([['Band 0', 'Wet Leg'], ['Band 1', 'Wet Leg'], ['Band 2']]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a site behind a bot check is left alone, with a plain note', async () => {
  const r = await fetch(B + '/api/radio/year-lists/sites', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'add', url: globalThis.F + '/checked/best-of-2026', name: 'Checked' }) });
  expect((await r.json()).ok).toBe(true);
  await fetch(B + '/api/radio/year-lists/step', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  for (let i = 0; i < 4; i++) await fetch(B + '/api/radio/year-lists/step', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  const v = await (await fetch(B + '/api/radio/year-lists')).json();
  expect(v.sitesList.find(x => x.name === 'Test Weekly')).toMatchObject({ note: expect.stringContaining('browser check (Cloudflare) before showing the page: set up FlareSolverr') });
});

// Stacked entries (2026-12-09): Bandcamp Daily and NPR write a pick as a short block split by line breaks, the title in
// italics, with no dash; a page's links to itself aren't lists.
test('stacked picks (Bandcamp, NPR), and a page\'s links to itself', async () => {
  const out = execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', '-e', `
    const Y = require('./server/services/yearlists.js');
    const bc = '<h3>Boards of Canada<br><a href="x"><em>Inferno</em></a> </h3><h3>L&rsquo;Rain<br><a href="y"><em>fata morgana</em></a></h3><p>One line<br>and another, not a pick.</p>';
    const npr = '<p><strong>1.</strong><br><strong>Phoebe Bridgers</strong><br><em>Lost Weekend</em></p><p><strong>2.</strong><br><strong>Isaiah Rashad</strong><br><em>IT\\'S BEEN AWFUL</em></p><p><strong>3.</strong><br><strong>Mon Laferte</strong><br>&quot;No Le Regales Tu Corazón&quot;</p>';
    const idx = '<a href="/best-of-2026">Best of 2026</a><a href="/best-of-2026?all-nav">view all</a><a href="/best-of-2026/the-best-albums-of-2026">The Best Albums of 2026</a>';
    console.log(JSON.stringify({ bc: Y.fromLines(Y.stackedLines(bc)), npr: Y.fromLines(Y.stackedLines(npr)), idx: Y.listLinks(idx, 'https://daily.bandcamp.com/best-of-2026', 2026).lists }));`], { env: { ...process.env, DATA_DIR: tmpdir(), YL: '0', YL_BUILTIN: '0' }, encoding: 'utf8' });
  const r = JSON.parse(out.trim().split('\n').at(-1));
  expect(r.bc.map(e => [e.artist, e.title])).toEqual([['Boards of Canada', 'Inferno'], ['L’Rain', 'fata morgana']]);
  expect(r.npr.map(e => [e.pos, e.artist, e.title])).toEqual([[1, 'Phoebe Bridgers', 'Lost Weekend'], [2, 'Isaiah Rashad', "IT'S BEEN AWFUL"], [3, 'Mon Laferte', 'No Le Regales Tu Corazón']]);
  expect(r.idx).toEqual(['https://daily.bandcamp.com/best-of-2026/the-best-albums-of-2026']);
});

// FlareSolverr (user, 2026-12-09: "this is a personal app and i would go to those sites"): a page met with a bot check
// is read through a browser on the box; a paid gate (402) never is. Album of the Year's copies of publications' lists
// count as those publications', its summary stays the ranking.
test('a bot check read through FlareSolverr; a paid gate left alone', async () => {
  const out = execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', '-e', `
    const http = require('http');
    const site = http.createServer((q, r) => { r.writeHead(403, { 'Content-Type': 'text/html' }); r.end('<title>Just a moment...</title>'); });
    const asked = [];
    const fs = http.createServer((q, r) => { let b = ''; q.on('data', c => b += c); q.on('end', () => { const u = JSON.parse(b).url; asked.push(u);
      const paid = u.includes('/paid');
      r.writeHead(200, { 'Content-Type': 'application/json' }); r.end(JSON.stringify({ status: 'ok', solution: { url: u, status: paid ? 402 : 200,
        response: '<h1>Best Albums of 2026</h1><ol>' + ['A','B','C','D','E'].map((x, i) => '<li>' + (i + 1) + '. Band ' + x + ' – Record ' + x + '</li>').join('') + '</ol>' } })); }); });
    site.listen(0, '127.0.0.1', () => fs.listen(0, '127.0.0.1', async () => {
      const o = 'http://127.0.0.1:' + site.address().port;
      process.env.YL_TEST_ORIGIN = o; process.env.FLARESOLVERR_URL = 'http://127.0.0.1:' + fs.address().port + '/v1'; process.env.FLARESOLVERR_GAP = '0';
      const Y = require('./server/services/yearlists.js');
      const a = await Y.readList(o + '/best-of-2026');
      let paid; try { await Y.readList(o + '/paid/best-of-2026'); } catch (e) { paid = e.message; }
      console.log(JSON.stringify({ n: a.list.length, first: a.list[0], paid, asked: asked.length }));
      process.exit(0);
    }));`], { env: { ...process.env, DATA_DIR: tmpdir(), YL: '0', YL_BUILTIN: '0' }, encoding: 'utf8' });
  const r = JSON.parse(out.trim().split('\n').at(-1));
  expect(r).toMatchObject({ n: 5, first: { pos: 1, artist: 'Band A', title: 'Record A' }, asked: 2 });
  expect(r.paid).toContain('a paid or signed-in page, left alone');
});

// The Top Albums Mega List (2026-12-10): a Google Sheet with a tab per year, a column per publication
test("the Mega List: each publication's column a list, counted per publication", async () => {
  const out = execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', '-e', `
    const http = require('http'), fs = require('fs'), path = require('path');
    const csv25 = '"Total Points","","Rank","Album","Pitchfork","Exclaim","The Fourty-Five"\\n"100","","1","Getting Killed - Geese","1","2",""\\n"90","","2","Lux - Rosalía","2","1","3"\\n"80","","3","Choke Enough - Oklou","3","","1"\\n"70","","4","Never - Enough - Turnstile","4","3","2"';
    const csv24 = '"Total Points","","Rank","Album","Uncut"\\n"9","","1","Brat - Charli XCX","1"\\n"8","","2","Bright Future - Adrianne Lenker","2"\\n"7","","3","Tigers Blood - Waxahatchee","3"';
    const srv = http.createServer((q, r) => { r.writeHead(200);
      if (q.url.includes('htmlview')) return r.end('<script>var x=[{name: "2025", pageUrl: "a", gid: "0"},{name: "2024", pageUrl: "b", gid: "77"},{name: "Notes", gid: "5"}]</script>');
      r.end(q.url.includes('gid=77') ? csv24 : csv25); });
    srv.listen(0, '127.0.0.1', async () => {
      process.env.YL_MEGALIST_BASE = 'http://127.0.0.1:' + srv.address().port; process.env.YL_MEGALIST = 'SHEET';
      const Y = require('./server/services/yearlists.js'), d = Y.open();
      // Exclaim's own 2025 list was read from exclaim.ca already: the sheet's column for it is left out
      d.prepare("INSERT OR IGNORE INTO yl_sites (id, name, start) VALUES ('exclaim.ca', 'Exclaim!', '[]')").run();
      d.prepare("INSERT INTO yl_pages (url, site, year, title, kind, status) VALUES ('https://exclaim.ca/best-2025', 'exclaim.ca', 2025, 'Best albums of 2025', 'albums', 'read')").run();
      d.prepare("INSERT INTO yl_entries VALUES ('https://exclaim.ca/best-2025', 1, 1, 'Rosalía', 'Lux', NULL, 'albums', 'rosalia', ?)").run(require('./server/lib/songkey').songKey('Rosalía', 'Lux'));
      const note = (await Y.megaStep()).note;
      const v = await Y.view(2025), lux = v.consensus.find(g => g.title === 'Lux');
      console.log(JSON.stringify({ note, lux: lux && lux.on.map(o => o.siteName).sort(), turnstile: v.consensus.find(g => g.artist === 'Turnstile')?.title, again: (await Y.megaStep()).note }));
      process.exit(0);
    });`], { env: { ...process.env, DATA_DIR: mkdtempSync(join(tmpdir(), 'cadence-mega-')), YL: '0', YL_BUILTIN: '0', YL_YEAR: '2025' }, encoding: 'utf8' });
  const r = JSON.parse(out.trim().split('\n').at(-1));
  expect(r.note).toBe('Mega List: 2025: 2 publications; 2024: 1 publication');        // Exclaim kept from its own page; "Notes" isn't a year
  expect(r.lux).toEqual(['Exclaim!', 'Pitchfork', 'The Fourty-Five']);                 // counted per publication, not as one sheet
  expect(r.turnstile).toBe('Never - Enough');                                         // "Album - Artist": the artist after the last dash
  expect(r.again).toBe(r.note);                                                       // read again weekly, the same lists
});

// The all-time lists (2026-12-10): the Album List of Lists sheet by u/PMc1579
test('the all-time lists: read from the sheet, ordered by lists then rank, and on the album facts', async () => {
  const out = execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', '-e', `
    const http = require('http');
    const head = '"RS - Rank on Rolling Stone\\'s 500 Greatest Albums of All Time (2020)","NME- Rank on NME\\'s 500 (2013)","Dimery - Number on 1001 Albums (2016)","Moon - Number (2008)","Guardian - Number (2007)","On a Larkin List?","Larkin \\'94 - Number","Larkin \\'98 - Number","Larkin \\'00 - Number on Colin Larkin\\'s All Time Top 1000 Albums 2000 edition","Larkin \\'00 genres - Number","Album","Artist","Year","# of Lists",""';
    const rows = ['"225","458","931","969","825","","","","","","Yankee Hotel Foxtrot","Wilco","2002","5",""', '"","","","","","yes","Rock and Pop 178","330","644","","In My Tribe","10,000 Maniacs","1987","1",""',
      '"1","2","10","20","30","","","","","","Top Album","Somebody","1971","5",""', '"","","","1096","","","","","","","Our Time in Eden","10,000 Maniacs","1992","1",""'];
    for (let i = 0; i < 100; i++) rows.push('"","","' + (i + 1) + '","","","","","","","","Filler ' + i + '","Band ' + i + '","1980","1",""');
    const srv = http.createServer((q, r) => { r.writeHead(200); r.end([head, ...rows].join('\\n')); });
    srv.listen(0, '127.0.0.1', async () => {
      process.env.YL_MEGALIST_BASE = 'http://127.0.0.1:' + srv.address().port; process.env.YL_CANON = 'SHEET';
      const Y = require('./server/services/yearlists.js'), F = require('./server/services/facts.js');
      const note = (await Y.canonStep()).note, v = Y.canonView(), d80 = Y.canonView({ decade: 1980 });
      const tribe = v.rows.find(r => r.title === 'In My Tribe'), fx = F.album({ artist: 'Wilco', album: 'Yankee Hotel Foxtrot' });
      console.log(JSON.stringify({ note, first: v.rows.slice(0, 2).map(r => r.title), tribe: tribe.lists.map(l => [l.list, l.pos]), dimery: v.rows[0].lists.find(l => l.id === 'dimery').pos,
        d80: d80.rows.every(r => r.year >= 1980 && r.year < 1990), credit: v.credit, facts: fx.lists.filter(l => l.canon).map(l => l.pos), artist: (await F.artist({ artist: '10,000 Maniacs' })).lists.filter(l => l.canon).length }));
      process.exit(0);
    });`], { env: { ...process.env, DATA_DIR: mkdtempSync(join(tmpdir(), 'cadence-canon-')), YL: '0', YL_BUILTIN: '0' }, encoding: 'utf8' });
  const r = JSON.parse(out.trim().split('\n').at(-1));
  expect(r.note).toBe('All-time lists: 104 albums');
  expect(r.first).toEqual(['Top Album', 'Yankee Hotel Foxtrot']);                      // same count (5): the higher ranks first
  expect(r.tribe).toEqual([["Colin Larkin's Rock and Pop list (1994)", 178], ["Colin Larkin's All Time Top 1000 Albums (1998)", 330], ["Colin Larkin's All Time Top 1000 Albums (2000)", 644]]);
  expect(r.dimery).toBeNull();                                                         // the books number, they don't rank
  expect(r.d80).toBe(true);
  expect(r.credit).toContain('u/PMc1579');
  expect(r.facts).toEqual([225, 458, null, null, null]);                              // Rolling Stone, NME, then the three books
  expect(r.artist).toBe(4);                                                           // both 10,000 Maniacs albums: 3 + 1
});

// the gathering on the page (2026-12-10): the jobs that fill it, what each is doing, Run now
test('the page shows the jobs that gather the lists, with Run now', async ({ page }) => {
  await page.route('**/api/radar/jobs', r => r.fulfill({ json: [
    { name: 'year-lists', state: 'running', progress: { done: 3, total: 12, unit: 'lists', what: 'https://pitchfork.com/best-2026', at: Date.now() }, last: null, next: null },
    { name: 'yl-megalist', state: 'scheduled', last: { at: Date.now() - 2 * 3600e3, ok: true, note: 'Mega List: 2025: 34 publications' }, next: Date.now() + 5 * 86400e3 },
    { name: 'yl-canon', state: 'scheduled', last: null, next: Date.now() + 20 * 60e3 }, { name: 'charts', state: 'scheduled' }] }));
  let ran = null; await page.route('**/api/radar/jobs/yl-canon', r => { ran = r.request().postDataJSON(); r.fulfill({ json: { ok: true } }); });
  await page.goto(B + '/#view-yearlists');
  const box = page.locator('.yl-jobs'); await expect(box).toHaveAttribute('open', '');                 // open while one works
  await expect(box.locator('li')).toHaveCount(3);
  await expect(box.locator('li').nth(0)).toContainText('Working now: https://pitchfork.com/best-2026 · 3 of 12 lists');
  await expect(box.locator('li').nth(1)).toContainText('Last ran 2 h ago: Mega List: 2025: 34 publications · next in about 5 d');
  await expect(box.locator('li').nth(2)).toContainText('Not run yet · next in about 20 min');
  await expect(box.locator('[data-yl-run="year-lists"]')).toBeDisabled();
  await box.locator('[data-yl-run="yl-canon"]').click();
  await expect(page.getByText('Started. Progress shows here as it goes.')).toBeVisible(); expect(ran).toEqual({ action: 'run' });
});

// the number on its own line before each heading (2026-12-10, Stereogum's genre lists): the places come with the picks
test("a list whose places sit on their own line before each heading is read in its order", async () => {
  const out = execFileSync(process.execPath, ['-e', `const Y = require('./server/services/yearlists.js'), h = require('fs').readFileSync('tests/fixtures/stereogum-genre-list.html', 'utf8');
    console.log(JSON.stringify(Y.fromLines([...Y.numberedHeadings(h), ...Y.stackedLines(h)]).map(e => [e.pos, e.artist, e.title])));`], { env: { ...process.env, DATA_DIR: mkdtempSync(join(tmpdir(), 'cadence-sg-')), YL: '0' }, encoding: 'utf8' });
  const r = JSON.parse(out.trim().split('\n').at(-1));
  expect(r).toHaveLength(10);
  expect(r[0]).toEqual([10, 'Sisonke Xonti', 'uKholo']); expect(r[9]).toEqual([1, 'Jason Moran', 'Plays Duke Ellington']);
  expect(r[6]).toEqual([4, 'Cécile McLorin Salvant', 'With Every Breath I Take']);
});

test('a list you bring in: pasted or a saved page, credited to the publication and counted once', async ({ page }) => {
  // one pick per line
  let r = await api('/bring', { pub: 'Treble', title: 'Top 50 Albums of 2026', kind: 'albums', url: 'https://www.treblezine.com/best-albums-of-2026/', text: '1. Searows – Death in the Business of Whaling\n2. Wet Leg – Moisturizer\n3. Mk.gee – Two Star & the Dream Police' });
  expect(r).toMatchObject({ ok: true, picks: 3, how: 'pasted' });
  // the artist on one line, the record on the next
  r = await api('/bring', { pub: 'Gorilla vs. Bear', title: 'Albums of 2026', text: '1\nSearows\nDeath in the Business of Whaling\n2\nTomberlin\nProjected Self\n3\nLambchop\nPunching the Clown'.split('\n').filter(l => !/^\d$/.test(l)).join('\n') });
  expect(r).toMatchObject({ ok: true, picks: 3 });
  expect(await api('/bring', { pub: 'Nobody', text: 'just some words' })).toMatchObject({ error: expect.stringContaining('at least three picks') });
  expect(await api('/bring', { text: 'a – b\nc – d\ne – f' })).toMatchObject({ error: 'Which publication is it from?' });
  const v = await api('');
  const g = v.all.find(x => x.title === 'Death in the Business of Whaling');
  expect(g.on.map(o => o.siteName)).toEqual(expect.arrayContaining(['Treble', 'Gorilla vs. Bear']));
  expect(g.sites).toBe(3);
  // bringing the same list again replaces it, doesn't count it twice
  await api('/bring', { pub: 'Treble', title: 'Top 50 Albums of 2026', url: 'https://www.treblezine.com/best-albums-of-2026/', text: '1. Searows – Death in the Business of Whaling\n2. Wet Leg – Moisturizer\n3. Mk.gee – Two Star & the Dream Police' });
  expect((await api('')).all.find(x => x.title === 'Death in the Business of Whaling').sites).toBe(3);
  // the form
  await page.goto(B + '/#view-yearlists'); await expect(page.locator('#sync')).toBeVisible({ timeout: 10000 });
  await page.getByRole('tab', { name: 'Sites' }).click();
  await page.locator('.yl-bring summary').click();
  await page.getByLabel('Publication').fill('The Line of Best Fit');
  await page.getByLabel('The list', { exact: true }).fill('Searows – Death in the Business of Whaling\nWet Leg – Moisturizer\nTomberlin – Projected Self');
  await page.getByRole('button', { name: 'Add the list' }).click();
  await expect(page.locator('.yl-s li', { hasText: 'The Line of Best Fit' })).toContainText('1 list read');
});
