// Close to home (2026-12-10): Canadian artists KEXP played lately, by MusicBrainz's country, area and where they began.
import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
test('Canadian artists KEXP played in the last 60 days', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cadence-cth-'));
  try {
    const now = Math.floor(Date.now() / 1000), k = new DatabaseSync(join(dir, 'kexp.db'));
    k.exec(`CREATE TABLE kexp_plays (id INTEGER PRIMARY KEY, airdate INTEGER NOT NULL, artist TEXT, song TEXT, album TEXT, label TEXT, release_date TEXT, rotation TEXT, comment TEXT, live INTEGER, local INTEGER, request INTEGER, image TEXT, show_id INTEGER);
      CREATE TABLE kexp_play_ids (id INTEGER PRIMARY KEY, artist_mbid TEXT, artist_mbids TEXT, recording_mbid TEXT, rg_mbid TEXT);
      CREATE TABLE kexp_mb_artists (mbid TEXT PRIMARY KEY, name TEXT, sort TEXT, type TEXT, disambiguation TEXT, country TEXT, area TEXT, begin_area TEXT, born TEXT, died TEXT, ended INTEGER, genres TEXT, member_of TEXT, members TEXT, wikidata TEXT, missing INTEGER, at INTEGER);
      INSERT INTO kexp_mb_artists (mbid, name, country, area, begin_area) VALUES ('a', 'The Tragically Hip', 'CA', 'Canada', 'Kingston'), ('b', 'Land of Talk', 'CA', 'Canada', 'Montréal'), ('c', 'Wet Leg', 'GB', 'United Kingdom', 'Isle of Wight');`);
    const p = k.prepare('INSERT INTO kexp_plays (id, airdate, artist, song) VALUES (?, ?, ?, ?)'), i = k.prepare('INSERT INTO kexp_play_ids (id, artist_mbid) VALUES (?, ?)');
    [[1, now - 86400, 'The Tragically Hip', 'a'], [2, now - 2 * 86400, 'Land of Talk', 'b'], [3, now - 3 * 86400, 'Land of Talk', 'b'], [4, now - 86400, 'Wet Leg', 'c'], [5, now - 90 * 86400, 'The Tragically Hip', 'a']]
      .forEach(([id, at, a, m]) => { p.run(id, at, a, 'x'); i.run(id, m); });
    k.close();
    const out = execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', '-e', `console.log(JSON.stringify(require('./server/services/kexp-mb.js').canadianSince(${now} - 60 * 86400)))`], { env: { ...process.env, DATA_DIR: dir, KEXP_LOG: '0' }, encoding: 'utf8' });
    const r = JSON.parse(out.trim().split('\n').at(-1)).sort((a, b) => a.artist.localeCompare(b.artist));
    expect(r.map(x => [x.artist, x.n, x.begin_area])).toEqual([['Land of Talk', 2, 'Montréal'], ['The Tragically Hip', 1, 'Kingston']]);   // Wet Leg isn't Canadian; the 90-day-old play doesn't count
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
