// One name per venue (2026-12-05): the rules even out "Mansion, The" / "The Mansion - Kingston" / "THE MANSION"; the AI
// is asked once per city which of the rest are the same place, and a join is kept only when the names share a real
// word; joins show on AI corrections, and an undone join is never made again.
import { test, expect } from '@playwright/test';
import { createServer as netServer } from 'node:net';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const freePort = () => new Promise(r => { const s = netServer().listen(0, () => { const p = s.address().port; s.close(() => r(p)); }); });
const env0 = { ...process.env };
let dir;
test.afterAll(() => { dir && rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });
// the venue steps run in a Node process of their own with this folder (tests/helpers/venues-steps.mjs says why)
const steps = (phase, env) => JSON.parse(execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', join(import.meta.dirname, 'helpers', 'venues-steps.mjs'), phase], { env, encoding: 'utf8' }).trim().split('\n').at(-1));

test('the rules, the AI (checked), corrections and undo', async ({ page }) => {
  dir = mkdtempSync(join(tmpdir(), 'cadence-venues-'));
  const env = { ...env0, DATA_DIR: dir, RADAR_DATA: join(dir, 'radar'), RADAR_DB: join(dir, 'cadence.db') };
  const a = steps('before', env);
  expect(a.rules).toEqual(['The Mansion', 'The Mansion', 'The Mansion', 'Musiikki Café', 'Musiikki Café']);   // the rules alone
  expect(a.first).toBe('1 cities looked at, 1 venues joined under one name');
  expect(a.after).toEqual(['Musiikki Café', 'The Spire']);
  expect(a.second).toBe('no new venue names');           // asked once per set of names
  expect(a.asked).toBe(1);
  expect(a.joins).toEqual([expect.objectContaining({ to: 'Musiikki Café', by: 'Ollama (qwen3:8b)', names: ['Musiikki Café', 'Musiikki'] })]);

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
  } finally { if (server.exitCode === null) { const gone = new Promise(r => server.once('exit', r)); server.kill(); await gone; } }
  const b = steps('after', env);
  expect(b.after).toEqual(['Musiikki']);
  expect(b.again).toMatch(/0 venues joined|no new venue names/);   // never joined again
  expect(b.joins).toEqual([]);
});
