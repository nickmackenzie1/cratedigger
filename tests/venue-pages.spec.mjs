// Shows from venue pages (user, 2026-12-05): a venue's own events page, read by the AI (a fake Ollama here) only when it
// changes; acts not on the page and dates not written there are dropped; shown in Shows as the venue's listing.
import { test, expect } from '@playwright/test';
import { createServer } from 'node:net';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const freePort = () => new Promise(r => { const s = createServer().listen(0, () => { const p = s.address().port; s.close(() => r(p)); }); });
const iso = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const written = n => { const [y, m, d] = iso(n).split('-'); return `${MON[+m - 1]} ${+d}, ${y}`; };

test('checkEvents keeps only what the page says', async () => {
  const { checkEvents, pageText } = await import('../server/services/radar/lib/shows.mjs');
  const text = pageText(`<html><script>var x = "Fake Act";</script><div><h2>${written(9)}</h2><p>Glass Lantern with Mira Vale</p><p>Doors 8pm</p></div><div><h2>${written(-5)}</h2><p>Old Band</p></div></html>`);
  expect(text).not.toContain('Fake Act');
  expect(checkEvents([
    { date: iso(9), time: '20:00', acts: ['Glass Lantern', 'Mira Vale', 'Made Up Band'], title: 'Winter Night' },   // made-up act and title dropped
    { date: iso(10), acts: ['Glass Lantern'] },    // a date that isn't on the page
    { date: iso(-5), acts: ['Old Band'] },          // in the past
    { date: iso(9), acts: ['Nobody Here'] },        // no real act left
  ], text)).toEqual([{ date: iso(9), time: '20:00', acts: ['Glass Lantern', 'Mira Vale'], title: null }]);
});

test('a venue page added in Shows is read once, listed, and read again only when it changes', async ({ page }) => {
  const PORT = await freePort(), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'cadence-vp-'));
  let html = `<html><body><h1>The Mansion: events</h1><article><time>${written(9)}</time><h3>Glass Lantern</h3><p>with Mira Vale. 8:00 PM</p></article></body></html>`, asked = 0;
  const fake = http.createServer((req, res) => {
    if (req.url === '/events') { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end(html); }
    if (req.url === '/api/chat') { asked++; let b = ''; req.on('data', c => b += c); req.on('end', () => {
      const prompt = JSON.parse(b).messages[0].content, acts = prompt.includes('Fog Lake') ? ['Fog Lake'] : ['Glass Lantern', 'Mira Vale'];
      res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ message: { content: JSON.stringify([{ date: iso(9), time: '20:00', acts }]) }, prompt_eval_count: 500, eval_count: 30 })); }); return; }
    res.writeHead(404); res.end();
  });
  await new Promise(r => fake.listen(0, '127.0.0.1', r)); const F = `http://127.0.0.1:${fake.address().port}`;
  const server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server.js'], { env: { ...process.env, PORT: String(PORT), DATA_DIR: dir, TLS_DIR: join(dir, 'tls'), OLLAMA_URL: F, VENUE_PAGES_DIRECT: '1',
    KINGSTONLIVE: '0', TICKETMASTER_API_KEY: '', BANDSINTOWN_APP_ID: '', VENUE_PAGES_DELAY: '600000' }, stdio: 'ignore' });
  const shows = async (body = {}) => (await fetch(B + '/api/radar/shows', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
  try {
    for (let i = 0; i < 150; i++) { try { if ((await fetch(B + '/api/health')).ok) break; } catch {} await new Promise(r => setTimeout(r, 100)); }
    expect((await shows()).note).toBe('needs a key');
    await shows({ settings: { venues: [{ name: 'The Mansion', url: F + '/events' }, { name: 'Not a page', url: 'javascript:alert(1)' }] } });
    await expect.poll(async () => (await shows()).venues?.length, { timeout: 15000 }).toBe(1);
    const d = await shows();
    expect(d.venueStatus).toEqual([expect.objectContaining({ name: 'The Mansion', shows: 1, error: null })]);   // the bad address wasn't kept
    expect(d.venues[0]).toMatchObject({ artists: ['Glass Lantern', 'Mira Vale'], date: iso(9), time: '20:00', venue: 'The Mansion', url: F + '/events' });
    expect(asked).toBe(1);

    // the page, unchanged: not asked again; changed: asked again
    const run = async () => { await fetch(B + '/api/radar/jobs/venue-pages', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'run' }) }); };
    const runs = async () => ((await (await fetch(B + '/api/radar/jobs')).json()).find(j => j.name === 'venue-pages') || {}).runs || 0;
    let n = await runs(); await run(); await expect.poll(runs, { timeout: 15000 }).toBeGreaterThan(n);
    expect(asked).toBe(1);
    html = html.replace('Glass Lantern', 'Fog Lake'); n = await runs(); await run(); await expect.poll(runs, { timeout: 15000 }).toBeGreaterThan(n);
    expect(asked).toBe(2);
    await expect.poll(async () => (await shows()).venues?.[0]?.artists, { timeout: 10000 }).toEqual(['Fog Lake']);

    await page.goto(B + '/#view-shows');
    await expect(page.locator('h3', { hasText: 'From venue pages' })).toBeVisible({ timeout: 15000 });
    await expect(page.locator('.sh-l').last()).toContainText('Fog Lake');
  } finally { server.kill(); fake.close(); rmSync(dir, { recursive: true, force: true }); }
});
