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
// the Year-End source (lower-cased names, punctuation dropped in spotify.csv, its index restarting every year)
const YE = 'index,artist_all,artist_base,rank,song,year,artist_featured\n0,bonnie tyler,bonnie tyler,1,total eclipse of the heart,1983,\n1,the police,the police,2,every breath you take,1983,\n0,prince,prince,1,when doves cry,1984,\n';
const SP = 'acousticness,billboard_artist,billboard_df_index,billboard_name,danceability,duration_ms,energy,explicit,id,instrumentalness,key,liveness,loudness,mode,popularity,release_date,speechiness,spotify_album,spotify_artist,spotify_song,tempo,time_signature,type,uri,valence\n' +
  '0.1,bonnie tyler,0.0,total eclipse of the heart,0.4,269000.0,0.6,0.0,abc,0,8.0,0.1,-7,0.0,70,1983,0.03,Faster Than the Speed of Night,Bonnie Tyler,Total Eclipse of the Heart - Single Version,129.6,4,audio_features,x,0.3\n' +
  '0.2,prince,2.0,when doves cry,0.73,353000.0,0.99,0.0,def,0,9.0,0.1,-5,0.0,70,1984,0.03,Purple Rain,Prince,When Doves Cry,126.4,4,audio_features,x,0.84\n';
test.beforeAll(async () => {
  fake = createServer((req, res) => { if (req.method === 'HEAD') { res.writeHead(200, { ETag: '"v1"' }); return res.end(); }
    if (req.url === '/ye/billboard.csv') { res.writeHead(200); return res.end(YE); } if (req.url === '/ye/spotify.csv') { res.writeHead(200); return res.end(SP); }
    if (req.url === '/hot-100-current.csv') { gets++; res.writeHead(200); return res.end(HOT); } if (req.url === '/billboard-200-current.csv') { gets++; res.writeHead(200); return res.end(BB); } res.writeHead(404); res.end(); });
  await new Promise(r => fake.listen(0, '127.0.0.1', r));
  dir = mkdtempSync(join(tmpdir(), 'cadence-ch-')); const PORT = await freePort(); B = `http://localhost:${PORT}`;
  server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server.js'], { env: { ...process.env, PORT: String(PORT), DATA_DIR: dir, CHARTS_BASE: `http://127.0.0.1:${fake.address().port}`, YEAREND_BASE: `http://127.0.0.1:${fake.address().port}/ye`, CHARTS: '0', KEXP_LOG: '0', RADIO_HISTORY: '0', STATIONS: '0', PITCHFORK: '0' }, stdio: 'ignore' });
  for (let i = 0; i < 150; i++) { try { if ((await fetch(B + '/api/health')).ok) break; } catch {} await new Promise(r => setTimeout(r, 100)); }
});
test.afterAll(() => { server && server.kill(); fake && fake.close(); rmSync(dir, { recursive: true, force: true }); });
const J = async (q, post) => (await fetch(B + '/api/radio/charts' + q, post ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(post) } : {})).json();

test('import, summary, matching, artist, week, peaks; unchanged files skipped', async () => {
  expect((await J('/import', {})).note).toBe("Billboard Hot 100: 5 chart entries; Billboard 200: 2 chart entries; Year-End Hot 100: 3 songs, 2 with Spotify's audio features");
  expect((await J('/import', {})).note).toBe('Billboard Hot 100 unchanged; Billboard 200 unchanged'); expect(gets).toBe(2);
  const s = await J('/song?artist=Bonnie%20Tyler&title=Total%20Eclipse%20of%20the%20Heart%20(Remastered%202015)');
  expect(s.song).toMatchObject({ peak: 2, peakWeek: '1983-06-18', first: '1983-06-04', last: '1983-06-25', weeks: 4 });
  const a = await J('/artist?name=Police');                                   // "The Police" and "Police" are one artist
  expect(a.songs.map(x => x.title)).toEqual(['Every Breath You Take']); expect(a.albums[0]).toMatchObject({ title: 'Synchronicity', peak: 1, weeks: 2 });
  const w = await J('/week?chart=hot100&date=1983-06-20');                    // the chart dated on or just before that day
  expect(w.week).toBe('1983-06-18'); expect(w.list.map(x => x.pos)).toEqual([1, 2]);
  // Year-End: names as Billboard printed them where the weekly chart matches, else Spotify's tidied; Spotify's measures
  const ye = await J('/year-end?year=1983');
  expect(ye.list.map(r => [r.rank, r.title, r.artist])).toEqual([[1, 'Total Eclipse Of The Heart', 'Bonnie Tyler'], [2, 'Every Breath You Take', 'The Police']]);
  expect(ye.list[0].features).toMatchObject({ tempo: 130, key: 'A♭ minor', length: 269, energy: 60 }); expect(ye.list[1].features).toBeUndefined();
  expect((await J('/year-end?year=1984')).list[0]).toMatchObject({ title: 'When Doves Cry', artist: 'Prince', features: { key: 'A minor', tempo: 126 } });
  expect(ye.decades.map(d => [d.decade, d.songs, d.measured])).toEqual([[1980, 3, 2]]);
  expect((await J('/song?artist=Bonnie%20Tyler&title=Total%20Eclipse%20of%20the%20Heart')).yearEnd).toMatchObject({ years: [{ year: 1983, rank: 1 }], features: { tempo: 130 } });
  expect((await J('/artist?name=Prince')).yearEnd).toEqual([{ year: 1984, rank: 1, title: 'When Doves Cry' }]);
  expect(await J('/peaks', { items: [{ artist: 'The Police', title: 'Every Breath You Take' }, { artist: 'Nobody', title: 'Nothing' }] })).toEqual({ 'the police|every breath you take': { peak: 1, peakWeek: '1983-06-18', weeks: 1 } });
});

test('the Charts page and an artist page', async ({ page }) => {
  const errs = []; page.on('pageerror', e => errs.push(String(e)));
  await page.goto(B + '/#view-charts'); await expect(page.locator('#sync')).toBeVisible({ timeout: 10000 });
  await page.getByLabel('Week of').fill('1983-06-12');
  await expect(page.locator('.chx-p h3')).toHaveText('Billboard Hot 100, week of Jun 11, 1983');
  await expect(page.locator('.chx-week li')).toContainText(['Total Eclipse Of The Heart']);
  await page.locator('.kx-chip[data-v=yearend]').click();
  await page.getByLabel('Year').selectOption('1983');
  await expect(page.locator('.chx-p h3').first()).toHaveText('Billboard Year-End Hot 100, 1983');
  await expect(page.locator('.chx-week li').first()).toContainText('130 BPM · A♭ minor · 4:29');
  await expect(page.locator('.chx-t')).toContainText('1980s');
  await page.evaluate(() => window.CadenceArtist.open('Bonnie Tyler'));
  await page.locator('.ap-tabs [data-aptab="charts"]').click();   // its tab (2026-12-10)
  await expect(page.locator('.chx')).toContainText('peaked at #2 in 1983 · 4 weeks', { timeout: 10000 });
  expect(errs).toEqual([]);
});
