// Spotify's weekly charts (2026-12-09), read from kworb.net's public pages: rows as kworb prints them, saved once a week.
import { test, expect } from '@playwright/test';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const row = (pos, move, artist, title, wks, pk, streams) => `<tr><td class="np">${pos}</td> <td class="np">${move}</td> <td class="text mp"><div><a href="../artist/x.html">${artist}</a> - <a href="../track/y.html">${title}</a></div></td> <td>${wks}</td> <td>${pk}</td><td class="np mini text">(x9)</td> <td>${streams}</td> <td>+1</td> <td>9</td></tr>`;
const page = (date, rows) => `<span class="pagetitle">Spotify Weekly Chart - Canada - ${date} | <a href="ca_weekly_totals.html">Totals</a></span><table><thead><tr><th>Pos</th></tr></thead><tbody>${rows.join('')}</tbody></table>`;
const rows = [row(1, '+1', 'Mariah Carey', 'All I Want for Christmas Is You', 96, 1, '1,620,702'), row(2, 'NEW', 'Wham!', 'Last Christmas', 1, 2, '1,486,288'),
  row(3, '-2', 'Lady Gaga', 'Die With A Smile (w/ Bruno Mars)', 70, 1, '900,000'), ...Array.from({ length: 10 }, (_, i) => row(4 + i, '=', 'Band ' + i, 'Song &amp; ' + i, 3, 4, '1,000'))];
test('Spotify weekly: kworb rows read and saved once a week', async () => {
  const fake = createServer((q, r) => { r.writeHead(200, { 'Content-Type': 'text/html' }); r.end(page('2026/12/03', rows)); });
  await new Promise(r => fake.listen(0, '127.0.0.1', r));
  const dir = mkdtempSync(join(tmpdir(), 'cadence-spch-'));
  try {
    const run = () => new Promise((ok, no) => { let o = ''; const c = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', '-e', `
      const S = require('./server/services/spotify-charts.js'), C = require('./server/services/charts.js');
      (async () => { const a = await S.readWeek('sp_ca'), b = await S.readWeek('sp_ca');
        console.log(JSON.stringify({ a, b, w: C.week('sp_ca').list.slice(0, 3), via: C.week('sp_ca').via })); process.exit(0); })().catch(e => { console.error(e); process.exit(1); });`],
      { env: { ...process.env, DATA_DIR: dir, CHARTS: '0', SPOTIFY_CHARTS_BASE: `http://127.0.0.1:${fake.address().port}` } });
      c.stdout.on('data', d => o += d); c.stderr.on('data', d => o += d); c.on('exit', code => code ? no(new Error(o)) : ok(JSON.parse(o.trim().split('\n').at(-1)))); });
    const r = await run();
    expect(r.a).toEqual({ week: '2026-12-03', saved: 13 });
    expect(r.b).toEqual({ week: '2026-12-03', saved: 0 });   // the same week isn't saved twice
    expect(r.w).toEqual([
      { pos: 1, title: 'All I Want for Christmas Is You', artist: 'Mariah Carey', last: 2, peak: 1, weeks: 96 },
      { pos: 2, title: 'Last Christmas', artist: 'Wham!', last: null, peak: 2, weeks: 1 },
      { pos: 3, title: 'Die With A Smile (w/ Bruno Mars)', artist: 'Lady Gaga', last: 1, peak: 1, weeks: 70 }]);
    expect(r.via.name).toBe('kworb.net');
  } finally { fake.close(); rmSync(dir, { recursive: true, force: true }); }
});
