// No country music (2026-12-08): the country artists worked out from ABC Country's plays (and Radar's genres), then
// ABC Country's history deleted; every music page's data sent without country; the Left out page to add or take back.
import { test, expect } from '@playwright/test';
import { createServer as netServer } from 'node:net';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const freePort = () => new Promise(r => { const s = netServer().listen(0, () => { const p = s.address().port; s.close(() => r(p)); }); });

test('the country artists found, then ABC Country deleted', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cadence-nc-'));
  process.env.DATA_DIR = dir; process.env.CI = '1'; process.env.NO_COUNTRY = '0';
  try {
    const ST = require('../server/services/stations.js'), NC = require('../server/lib/no-country.js'), job = require('../server/services/no-country.js');
    const d = ST.open(), ins = d.prepare('INSERT INTO st_plays (station, at, artist, song) VALUES (?, ?, ?, ?)');
    for (let i = 0; i < 5; i++) ins.run('abc:country', 1000 + i, 'Zach Top', 'Cold Beer & Country Music');
    for (let i = 0; i < 3; i++) ins.run('abc:country', 2000 + i, 'Jason Isbell', 'Cover Me Up');
    for (let i = 0; i < 10; i++) ins.run('abc:doublej', 3000 + i, 'Jason Isbell', 'Cover Me Up');      // mostly elsewhere: stays
    ins.run('abc:doublej', 4000, 'Wet Leg', 'Chaise Longue');
    // a guest spot on a country record: every spelling of the name counts together, so the band stays (2026-12-09)
    for (let i = 0; i < 3; i++) ins.run('abc:country', 5000 + i, 'Mercury Rev feat. Margo Price', 'Your Love Is Gonna Find You');
    for (let i = 0; i < 5; i++) ins.run('abc:doublej', 6000 + i, 'Mercury Rev', 'Goddess on a Hiway');
    let r = await job.step();
    expect(r.note).toBe("No country: 1 country artists found; now deleting ABC Country's history");
    expect(NC.isCountryArtist('Zach Top')).toBe(true);
    expect(NC.isCountryArtist('Jason Isbell')).toBe(false);
    expect(NC.isCountryArtist('Mercury Rev')).toBe(false);
    for (let i = 0; i < 5 && r.again; i++) r = await job.step();
    expect(r.note).toBe('No country: 1 country artists left out of the pages');
    expect(d.prepare("SELECT COUNT(*) AS n FROM st_plays WHERE station = 'abc:country'").get().n).toBe(0);
    expect(d.prepare("SELECT COUNT(*) AS n FROM st_plays").get().n).toBe(16);              // the other stations untouched
    expect(NC.isCountryArtist('Zach Top')).toBe(true);                                       // still left out afterwards
    expect(ST.stations().list.map(s => s.id)).not.toContain('abc:country');
    // what a page is sent
    expect(NC.scrub({ list: [{ artist: 'Zach Top', title: 'x' }, { artist: 'Wet Leg', title: 'y' }, { name: 'ABC Country' }, { name: 'Black Country, New Road' }, { artist: 'A', genres: ['country', 'pop'] }, { artist: 'B', genres: ['indie', 'country'] }], genres: ['folk', 'alt-country'] }))
      .toEqual({ list: [{ artist: 'Wet Leg', title: 'y' }, { name: 'Black Country, New Road' }, { artist: 'B', genres: ['indie'] }], genres: ['folk'] });   // the word itself goes from a mostly-other list
    // Dolly Parton is fine whatever the data says (user, 2026-12-08), unless added on the Left out page
    NC.saveArtists(['Dolly Parton'], 't'); await new Promise(r => setTimeout(r, 20));
    expect(NC.isCountryArtist('Dolly Parton')).toBe(false);
    expect(NC.leftOut().fine).toEqual(['Dolly Parton']);
    // events that aren't music (Kingston Live, 2026-12-09)
    expect(NC.notMusic('Jeremy Green', 'Karaoke')).toBe(true);
    expect(NC.notMusic('Cinderella', null, 'A musical extravaganza in the British tradition of holiday pantomime.')).toBe(true);
    expect(NC.notMusic('Kara Aldrich', 'Trivia Night')).toBe(true);
    expect(NC.notMusic('Ennis Sisters', 'Christmas', 'Breathes new life into holiday classics.')).toBe(false);
    expect(NC.notMusic('Shawn McCullough', 'Wings n Tunes', 'Open mic with a master guitar player')).toBe(false);
    NC.change({ action: 'add-show-word', word: 'open mic' }); await new Promise(r => setTimeout(r, 20));
    expect(NC.notMusic('Shawn McCullough', 'Wings n Tunes', 'Open mic with a master guitar player')).toBe(true);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// a list made by the first version of the rule, after ABC Country was already deleted: worked out again from the
// newest weekly backup that still has ABC Country, replacing the old list (what you added yourself stays)
test('an older list is worked out again from the backup', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cadence-nc3-'));
  try {
    const { DatabaseSync } = require('node:sqlite');
    mkdirSync(join(dir, 'backups'));
    const b = new DatabaseSync(join(dir, 'backups', 'stations-2026-12-08.db'));
    b.exec('CREATE TABLE st_plays (id INTEGER PRIMARY KEY, station TEXT, at INTEGER, artist TEXT, song TEXT)');
    const ins = b.prepare('INSERT INTO st_plays (station, at, artist, song) VALUES (?, ?, ?, ?)');
    for (let i = 0; i < 4; i++) ins.run('abc:country', 1000 + i, 'Zach Top', 'Cold Beer & Country Music');
    for (let i = 0; i < 3; i++) ins.run('abc:country', 2000 + i, 'Whitney feat. Waxahatchee', 'Swimming in the Moonlight');
    for (let i = 0; i < 9; i++) ins.run('abc:doublej', 3000 + i, 'Whitney', 'No Woman');
    b.close();
    writeFileSync(join(dir, 'no-country.json'), JSON.stringify({ artists: ['whitney', 'zach top'], added: [{ k: 'riley green', name: 'Riley Green' }], names: {} }));
    const out = execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', '-e', `
      const job = require('./server/services/no-country.js'), NC = require('./server/lib/no-country.js');
      job.step().then(r => console.log(JSON.stringify({ note: r.note, whitney: NC.isCountryArtist('Whitney'), zach: NC.isCountryArtist('Zach Top'), riley: NC.isCountryArtist('Riley Green'), v: NC.listVersion() })));`],
      { env: { ...process.env, DATA_DIR: dir, NO_COUNTRY: '0', CI: '1' }, encoding: 'utf8' });
    expect(JSON.parse(out.trim().split('\n').at(-1))).toEqual({ note: 'No country: 1 country artists left out of the pages', whitney: false, zach: true, riley: true, v: 2 });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

let B, server, dir;
test.describe('the Left out page', () => {
  test.beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'cadence-nc2-'));
    writeFileSync(join(dir, 'no-country.json'), JSON.stringify({ artists: ['zach top'], names: { 'zach top': 'Zach Top' } }));
    const PORT = await freePort(); B = `http://localhost:${PORT}`;
    server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server.js'], { env: { ...process.env, PORT: String(PORT), DATA_DIR: dir, CHARTS: '0', KEXP_LOG: '0', RADIO_HISTORY: '0', STATIONS: '0', PITCHFORK: '0', RPM: '0', YL: '0', NO_COUNTRY: '0' }, stdio: 'ignore' });
    for (let i = 0; i < 150; i++) { try { if ((await fetch(B + '/api/health')).ok) break; } catch {} await new Promise(r => setTimeout(r, 100)); }
  });
  test.afterAll(() => { server && server.kill(); rmSync(dir, { recursive: true, force: true }); });
  test('add, take back, words', async ({ page }) => {
    const errs = []; page.on('pageerror', e => errs.push(String(e)));
    await page.goto(B + '/#view-leftout'); await expect(page.locator('#sync')).toBeVisible({ timeout: 10000 });
    await expect(page.locator('.lo-l li', { hasText: 'Zach Top' })).toBeVisible();
    await page.getByLabel('Artist to leave out').fill('Riley Green'); await page.getByRole('button', { name: 'Leave out', exact: true }).first().click();
    await expect(page.locator('.lo-l li', { hasText: 'Riley Green' })).toBeVisible();
    await page.locator('.lo-l li', { hasText: 'Zach Top' }).getByRole('button', { name: 'Take back' }).click();
    await expect(page.locator('.lo-l li', { hasText: 'Zach Top' }).getByRole('button', { name: 'Leave out again' })).toBeVisible();
    await page.getByLabel('Word to leave out', { exact: true }).fill('Americana'); await page.getByRole('button', { name: 'Leave out', exact: true }).nth(1).click();
    await expect(page.locator('.lo-l li', { hasText: 'americana' })).toBeVisible();
    const v = await (await fetch(B + '/api/radio/left-out')).json();
    expect(v.added.map(x => x.who)).toEqual(['Riley Green']); expect(v.removed.map(x => x.who)).toEqual(['Zach Top']); expect(v.words).toEqual(['americana']);
    expect(errs).toEqual([]);
  });
});
