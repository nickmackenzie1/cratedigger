// Charts (2026-12-01): the Billboard Hot 100 and 200 files read a piece at a time, a summary per song and album built on
// its own thread (peak, the week it peaked, weeks on), the shared song matcher, artist pages, and any week's chart.
import { test, expect } from '@playwright/test';
import { createServer } from 'node:http';
import { createServer as netServer } from 'node:net';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const freePort = () => new Promise(r => { const s = netServer().listen(0, () => { const p = s.address().port; s.close(() => r(p)); }); });
let fake, B, server, dir, gets = 0;
const HOT = 'chart_week,current_week,title,performer,last_week,peak_pos,wks_on_chart\n' +
  '1983-06-04,9,Total Eclipse Of The Heart,Bonnie Tyler,,9,1\n' +
  '1983-06-11,4,"Total Eclipse Of The Heart",Bonnie Tyler,9,4,2\n' +
  '1983-06-18,1,Every Breath You Take,The Police,2,1,3\n' +
  '1983-06-18,2,Total Eclipse Of The Heart,Bonnie Tyler,4,2,3\n' +
  '1983-06-25,2,Total Eclipse Of The Heart,Bonnie Tyler,2,2,4\n';
const BB = 'chart_week,current_week,title,performer,last_week,peak_pos,wks_on_chart\n1983-06-18,1,Synchronicity,The Police,,1,1\n1983-06-25,1,Synchronicity,Police,1,1,2\n';
test.beforeAll(async () => {
  fake = createServer((req, res) => { if (req.method === 'HEAD') { res.writeHead(200, { ETag: '"v1"' }); return res.end(); }
    if (req.url === '/hot-100-current.csv') { gets++; res.writeHead(200); return res.end(HOT); } if (req.url === '/billboard-200-current.csv') { gets++; res.writeHead(200); return res.end(BB); } res.writeHead(404); res.end(); });
  await new Promise(r => fake.listen(0, '127.0.0.1', r));
  dir = mkdtempSync(join(tmpdir(), 'cadence-ch-')); const PORT = await freePort(); B = `http://localhost:${PORT}`;
  server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server.js'], { env: { ...process.env, PORT: String(PORT), DATA_DIR: dir, CHARTS_BASE: `http://127.0.0.1:${fake.address().port}`, CHARTS: '0', KEXP_LOG: '0', RADIO_HISTORY: '0', STATIONS: '0', PITCHFORK: '0' }, stdio: 'ignore' });
  for (let i = 0; i < 150; i++) { try { if ((await fetch(B + '/api/health')).ok) break; } catch {} await new Promise(r => setTimeout(r, 100)); }
});
test.afterAll(() => { server && server.kill(); fake && fake.close(); rmSync(dir, { recursive: true, force: true }); });
const J = async (q, post) => (await fetch(B + '/api/radio/charts' + q, post ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(post) } : {})).json();

test('import, summary, matching, artist, week, peaks; unchanged files skipped', async () => {
  expect((await J('/import', {})).note).toBe('Billboard Hot 100: 5 chart entries; Billboard 200: 2 chart entries');
  expect((await J('/import', {})).note).toBe('Billboard Hot 100 unchanged; Billboard 200 unchanged'); expect(gets).toBe(2);
  const s = await J('/song?artist=Bonnie%20Tyler&title=Total%20Eclipse%20of%20the%20Heart%20(Remastered%202015)');
  expect(s.song).toMatchObject({ peak: 2, peakWeek: '1983-06-18', first: '1983-06-04', last: '1983-06-25', weeks: 4 });
  const a = await J('/artist?name=Police');                                   // "The Police" and "Police" are one artist
  expect(a.songs.map(x => x.title)).toEqual(['Every Breath You Take']); expect(a.albums[0]).toMatchObject({ title: 'Synchronicity', peak: 1, weeks: 2 });
  const w = await J('/week?chart=hot100&date=1983-06-20');                    // the chart dated on or just before that day
  expect(w.week).toBe('1983-06-18'); expect(w.list.map(x => x.pos)).toEqual([1, 2]);
  expect(await J('/peaks', { items: [{ artist: 'The Police', title: 'Every Breath You Take' }, { artist: 'Nobody', title: 'Nothing' }] })).toEqual({ 'the police|every breath you take': { peak: 1, peakWeek: '1983-06-18', weeks: 1 } });
});

test('the Charts page and an artist page', async ({ page }) => {
  const errs = []; page.on('pageerror', e => errs.push(String(e)));
  await page.goto(B + '/#view-charts'); await expect(page.locator('#sync')).toBeVisible({ timeout: 10000 });
  await page.getByLabel('Week of').fill('1983-06-12');
  await expect(page.locator('.chx-p h3')).toHaveText('Billboard Hot 100, week of Jun 11, 1983');
  await expect(page.locator('.chx-week li')).toContainText(['Total Eclipse Of The Heart']);
  await page.evaluate(() => window.CadenceArtist.open('Bonnie Tyler'));
  await expect(page.locator('.chx')).toContainText('peaked at #2 in 1983 · 4 weeks', { timeout: 10000 });
  expect(errs).toEqual([]);
});
