// NACC (2026-12-09): college and community radio's weekly chart, the free top 30, read from naccchart.com.
import { test, expect } from '@playwright/test';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const tr = (tw, lw, a, r, l) => `<tr class="row-x"> <td class="column-1">${tw}</td> <td class="column-2">${lw}</td> <td class="column-3">${a}</td> <td class="column-4">${r}</td> <td class="column-5">${l}</td> </tr>`;
const rows = [tr(1, 1, 'DIIV', 'ZIRP!', 'Fantasy/Concord'), tr(2, 2, 'TWISTED TEENS ', 'The Holy Cross Tigers', 'Sub Pop'), tr(3, 4, 'AVALANCHES, THE', 'No Bad Memories', 'Modular'),
  tr(4, 65, 'GRAND THEFT AUTO VI: THE ALBUM (DELUXE EDITION)', 'VARIOUS ARTISTS', 'Atlantic'), tr(5, '', 'NEW BAND', 'First Record', 'Self-Released'),
  ...Array.from({ length: 6 }, (_, i) => tr(6 + i, 9, 'BAND ' + i, 'Record ' + i, 'Label'))];
const html = `<div>WEEK ENDING DECEMBER 08</div><table class="tablepress"><thead><tr><th>TW</th></tr></thead><tbody class="row-hover">${rows.join('')}</tbody></table><p>Complete new charts are available to paid subscribers.</p>`;
test('NACC: the free top 30, names turned round, a compilation read right, each week once', async () => {
  const fake = createServer((q, r) => { r.writeHead(200, { 'Content-Type': 'text/html' }); r.end(html); });
  await new Promise(r => fake.listen(0, '127.0.0.1', r));
  const dir = mkdtempSync(join(tmpdir(), 'cadence-nacc-'));
  try {
    const r = await new Promise((ok, no) => { let o = ''; const c = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', '-e', `
      const N = require('./server/services/nacc-chart.js'), C = require('./server/services/charts.js');
      (async () => { const a = await N.step(), b = await N.step();
        console.log(JSON.stringify({ a, b, w: C.week('nacc').list.slice(0, 5), jan: N.weekOf('WEEK ENDING DECEMBER 29', new Date('2027-01-03T12:00:00Z')) })); process.exit(0); })().catch(e => { console.error(e); process.exit(1); });`],
      { env: { ...process.env, DATA_DIR: dir, CHARTS: '0', NACC_URL: `http://127.0.0.1:${fake.address().port}/charts/` } });
      c.stdout.on('data', d => o += d); c.stderr.on('data', d => o += d); c.on('exit', code => code ? no(new Error(o)) : ok(JSON.parse(o.trim().split('\n').at(-1)))); });
    const y = new Date().getUTCFullYear();
    expect(r.a.note).toBe(`NACC: week ending ${y}-12-08, 11 albums`);
    expect(r.b.note).toContain('already saved');
    expect(r.jan).toBe('2026-12-29');   // a January page still showing December is last year's
    expect(r.w.map(x => [x.pos, x.artist, x.title, x.last])).toEqual([[1, 'DIIV', 'ZIRP!', 1], [2, 'TWISTED TEENS', 'The Holy Cross Tigers', 2],
      [3, 'THE AVALANCHES', 'No Bad Memories', 4], [4, 'Various Artists', 'GRAND THEFT AUTO VI: THE ALBUM (DELUXE EDITION)', 65], [5, 'NEW BAND', 'First Record', null]]);
  } finally { fake.close(); rmSync(dir, { recursive: true, force: true }); }
});
