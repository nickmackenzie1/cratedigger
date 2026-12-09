// The UK Official Singles and Albums Charts (2026-12-09), read from officialcharts.com's weekly pages: number 1 (its
// block has another class first), names with tags (FAR EAST MOVEMENT/<wbr>BIEBER), the week from the page's title;
// newest week first, then back a week at a time to the start; shown on the Charts page.
import { test, expect } from '@playwright/test';
import { createServer } from 'node:http';
import { createServer as netServer } from 'node:net';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const freePort = () => new Promise(r => { const s = netServer().listen(0, () => { const p = s.address().port; s.close(() => r(p)); }); });
const item = (n, cls, title, artist, lw) => `<div class="${cls} chart-item relative text-right" data-item="item-9-${n}" data-info="info-9-${n}"><div class="position"><span class="digits1 chart-key font-bold"><span class="sr-only">Number </span><strong>${n}</strong></span></div>
  <div class="description block"><p><a href="/songs/x/" class="chart-name font-bold inline-block"><span class="movement-icon movement-up"></span><!----><span>${title}</span></a><br><a href="/artist/1/x/" class="chart-artist text-lg inline-block"><span>${artist}</span></a></p>
  <div class="stats"><ol><li><span title="Last week">LW: <span class="text-brand-pink font-bold">${lw}</span></span></li><li>Peak: <span class="font-bold">${n}</span></li><li>Weeks: <span class="font-bold">3</span></li></ol></div></div></div>`;
// the chart week holding a date: Sundays from 2026-11-15 to 2026-11-29 (the fake history starts 2026-11-15)
const weekOf = ymd => { const t = Date.parse(`${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6)}T12:00:00Z`); const sun = new Date(t - new Date(t).getUTCDay() * 864e5); return sun.toISOString().slice(0, 10); };
let fake, B, server, dir, asked = [];
test.beforeAll(async () => {
  fake = createServer((req, res) => {
    const m = req.url.match(/^\/charts\/(singles|albums)-chart\/(\d{8})\/(\d+)\/$/); asked.push(req.url);
    if (!m) { res.writeHead(404); return res.end(); }
    let w = weekOf(m[2]); if (w > '2026-11-29') w = '2026-11-29';
    const [y, mo, d] = w.split('-');
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(`<html><head><title>Official ${m[1] === 'singles' ? 'Singles' : 'Albums'} Chart on ${+d}&#x2F;${+mo}&#x2F;${y} | Official Charts</title></head><body>` +
      (w < '2026-11-15' ? '' : m[1] === 'singles' ? item(1, 'primis', 'R.I.P.', 'RITA ORA FT TINIE TEMPAH', 'New') + item(2, '', 'LIVE MY LIFE', 'FAR EAST MOVEMENT/<wbr>BIEBER', '4')
        : item(1, 'primis', 'STRANGELAND', 'KEANE', 'New')) + '</body></html>');
  });
  await new Promise(r => fake.listen(0, '127.0.0.1', r));
  dir = mkdtempSync(join(tmpdir(), 'cadence-uk-')); const PORT = await freePort(); B = `http://localhost:${PORT}`;
  server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server.js'], { env: { ...process.env, DATA_DIR: dir, PORT: String(PORT), UK_CHARTS_BASE: `http://127.0.0.1:${fake.address().port}`, UK_CHARTS_FROM: '2026-11-15', UK_CHARTS: '0', CHARTS: '0', KEXP_LOG: '0', STATIONS: '0', RADIO_HISTORY: '0' }, stdio: 'ignore' });
  for (let i = 0; i < 150; i++) { try { if ((await fetch(B + '/api/health')).ok) break; } catch {} await new Promise(r => setTimeout(r, 100)); }
});
test.afterAll(() => { server && server.kill(); fake && fake.close(); rmSync(dir, { recursive: true, force: true }); });

test('the UK charts are read week by week and shown', async ({ page }) => {
  // run the job in its own process against the same folder until it's done
  const out = await new Promise((ok, no) => { const c = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', '-e', `
    const U = require('./server/services/uk-charts.js');
    (async () => { const notes = []; for (let i = 0; i < 12; i++) { const r = await U.step(); notes.push(r.note); if (r.done) break; }
      const d = require('./server/services/charts.js').open();
      console.log(JSON.stringify({ notes, weeks: d.prepare("SELECT chart, COUNT(DISTINCT week) AS w, COUNT(*) AS n FROM ch_entries GROUP BY chart ORDER BY chart").all(),
        one: d.prepare("SELECT * FROM ch_songs WHERE chart = 'uk_singles' ORDER BY peak, title").all() })); process.exit(0); })().catch(e => { console.error(e); process.exit(1); });`],
    { env: { ...process.env, DATA_DIR: dir, UK_CHARTS_BASE: `http://127.0.0.1:${fake.address().port}`, UK_CHARTS_FROM: '2026-11-15', UK_CHARTS: '0', CHARTS: '0' } });
    let o = '', e = ''; c.stdout.on('data', x => o += x); c.stderr.on('data', x => e += x); c.on('exit', code => code ? no(new Error(e)) : ok(o)); });
  const r = JSON.parse(out.trim().split('\n').pop());
  expect(r.weeks).toEqual([{ chart: 'uk_albums', w: 3, n: 3 }, { chart: 'uk_singles', w: 3, n: 6 }]);   // 2026-11-15, -22, -29
  expect(r.one.map(x => [x.title, x.artist, x.peak, x.first_week, x.last_week, x.weeks])).toEqual([
    ['R.I.P.', 'RITA ORA FT TINIE TEMPAH', 1, '2026-11-15', '2026-11-29', 3], ['LIVE MY LIFE', 'FAR EAST MOVEMENT/BIEBER', 2, '2026-11-15', '2026-11-29', 3]]);
  await page.goto(B + '/#view-charts'); await expect(page.locator('#sync')).toBeVisible({ timeout: 10000 });
  await page.getByRole('tab', { name: 'UK singles' }).click();
  await expect(page.getByText('R.I.P.')).toBeVisible();
  await expect(page.getByText('FAR EAST MOVEMENT/BIEBER')).toBeVisible();
});
