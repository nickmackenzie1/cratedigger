// Kept stations (2026-12-04): a Radio station's page also shows what Station histories collected for it, and the
// stations you keep a history of are listed in Station histories.
import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('kept stations: merged history, and listed with their plays', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cadence-kept-'));
  const out = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', '-e', `
    const { DatabaseSync } = require('node:sqlite'), path = require('path');
    const R = require('./server/services/radio.js'), S = require('./server/services/stations.js');
    R.follow({ id: 'cfrc', name: 'CFRC 101.9', url: 'https://example.org/cfrc', on: true });
    const db = new DatabaseSync(path.join(process.env.DATA_DIR, 'cadence.db'));
    db.exec("UPDATE radio_follow SET since = 1700000000; INSERT INTO radio_plays (station, at, artist, song, raw) VALUES ('cfrc', 1700000100, 'Alvvays', 'Pharmacist', 'Alvvays - Pharmacist'), ('cfrc', 1700000400, 'Big Thief', 'Not', 'Big Thief - Not')");
    const t = Math.floor(Date.now() / 1000);
    S.save('rp:main', [{ at: t - 600, artist: 'Wet Leg', song: 'Chaise Longue' }, { at: t - 300, artist: 'Beach House', song: 'Space Song' }]);
    console.log(JSON.stringify({ kept: R.kept(), plays: R.keptPlays('cfrc'), top: R.keptTop('cfrc', { days: 36500 }), rp: R.history('rp', 10).plays.map(p => p.song) }));
  `], { env: { ...process.env, DATA_DIR: dir, STATIONS: '0', RADIO_HISTORY: '0' }, encoding: 'utf8' });
  rmSync(dir, { recursive: true, force: true });
  expect(out.status, out.stderr).toBe(0);
  const r = JSON.parse(out.stdout.trim().split('\n').pop());
  expect(r.kept).toEqual([{ id: 'cfrc', name: 'CFRC 101.9', plays: 2, first: new Date(1700000100e3).toISOString(), last: new Date(1700000400e3).toISOString(), since: new Date(1700000000e3).toISOString() }]);
  expect(r.plays.map(p => p.song)).toEqual(['Not', 'Pharmacist']);
  expect(r.top.map(x => x.artist).sort()).toEqual(['Alvvays', 'Big Thief']);
  expect(r.rp).toEqual(['Space Song', 'Chaise Longue']);   // what Station histories collected for Radio Paradise
});

test("the old machine's kept stations and their plays come over once from old-cadence.db", () => {
  const dir = mkdtempSync(join(tmpdir(), 'cadence-keptimp-'));
  const out = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', '-e', `
    const { DatabaseSync } = require('node:sqlite'), path = require('path'), fs = require('fs');
    const old = new DatabaseSync(path.join(process.env.DATA_DIR, 'old-cadence.db'));
    old.exec("CREATE TABLE radio_plays (id INTEGER PRIMARY KEY AUTOINCREMENT, station TEXT NOT NULL, at INTEGER NOT NULL, artist TEXT, song TEXT, raw TEXT); CREATE TABLE radio_follow (station TEXT PRIMARY KEY, name TEXT, url TEXT, since INTEGER)");
    old.exec("INSERT INTO radio_follow VALUES ('cfrc', 'CFRC 101.9', 'https://example.org/cfrc', 1700000000)");
    old.exec("INSERT INTO radio_plays (station, at, artist, song, raw) VALUES ('cfrc', 1700000100, 'Alvvays', 'Pharmacist', 'Alvvays - Pharmacist'), ('cfrc', 1700000400, 'Big Thief', 'Not', 'Big Thief - Not')");
    old.close();
    const R = require('./server/services/radio.js');
    R.follow({ id: 'cfrc', name: 'CFRC 101.9', on: true });   // already kept here, since today
    const first = R.importOld(), again = R.importOld();
    console.log(JSON.stringify({ first: first.note, again, kept: R.kept(), left: fs.existsSync(path.join(process.env.DATA_DIR, 'old-cadence.db')), moved: fs.existsSync(path.join(process.env.DATA_DIR, 'old-cadence.db.imported')) }));
  `], { env: { ...process.env, DATA_DIR: dir, STATIONS: '0', RADIO_HISTORY: '0' }, encoding: 'utf8' });
  rmSync(dir, { recursive: true, force: true });
  expect(out.status, out.stderr).toBe(0);
  const r = JSON.parse(out.stdout.trim().split('\n').pop());
  expect(r.first).toBe('brought over 1 kept stations and 2 of their plays from old-cadence.db');
  expect(r.again).toEqual({ done: true });
  expect([r.left, r.moved]).toEqual([false, true]);
  expect(r.kept[0]).toMatchObject({ id: 'cfrc', plays: 2, since: new Date(1700000000e3).toISOString() });   // the older "since" wins
});
