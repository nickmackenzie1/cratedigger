// Artist page: click an artist anywhere → one page with MusicBrainz details (fake), every source mention, charts,
// community picks and KEXP plays + DJs. Radar data is the simulator's; KEXP plays are filled in before the server starts.
import { test, expect } from '@playwright/test';
import { createServer } from 'node:net';
import http from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const freePort = () => new Promise(r => { const s = createServer().listen(0, () => { const p = s.address().port; s.close(() => r(p)); }); });

const PORT = await freePort(), MB = await freePort(), B = `http://localhost:${PORT}`;
let server, mb, dir;

test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'cadence-artist-'));
  const env = { ...process.env, RADAR_DATA: join(dir, 'radar'), RADAR_DB: join(dir, 'cadence.db'), DATA_DIR: dir, ANTHROPIC_API_KEY: '', LASTFM_API_KEY: '' };
  const sim = spawnSync(process.execPath, ['server/services/radar/test/simulate.mjs'], { env, encoding: 'utf8' });
  if (sim.status !== 0) throw new Error('simulate failed: ' + sim.stderr);
  const fill = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', '-e', `
    const K = require('./server/services/kexp-log.js'); const d = K.open(), now = Date.now();
    const ins = d.prepare('INSERT INTO kexp_plays VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
    d.prepare('INSERT INTO kexp_shows VALUES (?,?,?,?,?,?,?)').run(5, 'The Morning Show', 'Eclectic', 'John Richards', 0, null, null);
    for (let i = 0; i < 4; i++) ins.run(...K.row({ id: i + 1, play_type: 'trackplay', airdate: new Date(now - i * 864e5).toISOString(), artist: 'Glass Lantern', song: i ? 'Night Swim' : 'Orbit', album: 'Night Swim', show: 5 }));
  `], { env: { ...env, KEXP_LOG: '0' }, encoding: 'utf8' });
  if (fill.status !== 0) throw new Error('fill failed: ' + fill.stderr);
  mb = http.createServer((req, res) => {
    const j = o => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (req.url.startsWith('/ws/2/artist/?')) return j({ artists: decodeURIComponent(req.url).includes('Glass Lantern') ? [{ id: 'mb-gl', name: 'Glass Lantern', score: 100 }] : [] });
    if (req.url.startsWith('/ws/2/artist/mb-gl')) return j({ id: 'mb-gl', name: 'Glass Lantern', type: 'Group', area: { name: 'Canada' }, 'begin-area': { name: 'Toronto' }, 'life-span': { begin: '2019-04' },
      tags: [{ name: 'shoegaze', count: 3 }, { name: 'dream pop', count: 1 }, { name: '2008 universal fire victim', count: 1 }],
      relations: [{ type: 'bandcamp', url: { resource: 'https://glasslantern.bandcamp.com/' } }, { type: 'official homepage', url: { resource: 'http://glasslantern.example' } }],
      'release-groups': [{ id: 'rg1', title: 'Night Swim', 'first-release-date': '2025-09-01', 'primary-type': 'Album', 'secondary-types': [] },
        { id: 'rg2', title: 'Live at the Horseshoe', 'first-release-date': '2024-01-01', 'primary-type': 'Album', 'secondary-types': ['Live'] }] });
    // a fake TheAudioDB (found by MusicBrainz ID): logo, photo, banner, biography, and a formed year that disagrees
    if (req.url.startsWith('/adb/123/artist-mb.php?i=mb-gl')) return j({ artists: [{ idArtist: '901', strArtist: 'Glass Lantern', strMusicBrainzID: 'mb-gl', intFormedYear: '2018', strCountry: 'Toronto, Canada',
      strGenre: 'Shoegaze', strStyle: 'Rock/Pop', strMood: 'Dreamy', strLabel: 'Arts & Crafts', intMembers: '4', strFacebook: 'www.facebook.com/glasslantern',
      strBiographyEN: 'Glass Lantern are a four-piece from Toronto.\n\nThey met at a laundromat and started playing loud, slow songs together in a garage behind a bakery. ' + 'Their first record came out on a small label. '.repeat(30),
      strArtistLogo: 'https://r2.theaudiodb.com/images/media/artist/logo/gl.png', strArtistThumb: 'https://r2.theaudiodb.com/images/media/artist/thumb/gl.jpg', strArtistBanner: 'https://r2.theaudiodb.com/images/media/artist/banner/gl.jpg' }] });
    // a fake Deezer artist search, for the suggestions on Music → Artists
    if (req.url.startsWith('/search/artist')) return j({ data: decodeURIComponent(req.url).toLowerCase().includes('glass') ? [
      { id: 1, name: 'Glass Animals', picture_medium: 'https://e-cdns-images.dzcdn.net/ga.jpg', nb_fan: 2100000, nb_album: 9, link: 'https://www.deezer.com/artist/1' },
      { id: 2, name: 'Glass Lantern', nb_fan: 900, nb_album: 2 }] : [] });
    if (req.url.startsWith('/adb/')) return j({ artists: null });
    // setlist.fm, the Live Music Archive, CritiqueBrainz and MusicBrainz's album list (2026-12-05)
    const sl = (artist, city, region, date, songs) => ({ eventDate: date, artist: { name: artist }, venue: { name: city === 'Kingston' ? 'The Mansion' : 'Lee\'s Palace', city: { name: city, stateCode: region, country: { code: 'CA' } } }, sets: { set: [{ song: Array.from({ length: songs }, (_, i) => ({ name: 'S' + i })) }] }, url: 'https://www.setlist.fm/x' });
    if (req.url.startsWith('/sl/artist/mb-gl/setlists')) return req.headers['x-api-key'] === 'slkey' ? j({ total: 42, setlist: [sl('Glass Lantern', 'Toronto', 'ON', '01-11-2026', 12), sl('Glass Lantern', 'Montreal', 'QC', '20-10-2026', 0)] }) : (res.writeHead(403), res.end());
    if (req.url.startsWith('/sl/search/setlists?artistMbid=mb-gl')) return j({ total: 9, setlist: [sl('Glass Lantern', 'Toronto', 'ON', '01-11-2026', 12)] });
    if (req.url.startsWith('/sl/search/setlists?cityName=Kingston')) return j({ total: 2, setlist: [sl('Glass Lantern', 'Kingston', 'ON', '15-11-2026', 10), sl('Other Band', 'Kingston', 'NY', '14-11-2026', 8)] });
    if (req.url.startsWith('/advancedsearch.php')) return j({ response: decodeURIComponent(req.url).includes('Glass Lantern') ? { numFound: 1, docs: [{ identifier: 'gl2025-05-01', title: 'Glass Lantern Live at the Horseshoe', date: '2025-05-01T00:00:00Z', venue: 'Horseshoe Tavern', coverage: 'Toronto, ON', downloads: 40 }] } : { numFound: 0, docs: [] } });
    if (req.url.startsWith('/ws/2/release-group?artist=mb-gl')) return j({ 'release-groups': [{ id: 'rg1', title: 'Night Swim', 'first-release-date': '2025-09-01', 'primary-type': 'Album' }] });
    if (req.url.startsWith('/cb/review/?entity_id=rg1')) return j({ reviews: [{ id: 'rv1', text: 'Loud, slow and lovely.', rating: 4, created: 'Tue, 02 Dec 2025 10:00:00 GMT', user: { display_name: 'ears' }, license: { full_name: 'Creative Commons Attribution-ShareAlike 3.0', info_url: 'https://creativecommons.org/licenses/by-sa/3.0/' } }] });
    if (req.url.startsWith('/cb/review/')) return j({ reviews: [] });
    res.writeHead(404); res.end();
  }).listen(MB);
  server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server.js'], { env: { ...env, PORT: String(PORT), TLS_DIR: join(dir, 'x'),
    DEEZER_API: `http://localhost:${MB}`, SETLISTFM_API: `http://localhost:${MB}/sl`, SETLISTFM_API_KEY: 'slkey', ARCHIVE_API: `http://localhost:${MB}`, CRITIQUEBRAINZ_API: `http://localhost:${MB}/cb`, SONG_INFO: '0', RADAR_MB: '1', RADAR_MB_API: `http://localhost:${MB}`, AUDIODB: '1', AUDIODB_API: `http://localhost:${MB}/adb`, AUDIODB_GAP: '20', RADAR_CAA_API: `http://localhost:${MB}`, RADAR_MB_GAP: '20', KEXP_LOG: '1', KEXP_QUIET_MS: '1', KEXP_API: 'http://127.0.0.1:9', KEXP_LOG_DELAY: '99999999', RADIO_WARM: '0' }, stdio: 'ignore' });
  for (let i = 0; i < 150; i++) { try { if ((await fetch(B + '/api/health')).ok) return; } catch {} await new Promise(r => setTimeout(r, 100)); }
});
test.afterAll(() => { server && server.kill(); mb && mb.close(); rmSync(dir, { recursive: true, force: true }); });

test('artist page: from a Radar pick to everything about them', async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem('cadence.reviewNudge', (d => { d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); })(new Date())); });
  await page.goto(B + '/');
  await page.evaluate(() => { location.hash = 'view-radar'; });
  await page.locator('.mr-sec[data-sec=all]').click();   // every Radar section at once
  await expect(page.locator('.mr-tiles')).toBeVisible({ timeout: 10000 });
  await page.locator('.mr-pick [data-artist="Glass Lantern"]').first().click();
  await expect(page).toHaveURL(/#view-artist$/);
  await expect(page.locator('.ap-head h2')).toHaveText('Glass Lantern');
  // MusicBrainz fills in a few seconds later (looked up in the background)
  await expect(page.locator('.ap-facts')).toContainText('Toronto', { timeout: 15000 });
  await expect(page.locator('.ap-facts')).toContainText('since 2019');
  await expect(page.locator('.ap-links a.btn', { hasText: 'Buy on Bandcamp' })).toHaveAttribute('href', 'https://glasslantern.bandcamp.com/');   // Bandcamp: the button, not a second link (2026-12-10)
  await expect(page.locator('.ap-lk a', { hasText: 'Website' })).toHaveAttribute('href', 'https://glasslantern.example');
  await expect(page.locator('.ap-tags')).toContainText('shoegaze'); await expect(page.locator('.ap-tags')).not.toContainText('victim');   // not a style of music
  // sounds like: artists mentioned together with them, each a way to wander on
  await expect(page.locator('.ap-sim li', { hasText: 'Porch Static' })).toContainText(/mentioned together \d+ time/);
  // where they're showing up: sources and community picks
  await page.locator('.ap-tabs [data-aptab="writing"]').click();   // its tab (2026-12-10)
  await expect(page.locator('section', { hasText: 'Where they\'re showing up' }).locator('.ap-list li').first()).toBeVisible();
  await page.locator('.ap-tabs [data-aptab="releases"]').click();   // its tab (2026-12-10)
  await expect(page.locator('.cf-it')).toHaveCount(1);                      // the live album is left out (Cover Flow, 2026-11-18)
  await expect(page.locator('.cf-cap')).toContainText('Night Swim');
  // KEXP: plays, songs, who plays them, and the way into KEXP history
  await page.locator('.ap-tabs [data-aptab="radio"]').click();   // its tab (2026-12-10)
  const kx = page.locator('section', { hasText: 'On KEXP' });
  await expect(kx).toContainText('4 plays');
  await expect(kx).toContainText('John Richards');
  await kx.locator('[data-ap="kexp"]').click();
  await expect(page).toHaveURL(/#view-kexp-history$/);
  await expect(page.locator('.kx-head h3')).toHaveText('Glass Lantern');
  // and back to the artist page from KEXP history
  await page.locator('.kx-full').click();
  await expect(page.locator('.ap-head h2')).toHaveText('Glass Lantern');
});

test('artist pages are kept: instant from the NAS copy and this browser, updated in the background', async ({ page }) => {
  const api = n => fetch(B + '/api/radar/artist?name=' + encodeURIComponent(n)).then(r => r.json());
  const first = await api('Glass Lantern');
  expect(first.name).toBe('Glass Lantern');
  const again = await api('Glass Lantern');
  expect(again.cachedAt).toBeGreaterThan(0);                                   // answered from the kept page
  // ?fresh=1 rebuilds now: a new KEXP play appears
  const before = (await api('Glass Lantern')).kexp.plays;
  const add = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', '-e', `
    const K = require('./server/services/kexp-log.js'); const d = K.open();
    d.prepare('INSERT INTO kexp_plays VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(...K.row({ id: 999, play_type: 'trackplay', airdate: new Date().toISOString(), artist: 'Glass Lantern', song: 'Orbit', album: 'Night Swim', show: 5 }));
  `], { env: { ...process.env, DATA_DIR: dir, KEXP_LOG: '0' }, encoding: 'utf8' });
  expect(add.status, add.stderr).toBe(0);
  await expect.poll(async () => (await fetch(B + '/api/radar/artist?fresh=1&name=Glass%20Lantern').then(r => r.json())).kexp.plays).toBe(before + 1);

  // the browser keeps it too: reopen with the NAS slow to answer, and the page is there straight away
  await page.goto(B + '/');
  await page.evaluate(() => window.CadenceArtist.open('Glass Lantern'));
  await expect(page.locator('.ap-head h2')).toHaveText('Glass Lantern');
  await page.locator('.ap-tabs [data-aptab="radio"]').click();   // its tab (2026-12-10)
  await expect(page.locator('section', { hasText: 'On KEXP' })).toContainText(`${before + 1} plays`);
  await expect.poll(() => page.evaluate(() => new Promise(ok => { const r = indexedDB.open('cadence-artists', 1); r.onsuccess = () => { const q = r.result.transaction('p').objectStore('p').count(); q.onsuccess = () => ok(q.result); }; r.onerror = () => ok(0); }))).toBeGreaterThan(0);
  await page.route(/api\/radar\/artist/, async r => { await new Promise(f => setTimeout(f, 4000)); r.continue().catch(() => {}); });
  await page.reload();
  await page.evaluate(() => window.CadenceArtist.open('Glass Lantern'));
  await page.locator('.ap-tabs [data-aptab="radio"]').click();   // its tab (2026-12-10)
  await expect(page.locator('section', { hasText: 'On KEXP' })).toContainText(`${before + 1} plays`, { timeout: 2000 });
});

test('TheAudioDB adds the logo, photo, banner and biography, and is compared with MusicBrainz', async ({ page }) => {
  await page.route(/\/api\/(logo|favicon)\?/, r => r.fulfill({ status: 200, contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') }));
  // both lookups run in the background; ask for a fresh build until TheAudioDB's part is in
  await expect.poll(async () => !!(await fetch(B + '/api/radar/artist?fresh=1&name=Glass%20Lantern').then(r => r.json())).adb, { timeout: 20000 }).toBe(true);
  await page.goto(B + '/');
  await page.evaluate(() => window.CadenceArtist.open('Glass Lantern'));
  // no wide photo: their portrait makes the header (2026-12-10), so no banner strip or small photo tile
  await expect(page.locator('.ap-logo')).toHaveCount(0); await expect(page.locator('.ap-banner')).toHaveCount(0);
  await expect(page.locator('.ap-tphoto')).toHaveAttribute('src', /thumb%2Fgl\.jpg/);   // the band photo, not a cover
  await expect(page.locator('.ap-about')).toContainText('four-piece from Toronto');
  await expect(page.locator('.ap-about details summary')).toHaveText('Read the rest');
  await expect(page.locator('.ap-facts')).toContainText('4 members');
  await expect(page.locator('.ap-facts')).toContainText('Arts & Crafts');
  await expect(page.locator('.ap-lk a', { hasText: 'Facebook' })).toHaveAttribute('href', 'https://www.facebook.com/glasslantern');
  const cmp = page.locator('.ap-cmp');
  await expect(cmp.locator('tr', { hasText: 'Formed' })).toHaveClass(/diff/);          // 2019 vs 2018
  await expect(cmp.locator('tr', { hasText: 'From' })).not.toHaveClass(/diff/);        // Toronto vs Toronto, Canada
  await expect(cmp.locator('tr', { hasText: 'Label' })).toContainText('not listed');
  await expect(cmp).toBeVisible(); await page.waitForTimeout(500);
  await page.screenshot({ path: 'test-results/artist-adb.png', fullPage: true });
});

test('while an artist page is on its way, a calm placeholder holds its shape', async ({ page }) => {
  await page.goto(B + '/');
  await page.evaluate(() => indexedDB.deleteDatabase('cadence-artists'));
  await page.route(/api\/radar\/artist\?/, async r => { await new Promise(f => setTimeout(f, 1500)); r.continue().catch(() => {}); });
  await page.reload();
  await page.evaluate(() => window.CadenceArtist.open('Someone Slow To Load'));
  await expect(page.locator('.ap[aria-busy=true] .ap-img.sk')).toBeVisible();
  await expect(page.locator('.ap .ap-head h2')).toHaveText('Someone Slow To Load');
  await expect(page.locator('.ap[aria-busy=true]')).toHaveCount(0, { timeout: 8000 });   // then the real page
});

test('an artist nobody knows still gets a calm page', async ({ page }) => {
  await page.goto(B + '/');
  await page.evaluate(() => window.CadenceArtist.open('Nobody Here Yet'));
  await expect(page.locator('.ap-head h2')).toHaveText('Nobody Here Yet');
  await expect(page.locator('#view')).toContainText('No blog, chart or community has mentioned them yet.');
  await expect(page.locator('#view')).toContainText('KEXP hasn\'t played them');
});

test('CRATE DIGGER opens on Today; the sidebar lists the music pages in five rooms; Artists remembers who you looked up', async ({ page }) => {
  await page.goto(B + '/');
  await expect(page.locator('#view h1')).toHaveText('Today');   // the front door (2026-12-10)
  await expect(page.locator('#side-head .brand')).toContainText('Stereo');
  await expect(page.locator('#side-head .space-sw')).toHaveCount(0);                    // no Work / Life here
  // five rooms (2026-12-10): Listen, Discover, Lists and charts, Your music, and Behind the scenes folded away
  await expect(page.locator('#side-main .sect')).toHaveText(['Listen', 'Discover', 'Lists and charts', 'Your music', 'Behind the scenes']);
  const nav = i => page.locator('#side-main nav').nth(i).locator('a');
  await expect(nav(0)).toHaveText(['Today', 'Crate mode', 'Radio', 'Friday mix', 'Podcasts']);
  await expect(nav(1)).toHaveText(['Music Radar', 'Artists', 'KEXP history', 'Time machine', 'Station histories', 'Writers', 'Said the Gramophone', 'Shows', 'The long way round']);
  await expect(nav(2)).toHaveText(['Charts', 'Year-end lists', 'Trends', 'KEXP through the years']);
  await expect(nav(3)).toHaveText(['Want to hear', 'Downloads', 'Beets', 'Your records', 'Your year']);
  await expect(page.locator('#side-main nav').nth(4)).toBeHidden();                     // Behind the scenes starts folded
  await page.locator('#side-main .sect', { hasText: 'Behind the scenes' }).click();
  await expect(nav(4).first()).toBeVisible();
  await expect(page.locator('#side-main nav a .ic svg')).toHaveCount(await page.locator('#side-main nav a').count());   // every entry has an icon
  const side = page.locator('#side-main nav a');
  await expect(page.locator('.mus-tabs')).toHaveCount(0);                                // the sidebar is the menu, no second row of tabs
  await side.filter({ hasText: 'Radio' }).first().click();
  await expect(page).toHaveURL(/#view-radio$/);
  await expect(page.locator('#side-main a.on')).toHaveText('Radio');
  await side.filter({ hasText: 'Artists' }).first().click();
  await page.fill('#ar-q', 'Glass Lantern'); await page.click('#ar-find button');
  await expect(page).toHaveURL(/#view-artist$/);
  await page.evaluate(() => { location.hash = 'view-artists'; });
  await expect(page.locator('.ar-chip', { hasText: 'Glass Lantern' })).toHaveCount(1);
});

test('Artists search suggests as you type: Radar and KEXP history alongside Deezer, keys and clicks open the page', async ({ page }) => {
  await page.goto(B + '/#view-artists');
  await page.fill('#ar-q', 'glass');
  const sug = page.locator('.ar-sug .ar-sg');
  await expect(sug.filter({ hasText: 'Glass Animals' })).toContainText('2.1M fans on Deezer');
  await expect(sug.filter({ hasText: 'Glass Lantern' })).toContainText(/KEXP played them \d+ times · on Radar/);   // from KEXP history and Radar, merged with Deezer's entry
  await expect(sug.filter({ hasText: 'Glass Lantern' })).toHaveCount(1);
  // the keyboard: down to the first suggestion, Enter opens it
  const first = (await sug.first().locator('b').textContent()).trim();
  await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#view-artist$/);
  expect(await page.evaluate(() => sessionStorage.getItem('cadence.artist'))).toBe(first);
  // a click works too, and Escape closes the list
  await page.evaluate(() => { location.hash = 'view-artists'; });
  await page.fill('#ar-q', 'glass a');
  await expect(sug.filter({ hasText: 'Glass Animals' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.ar-sug')).toBeHidden();
  await page.fill('#ar-q', 'glass an');
  await sug.filter({ hasText: 'Glass Animals' }).click();
  await expect(page).toHaveURL(/#view-artist$/);
  expect(await page.evaluate(() => sessionStorage.getItem('cadence.artist'))).toBe('Glass Animals');
});

test('⌘K and just typing: artists come up as you type, first, and stay put while the next answers load', async ({ page }) => {
  await page.goto(B + '/#view-radar'); await expect(page.locator('#sync')).toBeVisible({ timeout: 10000 });
  await page.locator('body').click({ position: { x: 5, y: 5 } }).catch(() => {});
  await page.keyboard.press('g');                                                   // just start typing on a page
  await expect(page.locator('#pal-in')).toHaveValue('g');
  await page.keyboard.type('lass', { delay: 40 });
  const items = page.locator('.pal-item');
  await expect(items.filter({ hasText: 'Glass Lantern' })).toContainText(/KEXP \d+ plays/);
  await expect(items.first()).toContainText('Glass');                               // artists before "Theme: Liquid Glass"
  await page.keyboard.type(' l', { delay: 40 });
  await expect(items.filter({ hasText: 'Glass Lantern' })).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#view-artist$/);
  // opened with nothing typed: the artists you looked at lately come first
  await page.keyboard.press('Control+k'); await expect(page.locator('#pal-in')).toHaveValue('');
  await expect(items.first()).toContainText('Glass Lantern'); await expect(items.first()).toContainText('looked at lately');
  await page.keyboard.press('Escape');
  // a page whose name starts with what you typed stays first
  await page.keyboard.press('Control+k'); await page.locator('#pal-in').fill('radio');
  await expect(items.first()).toContainText('Radio');
});

test('a misspelled artist asks "Did you mean…" instead of opening a page for the typo', async ({ page }) => {
  await page.goto(B + '/#view-artists');
  await page.fill('#ar-q', 'Glas Lanturn'); await page.keyboard.press('Enter');
  const box = page.locator('.ar-sug');
  await expect(box).toContainText('No artist by exactly that name. Did you mean…');
  await expect(box.locator('.ar-sg', { hasText: 'Glass Lantern' })).toContainText('close spelling');
  await expect(box.locator('.ar-sg-any')).toHaveText('Look up “Glas Lanturn” anyway');
  await expect(page).toHaveURL(/#view-artists$/);                                   // still here
  await box.locator('.ar-sg', { hasText: 'Glass Lantern' }).click();
  await expect(page).toHaveURL(/#view-artist$/);
  expect(await page.evaluate(() => sessionStorage.getItem('cadence.artist'))).toBe('Glass Lantern');
  // the exact name still goes straight there, whatever the case; and "anyway" opens what was typed
  await page.evaluate(() => { location.hash = 'view-artists'; });
  await page.fill('#ar-q', 'glass lantern'); await page.click('#ar-find button');
  await expect(page).toHaveURL(/#view-artist$/);
  expect(await page.evaluate(() => sessionStorage.getItem('cadence.artist'))).toBe('Glass Lantern');
  await page.evaluate(() => { location.hash = 'view-artists'; });
  // landing on an artist nobody knows (an old link): the close spellings at the top of the page
  await page.evaluate(() => { window.CadenceArtist.open('Glass Lanturn'); });
  await expect(page.locator('.ap-meant')).toContainText("Stereo doesn't know anyone called “Glass Lanturn”. Did you mean");
  await page.locator('.ap-meant a', { hasText: 'Glass Lantern' }).click();
  await expect(page.locator('.ap-head h2')).toHaveText('Glass Lantern');
  await page.evaluate(() => { location.hash = 'view-artists'; });
  await page.fill('#ar-q', 'Zzqx Nobody'); await page.keyboard.press('Enter');
  await expect(box).toContainText('Nothing by that name in Stereo or on MusicBrainz.');
  await box.locator('.ar-sg-any').click();
  expect(await page.evaluate(() => sessionStorage.getItem('cadence.artist'))).toBe('Zzqx Nobody');
});

test('artist pages: shows from setlist.fm, live recordings, reviews; Shows lists the latest in Kingston', async ({ page }) => {
  const errs = []; page.on('pageerror', e => errs.push(String(e)));
  const live = await (await fetch(B + '/api/radio/artist-extra/live?mbid=mb-gl')).json();
  expect(live).toMatchObject({ total: 42, region: 'ON', near: { total: 9 } });
  expect(live.latest[0]).toMatchObject({ date: '2026-11-01', venue: "Lee's Palace", city: 'Toronto', songs: 12 });
  await page.goto(B + '/#view-radar'); await expect(page.locator('#sync')).toBeVisible({ timeout: 10000 });
  await page.evaluate(() => window.CadenceArtist.open('Glass Lantern'));
  await page.locator('.ap-tabs [data-aptab="live"]').click();   // its tab (2026-12-10)
  const lv = page.locator('.ap section', { hasText: '42 shows on setlist.fm' });
  await expect(lv).toContainText('9 in ON, last Nov 1, 2026 at Lee\'s Palace, Toronto, ON', { timeout: 15000 });
  await expect(lv).toContainText('no setlist yet');
  await expect(page.locator('.ap section', { hasText: 'Live recordings' })).toContainText('Horseshoe Tavern');
  const rv = page.locator('.ap section', { hasText: 'Reviews from CritiqueBrainz' });
  await expect(rv).toContainText('Loud, slow and lovely.'); await expect(rv).toContainText('Night Swim (2025) · 4 out of 5');
  await expect(rv.getByRole('link', { name: 'Creative Commons Attribution-ShareAlike 3.0' })).toBeVisible();
  const loc = await (await fetch(B + '/api/radio/artist-extra/local')).json();
  expect(loc.shows.map(x => x.artist)).toEqual(['Glass Lantern']);      // Kingston, NY left out
  expect(errs).toEqual([]);
});

// the hero (2026-12-10: "the top part could be cooler using the images in a creative way"): fanart across the top, the
// band's logo over it (the name kept for screen readers), the cut-out on the right, the page tinted from the photo
test('with fanart: the hero, with the logo over the photo, the cut-out, and a tint; links one of each', async ({ page }) => {
  // a 2×2 reddish PNG for every picture, so the tint has a colour to find
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP4z8DwHxkzMDAwMAAAMf4E/K7KyzIAAAAASUVORK5CYII=', 'base64');
  const clear = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');   // see-through
  let cutClear = true, logoSolid = false, noFanart = false;
  await page.route(/\/api\/(logo|favicon)\?/, r => { const u = decodeURIComponent(r.request().url());
    r.fulfill({ status: 200, contentType: 'image/png', body: /cutout/.test(u) ? (cutClear ? clear : png) : /\/logo\//.test(u) && !logoSolid ? clear : png }); });
  await page.route(/\/api\/radar\/artist\?/, async r => {
    const res = await r.fetch(), j = await res.json();
    if (j && j.adb && noFanart) { j.adb.fanart = ''; j.adb.cutout = ''; j.adb.photo = 'https://r2.theaudiodb.com/images/media/artist/thumb/gl.jpg'; }
    else if (j && j.adb) { j.adb.fanart = 'https://r2.theaudiodb.com/images/media/artist/fanart/gl.jpg'; j.adb.cutout = 'https://r2.theaudiodb.com/images/media/artist/cutout/gl.png'; }
    if (j && j.listen) j.listen.push({ kind: 'website', url: 'https://label.example/glass-lantern' }, { kind: 'website', url: 'https://label.example/glass-lantern/' });
    r.fulfill({ response: res, json: j });
  });
  await expect.poll(async () => !!(await fetch(B + '/api/radar/artist?fresh=1&name=Glass%20Lantern').then(r => r.json())).adb, { timeout: 20000 }).toBe(true);
  await page.goto(B + '/');
  await page.evaluate(() => window.CadenceArtist.open('Glass Lantern'));
  const hero = page.locator('.ap-hero');
  await expect(hero).toHaveAttribute('style', /fanart%2Fgl\.jpg/);
  await expect(hero.locator('.ap-hlogo')).toHaveAttribute('src', /logo%2Fgl\.png/);
  await expect(page.locator('.ap-head h2')).toHaveText('Glass Lantern');            // still there, for screen readers
  await expect(page.locator('.ap-head h2')).toHaveClass(/ap-vh/);
  await expect(hero.locator('.ap-cut.ok')).toHaveAttribute('src', /^data:image\/png/);   // cleaned of its faint haze   // a real cut-out (see-through edges) shows
  await expect(hero).toHaveClass(/has-cut/);                                         // and the photo behind turns to a soft backdrop
  await expect(hero.locator('.ap-facts')).toContainText('4 members');
  await expect(page.locator('.ap-banner')).toHaveCount(0); await expect(page.locator('.ap-img')).toHaveCount(0);
  await expect.poll(() => page.locator('.ap').evaluate(e => e.style.getPropertyValue('--ap-tint'))).toMatch(/^rgb\(/);
  // a "cut-out" that is a whole photo (2026-12-10, Big Thief's) is left out
  cutClear = false; await page.evaluate(() => { window.CadenceArtist.open('Someone Else'); });
  await page.evaluate(() => window.CadenceArtist.open('Glass Lantern')); await page.reload(); await page.evaluate(() => window.CadenceArtist.open('Glass Lantern'));
  await expect(page.locator('.ap-hero')).toBeVisible(); await expect(page.locator('.ap-cut')).toHaveCount(0);
  await expect(page.locator('.ap-hero')).toHaveClass(/no-cut/); await expect(page.locator('.ap-hlogo')).toHaveCSS('position', 'absolute');   // the logo goes up to the corner
  // links: Bandcamp has its button, and each kind shows once (a second website by its own address)
  await expect(page.locator('.ap-lk a', { hasText: 'Bandcamp' })).toHaveCount(0);
  const names = await page.locator('.ap-lk a span').allTextContents();
  expect(new Set(names).size).toBe(names.length);
  // no wide photo, only a portrait, and a logo on a solid block (2026-12-10, Cameron Winter): the portrait makes the
  // header, and the name shows in place of the logo
  noFanart = true; logoSolid = true; await page.reload(); await page.evaluate(() => window.CadenceArtist.open('Glass Lantern'));
  await expect(page.locator('.ap-hero.ap-thumbhero')).toHaveAttribute('style', /thumb%2Fgl\.jpg/);
  await expect(page.locator('.ap-tphoto')).toBeVisible();
  await expect(page.locator('.ap-hlogo')).toHaveCount(0); await expect(page.locator('.ap-head h2')).not.toHaveClass(/ap-vh/);
});
