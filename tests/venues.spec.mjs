// One name per venue (2026-12-05): the rules even out "Mansion, The" / "The Mansion - Kingston" / "THE MANSION"; the AI
// is asked once per city which of the rest are the same place, and a join is kept only when the names share a real
// word; joins show on AI corrections, and an undone join is never made again.
import { test, expect } from '@playwright/test';
import { createServer as netServer } from 'node:net';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const freePort = () => new Promise(r => { const s = netServer().listen(0, () => { const p = s.address().port; s.close(() => r(p)); }); });
const env0 = { ...process.env };
let dir;
test.afterAll(() => { process.env = env0; dir && rmSync(dir, { recursive: true, force: true }); });

test('the rules, the AI (checked), corrections and undo', async ({ page }) => {
  dir = mkdtempSync(join(tmpdir(), 'cadence-venues-'));
  Object.assign(process.env, { DATA_DIR: dir, RADAR_DATA: join(dir, 'radar'), RADAR_DB: join(dir, 'cadence.db') });
  const store = await import('../server/services/radar/lib/store.mjs?venues'), V = await import('../server/services/radar/lib/venues.mjs?venues');
  store.loadState();
  const shows = V.tidyVenues([
    { venue: 'Mansion, The', city: 'Kingston, ON' }, { venue: 'The Mansion - Kingston', city: 'Kingston, ON' }, { venue: 'THE MANSION', city: 'Kingston area' },
    { venue: "Musiikki Café", city: 'Kingston, ON' }, { venue: 'Musiikki Cafe Kingston', city: 'Kingston, ON' }, { venue: 'Musiikki', city: 'Kingston, ON' }, { venue: 'The Spire', city: 'Kingston, ON' }, { venue: 'The Grad Club', city: 'Kingston, ON' },
  ]);
  expect(shows.slice(0, 5).map(s => s.venue)).toEqual(['The Mansion', 'The Mansion', 'The Mansion', 'Musiikki Café', 'Musiikki Café']);   // the rules alone
  // the AI's answer: Musiikki twice (right), The Spire with The Grad Club (wrong: no word in common, so not kept)
  const asked = [];
  const ai = { hasAI: () => true, aiName: () => 'Ollama (qwen3:8b)', last: { id: null }, kept() {}, parseJson: JSON.parse,
    askAI: async p => { asked.push(p); const lines = p.split('\n').filter(l => /^\d+\. /.test(l)); const i = n => lines.findIndex(l => l.replace(/^\d+\. /, '') === n);
      return JSON.stringify([[i('Musiikki Café'), i('Musiikki')], [i('The Spire'), i('The Grad Club')]]); } };
  expect((await V.venueNamesStep({ ai })).note).toBe('1 cities looked at, 1 venues joined under one name');
  expect(V.tidyVenues([{ venue: 'Musiikki', city: 'Kingston, ON' }, { venue: 'The Spire', city: 'Kingston' }]).map(s => s.venue)).toEqual(['Musiikki Café', 'The Spire']);
  expect((await V.venueNamesStep({ ai })).note).toBe('no new venue names');           // asked once per set of names
  expect(asked).toHaveLength(1);
  expect(V.venueJoins()).toEqual([expect.objectContaining({ to: 'Musiikki Café', by: 'Ollama (qwen3:8b)', names: ['Musiikki Café', 'Musiikki'] })]);

  // AI corrections → Venues → Undo, through the app
  const PORT = await freePort(), B = `http://localhost:${PORT}`;
  const server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server.js'], { env: { ...env0, PORT: String(PORT), DATA_DIR: dir, RADAR_DATA: join(dir, 'radar'), RADAR_DB: join(dir, 'cadence.db'), TLS_DIR: join(dir, 'tls'), KEXP_LOG: '0', RADIO_HISTORY: '0', STATIONS: '0' }, stdio: 'ignore' });
  try {
    for (let i = 0; i < 150; i++) { try { if ((await fetch(B + '/api/health')).ok) break; } catch {} await new Promise(r => setTimeout(r, 100)); }
    await page.goto(B + '/#view-corrections'); await expect(page.locator('#sync')).toBeVisible({ timeout: 10000 });
    await page.getByRole('button', { name: 'Venues' }).click();
    const row = page.locator('.cx-r', { hasText: 'Musiikki' });
    await expect(row).toContainText('Shown as');
    await row.getByRole('button', { name: 'Undo' }).click();
    await expect.poll(async () => (await (await fetch(B + '/api/radar/venues')).json()).length).toBe(0);
  } finally { server.kill(); }
  const V2 = await import('../server/services/radar/lib/venues.mjs?venues2');
  expect(V2.tidyVenues([{ venue: 'Musiikki', city: 'Kingston, ON' }]).map(s => s.venue)).toEqual(['Musiikki']);
  expect((await V2.venueNamesStep({ ai })).note).toMatch(/0 venues joined|no new venue names/);   // never joined again
  expect(V2.venueJoins()).toEqual([]);
});
