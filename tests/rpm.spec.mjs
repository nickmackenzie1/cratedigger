// RPM Canada from the scans (2026-12-05): the zip's index read from its end, one page fetched by byte range and
// unzipped, its text read (pdftotext here; tesseract for scans), the rows put in order by the AI and kept only where
// the words are on the page, gaps marked to check, and the chart on the Charts page with a link to the scan.
import { test, expect } from '@playwright/test';
import { createServer } from 'node:http';
import { createServer as netServer } from 'node:net';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import zlib from 'node:zlib';
const freePort = () => new Promise(r => { const s = netServer().listen(0, () => { const p = s.address().port; s.close(() => r(p)); }); });

// a one-page PDF with these lines of text (enough for pdftotext)
function pdf(lines) {
  const content = 'BT /F1 11 Tf 40 760 Td 14 TL ' + lines.map(l => `(${l.replace(/[()\\]/g, '\\$&')}) '`).join(' ') + ' ET';
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  let out = '%PDF-1.4\n'; const offs = [];
  objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const x = out.length; out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}
// a zip of these files, deflated
function zip(files) {
  const locals = [], cds = []; let off = 0;
  for (const [name, data] of files) {
    const n = Buffer.from(name), c = zlib.deflateRawSync(data), crc = zlib.crc32(data);
    const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(8, 8); h.writeUInt32LE(crc, 14); h.writeUInt32LE(c.length, 18); h.writeUInt32LE(data.length, 22); h.writeUInt16LE(n.length, 26);
    locals.push(h, n, c);
    const cd = Buffer.alloc(46); cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(20, 4); cd.writeUInt16LE(20, 6); cd.writeUInt16LE(8, 10); cd.writeUInt32LE(crc, 16); cd.writeUInt32LE(c.length, 20); cd.writeUInt32LE(data.length, 24); cd.writeUInt16LE(n.length, 28); cd.writeUInt32LE(off, 42);
    cds.push(cd, n); off += 30 + n.length + c.length;
  }
  const cdb = Buffer.concat(cds), e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(files.length, 8); e.writeUInt16LE(files.length, 10); e.writeUInt32LE(cdb.length, 12); e.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, cdb, e]);
}
const PAGE1 = ['RPM 100 SINGLES', 'TW LW WO', '1 2 6 SUGAR SUGAR Archies Calendar 1008', '2 1 9 HONKY TONK WOMEN Rolling Stones London 910', '3 4 5 IN THE YEAR 2525 Zager & Evans RCA 0174'];
const PAGE2 = ['RPM 100 SINGLES', '1 3 2 AMERICAN WOMAN Guess Who Nimbus 9 74-0325'];
const Z = zip([['1969/1969-09-27 - v12no5 - Top Singles - id4801.pdf', pdf(PAGE1)], ['1969/1969-09-27 - v12no5 - Top Albums - id4802.pdf', pdf(['ALBUMS'])], ['1970/1970-05-02 - v13no11 - Top Singles - id4900.pdf', pdf(PAGE2)]]);
let fake, B, server, dir, ranges = 0;
test.beforeAll(async () => {
  fake = createServer(async (req, res) => {
    if (req.url.startsWith('/rpm.zip')) {
      const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || ''); if (!m) { res.writeHead(200); return res.end(Z); }
      ranges++;
      const [a, b] = m[1] === '' ? [Z.length - +m[2], Z.length - 1] : [+m[1], m[2] === '' ? Z.length - 1 : +m[2]];
      res.writeHead(206, { 'Content-Range': `bytes ${Math.max(0, a)}-${b}/${Z.length}` }); return res.end(Z.subarray(Math.max(0, a), b + 1));
    }
    if (req.url === '/api/tags') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ models: [{ name: 'qwen3:8b' }] })); }
    if (req.url === '/api/chat') {
      let body = ''; for await (const c of req) body += c; const p = JSON.parse(body).messages.at(-1).content;
      // the AI's reading: right for the rows on the page, plus one it made up
      const rows = p.includes('SUGAR SUGAR') ? [{ pos: 1, title: 'SUGAR SUGAR', artist: 'Archies' }, { pos: 2, title: 'HONKY TONK WOMEN', artist: 'Rolling Stones' }, { pos: 3, title: 'IN THE YEAR 2525', artist: 'Zager & Evans' }, { pos: 4, title: 'Hey Jude', artist: 'The Beatles' }]
        : [{ pos: 1, title: 'AMERICAN WOMAN', artist: 'Guess Who' }];
      res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ message: { content: JSON.stringify(rows) }, prompt_eval_count: 100, eval_count: 40 }));
    }
    res.writeHead(404); res.end();
  });
  await new Promise(r => fake.listen(0, '127.0.0.1', r)); const F = `http://127.0.0.1:${fake.address().port}`;
  dir = mkdtempSync(join(tmpdir(), 'cadence-rpm-')); const PORT = await freePort(); B = `http://localhost:${PORT}`;
  server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server.js'], { env: { ...process.env, PORT: String(PORT), DATA_DIR: dir, RPM_ZIP: F + '/rpm.zip', OLLAMA_URL: F, ANTHROPIC_API_KEY: '', CHARTS: '0', KEXP_LOG: '0', RADIO_HISTORY: '0', STATIONS: '0' }, stdio: 'ignore' });
  for (let i = 0; i < 150; i++) { try { if ((await fetch(B + '/api/health')).ok) break; } catch {} await new Promise(r => setTimeout(r, 100)); }
});
test.afterAll(() => { server && server.kill(); fake && fake.close(); rmSync(dir, { recursive: true, force: true }); });
const J = async (p, post) => (await fetch(B + '/api/radio/charts' + p, post ? { method: 'POST' } : {})).json();

test('the pages read from the zip by range, rows kept only from the page, gaps to check, peaks', async () => {
  expect((await J('/rpm/step', true)).note).toBe('RPM: 3 pages in the archive, 2 of them top singles');
  const r = await J('/rpm/step', true);
  expect(r.note).toBe('RPM: 1969-09-27: 3 rows; 1970-05-02: 1 rows');
  expect(ranges).toBeGreaterThan(3);                      // never the whole file
  const st = await J('/rpm');
  // too little text for a real page, so it was read as a scan (tesseract)
  expect(st).toMatchObject({ total: 2, read: 0, check: 2, todo: 0 });         // under ten rows: both to check
  expect(st.toCheck[0]).toMatchObject({ week: '1969-09-27', how: 'ocr', entries: 3, scan: expect.stringContaining('/rpm.zip/1969/1969-09-27%20-%20v12no5%20-%20Top%20Singles%20-%20id4801.pdf') });
  const w = await J('/week?chart=rpm&date=1969-10-01');
  expect(w.list.map(x => [x.pos, x.title, x.artist])).toEqual([[1, 'Sugar Sugar', 'Archies'], [2, 'Honky Tonk Women', 'Rolling Stones'], [3, 'In The Year 2525', 'Zager & Evans']]);   // Hey Jude isn't on the page
  expect((await J('/rpm/step', true)).note).toBe('RPM: all 2 pages read');      // the summary at the end
  const s = await J('/song?artist=The%20Guess%20Who&title=American%20Woman');
  expect(s.canada).toMatchObject({ peak: 1, first: '1970-05-02', name: 'RPM Top Singles (Canada)' });
  expect((await J('/rpm/again?name=' + encodeURIComponent('1970/1970-05-02 - v13no11 - Top Singles - id4900.pdf'), true)).ok).toBe(true);
  expect((await J('/rpm')).todo).toBe(1);
});

test('Canada on Charts, Trends and the song page', async ({ page }) => {
  const errs = []; page.on('pageerror', e => errs.push(String(e)));
  const c = await (await fetch(B + '/api/radio/trends/canada')).json();
  expect(c).toMatchObject({ weeks: 2, ones: 2, both: 0 });
  expect(c.here.map(r => [r.title, r.us_peak])).toContainEqual(['American Woman', null]);
  await page.goto(B + '/#view-charts'); await expect(page.locator('#sync')).toBeVisible({ timeout: 10000 });
  await page.locator('.kx-chip[data-v=rpm]').click();
  await page.getByLabel('Week of').fill('1969-09-30');
  await expect(page.locator('.chx-week li').first()).toContainText('Sugar Sugar');
  await expect(page.getByRole('link', { name: 'The scan' })).toHaveAttribute('href', /id4801\.pdf$/);
  await expect(page.locator('details', { hasText: 'to check' })).toBeVisible();
  await page.evaluate(() => window.CadenceSong.open('Archies', 'Sugar Sugar'));
  await expect(page.locator('.so-facts').first()).toContainText('Canada (RPM): peaked at #1 in 1969');
  expect(errs).toEqual([]);
});
