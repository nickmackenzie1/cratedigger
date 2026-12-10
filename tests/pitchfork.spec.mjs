// Pitchfork reviews (2026-11-30) from two fake datasets: the CSV first, then the JSONL filling in links and newer
// reviews; looked up by artist and album (case, accents and "(Deluxe…)" don't matter); shown credited on artist pages.
import { test, expect } from '@playwright/test';
import { createServer } from 'node:http';
import { createServer as netServer } from 'node:net';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const freePort = () => new Promise(r => { const s = netServer().listen(0, () => { const p = s.address().port; s.close(() => r(p)); }); });
let fake, B, server, dir;
const CSV = 'artist,album,year_released,rating,small_text,review,reviewer,genre,label,release_date\n' +
  'Wet Leg,Wet Leg,2022,7.5,"Cheeky, deadpan indie rock.","First paragraph of the review.\n\nSecond paragraph, with ""quotes"".",Jane Critic,Rock,Domino,2022-04-08\n' +
  'Alvvays,Blue Rev,2022,9.0,A summary.,The Blue Rev review.,Sam Writer,Pop/R&B,Polyvinyl,2022-10-07\n';
const JSONL = [{ title: 'Wet Leg: Wet Leg', url: 'https://pitchfork.com/reviews/albums/wet-leg-wet-leg/', score: 7.5, author: 'Jane Critic' },
  { title: 'Geese: Projector', url: 'https://pitchfork.com/reviews/albums/geese-projector/', score: 6.8, author: ['Max Reviewer'], date: '2021-11-01', description: 'A newer one.', review: 'Projector text.' }].map(o => JSON.stringify(o)).join('\n');
test.beforeAll(async () => {
  fake = createServer((req, res) => { if (req.url === '/reviews.csv') { res.writeHead(200); return res.end(CSV); } if (req.url === '/data.jsonl') { res.writeHead(200); return res.end(JSONL); } res.writeHead(404); res.end(); });
  await new Promise(r => fake.listen(0, '127.0.0.1', r)); const F = `http://127.0.0.1:${fake.address().port}`;
  dir = mkdtempSync(join(tmpdir(), 'cadence-pf-')); const PORT = await freePort(); B = `http://localhost:${PORT}`;
  server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server.js'], { env: { ...process.env, PORT: String(PORT), DATA_DIR: dir, PITCHFORK_CSV: F + '/reviews.csv', PITCHFORK_JSONL: F + '/data.jsonl', PITCHFORK: '0', KEXP_LOG: '0', RADIO_HISTORY: '0', STATIONS: '0' }, stdio: 'ignore' });
  for (let i = 0; i < 150; i++) { try { if ((await fetch(B + '/api/health')).ok) break; } catch {} await new Promise(r => setTimeout(r, 100)); }
});
test.afterAll(() => { server && server.kill(); fake && fake.close(); rmSync(dir, { recursive: true, force: true }); });
const J = async (q, body) => (await fetch(B + '/api/radar/pitchfork' + q, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {})).json();

test('both datasets in, one review per record, looked up loosely', async () => {
  expect((await J('/import', {})).note).toBe('Pitchfork: 2 reviews from the first dataset');
  expect((await J('/import', {})).note).toBe('Pitchfork: 2 from the second (links and newer reviews)');
  expect(await J('')).toMatchObject({ reviews: 3, linked: 2 });
  const wl = await J('?artist=wet%20leg&album=Wet%20Leg%20(Deluxe%20Edition)');
  expect(wl[0]).toMatchObject({ score: 7.5, reviewer: 'Jane Critic', date: '2022-04-08', url: 'https://pitchfork.com/reviews/albums/wet-leg-wet-leg/', linked: true, blurb: 'Cheeky, deadpan indie rock.' });
  expect(wl[0].review).toBe('First paragraph of the review.\n\nSecond paragraph, with "quotes".');
  const bl = await J('?artist=Alvvays&album=Blue%20Rev');
  expect(bl[0]).toMatchObject({ linked: false, url: 'https://pitchfork.com/search/?query=Alvvays%20Blue%20Rev' });
  expect((await J('?artist=Geese'))[0]).toMatchObject({ album: 'Projector', reviewer: 'Max Reviewer', score: 6.8 });
  const sc = await J('/scores', { items: [{ artist: 'Wet Leg', title: 'Wet Leg' }, { artist: 'Nobody', title: 'Nothing' }] });
  expect(sc).toEqual({ 'wet leg|wet leg': expect.objectContaining({ score: 7.5 }) });
});

test('on an artist page: score, credit and link, and the review opens in full', async ({ page }) => {
  const errs = []; page.on('pageerror', e => errs.push(String(e)));
  await page.goto(B + '/'); await expect(page.locator('#sync')).toBeVisible({ timeout: 10000 });
  await page.evaluate(() => { window.CadenceArtist.open('Wet Leg'); });
  await page.locator('.ap-tabs [data-aptab="charts"]').click();   // its tab (2026-12-10)
  const pf = page.locator('.pf'); await expect(pf).toContainText('Pitchfork reviews', { timeout: 15000 });
  await expect(pf.locator('.pf-s')).toHaveText('7.5');
  await expect(pf).toContainText('Review by Jane Critic for Pitchfork, Apr 8, 2022');
  await expect(pf.getByRole('link', { name: 'Read it on pitchfork.com' })).toHaveAttribute('href', 'https://pitchfork.com/reviews/albums/wet-leg-wet-leg/');
  await pf.getByRole('button', { name: 'Read the review here' }).click();
  await expect(pf.locator('.pf-text p')).toHaveCount(2);
  expect(errs).toEqual([]);
});
