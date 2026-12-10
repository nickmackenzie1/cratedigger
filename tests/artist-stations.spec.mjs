// The artist page's "On other stations" (2026-12-09): station histories matched across spellings, plus kept stations.
import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
test('an artist on every station history and the stations you keep', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cadence-arst-'));
  try {
    const s = new DatabaseSync(join(dir, 'stations.db'));
    s.exec(`CREATE TABLE st_meta (k TEXT PRIMARY KEY, v TEXT); INSERT INTO st_meta VALUES ('songs_keyv', '1'), ('songs_done', '1');
      CREATE TABLE st_songs (k TEXT NOT NULL, station TEXT NOT NULL, month TEXT NOT NULL, artist TEXT, song TEXT, plays INTEGER NOT NULL, PRIMARY KEY (k, station, month)) WITHOUT ROWID;
      INSERT INTO st_songs VALUES ('national|bloodbuzz ohio', 'mpr:current', '2010-05', 'The National', 'Bloodbuzz Ohio', 30), ('national|bloodbuzz ohio', 'mpr:current', '2011-01', 'National, The', 'Bloodbuzz Ohio', 4),
        ('national|bloodbuzz ohio', 'kcrw:music', '2010-06', 'The National', 'Bloodbuzz Ohio', 6), ('national|fake empire', 'kcrw:music', '2008-02', 'The National', 'Fake Empire', 9),
        ('nationals|x', 'kcrw:music', '2010-01', 'Nationals', 'X', 50);`);
    s.close();
    const c = new DatabaseSync(join(dir, 'cadence.db'));
    c.exec(`CREATE TABLE radio_plays (id INTEGER PRIMARY KEY AUTOINCREMENT, station TEXT NOT NULL, at INTEGER NOT NULL, artist TEXT, song TEXT, raw TEXT);
      CREATE TABLE radio_follow (station TEXT PRIMARY KEY, name TEXT, url TEXT, since INTEGER);
      INSERT INTO radio_follow VALUES ('cfrc', 'CFRC 101.9', '', 0);
      INSERT INTO radio_plays (station, at, artist, song) VALUES ('cfrc', 1764000000, 'the national', 'Eucalyptus'), ('cfrc', 1765000000, 'The National', 'Eucalyptus');`);
    c.close();
    const out = execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', '-e', `console.log(JSON.stringify(require('./server/services/artist-stations.js').forArtist('The National')))`],
      { env: { ...process.env, DATA_DIR: dir, STATIONS: '0', RADIO_HISTORY: '0' }, encoding: 'utf8' });
    const r = JSON.parse(out.trim().split('\n').at(-1));
    expect(r.stations.map(x => [x.name.replace(/\s/g, ' '), x.plays, x.first, x.last, x.kind])).toEqual([
      ['89.3 The Current', 34, '2010-05', '2011-01', 'history'], ['KCRW', 15, '2008-02', '2010-06', 'history'], ['CFRC 101.9', 2, '2025-11', '2025-12', 'kept']]);   // "Nationals" is someone else
    expect({ ...r.songs[0], stations: r.songs[0].stations.map(x => x.replace(/\s/g, ' ')) }).toEqual({ song: 'Bloodbuzz Ohio', plays: 40, stations: ['89.3 The Current', 'KCRW'] });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
