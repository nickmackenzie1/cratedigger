// Running totals (2026-12-01): plays per station kept by a trigger (counted once for a history that was already
// there), and plays per song per station per month (st_songs) built in steps and kept up to date as plays arrive.
import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('station counts and the station song summary match the plays, including plays saved while they were being built', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cadence-sttotals-'));
  const out = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', '-e', `
    const S = require('./server/services/stations.js'), d = S.open(), SK = require('./server/lib/songkey');
    // as if the history was there before the running totals: no trigger, not counted yet
    d.exec("DROP TRIGGER IF EXISTS st_counts_ai; DELETE FROM st_meta WHERE k IN ('counts_ready', 'counts_base'); DELETE FROM st_counts");
    const day = Date.UTC(2026, 5, 1) / 1000, rows = n => Array.from({ length: n }, (_, i) => ({ at: day + i * 600, artist: i % 2 ? 'Alvvays' : 'alvvays', song: i % 3 ? 'Belinda Says' : 'Belinda Says (Radio Edit)' }));
    S.save('abc:doublej', rows(70)); S.save('soma:indiepop', rows(30).map(r => ({ ...r, at: r.at + 7 })));
    (async () => {
      await S.countsStep();
      S.songsStep();                                       // one chunk (STATIONS_SONGS_CHUNK)
      S.save('abc:doublej', [{ at: day - 86400 * 40, artist: 'Big Thief', song: 'Not' }, { at: day + 999999, artist: 'ALVVAYS', song: 'belinda says' }]);
      for (let i = 0; i < 10; i++) S.songsStep();
      const counts = Object.fromEntries(d.prepare('SELECT station, n FROM st_counts').all().map(r => [r.station, r.n]));
      const real = Object.fromEntries(d.prepare('SELECT station, COUNT(*) n FROM st_plays GROUP BY station').all().map(r => [r.station, r.n]));
      const belinda = d.prepare('SELECT SUM(plays) n, COUNT(DISTINCT station) st FROM st_songs WHERE k = ?').get(SK.songKey('Alvvays', 'Belinda Says'));
      console.log(JSON.stringify({ counts, real, belinda, ready: S.songsReady(), list: S.stations().counting }));
    })();
  `], { env: { ...process.env, DATA_DIR: dir, STATIONS: '0', STATIONS_SONGS_CHUNK: '40' }, encoding: 'utf8' });
  rmSync(dir, { recursive: true, force: true });
  expect(out.status, out.stderr).toBe(0);
  const r = JSON.parse(out.stdout.trim().split('\n').pop());
  expect(r.counts).toEqual(r.real);
  expect(r.real['abc:doublej']).toBe(72);
  expect(r.belinda).toEqual({ n: 101, st: 2 });   // 70 + 30 + the late one, every spelling together, nothing twice
  expect(r.ready).toBe(true);
  expect(r.list).toBe(false);
});
