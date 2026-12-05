// Tidier radio song names (user, 2026-12-04): texts the rules aren't sure about are asked about once (Ollama here) and
// the answer is used for every play with that text. Words that aren't in the text are never taken.
import { test, expect } from '@playwright/test';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('the rules handle "Artist - Song"; Ollama sorts the rest once; invented words are thrown away', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cadence-names-')), env = { ...process.env };
  let asked = [];
  const srv = createServer((req, res) => { let b = ''; req.on('data', c => b += c); req.on('end', () => {
    const lines = JSON.parse(b).messages[0].content.split('\n').filter(l => /^\d+\. /.test(l)); asked.push(...lines);
    const ans = lines.map(l => { const [i, ...t] = l.split('. '), x = t.join('. ');
      if (x.startsWith('CFRC')) return { i: +i, kind: 'show' };
      if (x.includes(' by ')) return { i: +i, kind: 'song', artist: 'Glass Lantern', song: 'Low Light' };
      if (x.startsWith('Someone')) return { i: +i, kind: 'song', artist: 'Made Up Band', song: 'Hello' };   // not in the text
      return { i: +i, kind: 'song', artist: 'Weird Nightmare', song: 'Searching For' }; });
    res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ message: { content: JSON.stringify(ans) } })); }); });
  await new Promise(r => srv.listen(0, r));
  try {
    Object.assign(process.env, { DATA_DIR: dir, RADIO_HISTORY: '0', OLLAMA_URL: `http://127.0.0.1:${srv.address().port}` }); delete process.env.ANTHROPIC_API_KEY;
    const req = createRequire(import.meta.url);
    for (const k of Object.keys(req.cache)) if (/[\\/]server[\\/]/.test(k)) delete req.cache[k];   // another test in this worker may have loaded them with its own data folder
    const radio = req('../server/services/radio.js');
    expect(radio.doubtful('Alvvays - Archie, Marry Me', 'Alvvays')).toBe(false);
    expect(radio.doubtful('Low Light by Glass Lantern', null)).toBe(true);
    const { DatabaseSync } = await import('node:sqlite');
    radio.history('cfrc');   // makes the tables
    const d = new DatabaseSync(join(dir, 'cadence.db'));
    const add = d.prepare('INSERT INTO radio_plays (station, at, artist, song, raw) VALUES (?, ?, ?, ?, ?)');
    add.run('cfrc', 1, 'Alvvays', 'Archie, Marry Me', 'Alvvays - Archie, Marry Me');
    add.run('cfrc', 2, null, 'Low Light by Glass Lantern', 'Low Light by Glass Lantern');
    add.run('cfrc', 3, 'CFRC 101.9fm', 'Frisson Radio', 'CFRC 101.9fm - Frisson Radio');
    add.run('cfrc', 4, 'WEIRD NIGHTMARE / Searching For (live in studio)', null, 'WEIRD NIGHTMARE / Searching For (live in studio)');
    add.run('cfrc', 5, 'Low Light by Glass Lantern', null, 'Low Light by Glass Lantern');   // the same text again: asked once
    add.run('cfrc', 6, 'Someone / Hello', null, 'Someone / Hello');
    const r = await radio.namesStep();
    expect(r.note).toContain('4 names sorted');
    expect(asked.length).toBe(4);   // Alvvays was fine by the rules; the repeated text once
    // the queue on Background work: how far along the names are
    expect(req('../server/lib/scheduler.js').list().find(j => j.name === 'radio-names').progress).toMatchObject({ done: 4, total: 4, unit: 'names' });
    const rows = d.prepare('SELECT at, artist, song FROM radio_plays ORDER BY at').all().map(x => [x.artist, x.song]);
    expect(rows).toEqual([['Alvvays', 'Archie, Marry Me'], ['Glass Lantern', 'Low Light'], [null, 'CFRC 101.9fm - Frisson Radio'],
      ['Weird Nightmare', 'Searching For'], ['Glass Lantern', 'Low Light'], ['Someone / Hello', null]]);   // "Made Up Band" isn't in the text: left alone
    // AI corrections: listed with what the rules made of each, undone, fixed by hand, asked again
    let n = radio.names();
    expect(n.counts).toMatchObject({ changed: 2, notsong: 1, kept: 1, undone: 0 });
    const wn = n.rows.find(r => r.raw.startsWith('WEIRD'));
    expect(wn).toMatchObject({ kind: 'song', artist: 'Weird Nightmare', song: 'Searching For', plays: 1, stations: ['cfrc'], rule: { artist: null } });
    radio.undoName('Low Light by Glass Lantern');
    expect(d.prepare("SELECT artist, song FROM radio_plays WHERE raw = 'Low Light by Glass Lantern'").all()).toEqual([{ artist: null, song: 'Low Light by Glass Lantern' }, { artist: null, song: 'Low Light by Glass Lantern' }]);
    expect(radio.names({ kind: 'undone' }).rows.map(r => r.raw)).toEqual(['Low Light by Glass Lantern']);
    radio.fixName('CFRC 101.9fm - Frisson Radio', 'Frisson', 'Radio');
    expect(d.prepare("SELECT artist, song FROM radio_plays WHERE at = 3").get()).toEqual({ artist: 'Frisson', song: 'Radio' });
    expect(radio.names({ kind: 'yours' }).rows).toHaveLength(2);
    // a new play of an undone text keeps the rules' split
    expect(() => radio.fixName('nope', 'a', 'b')).toThrow('not found');

    asked = []; expect((await radio.namesStep()).note).toBe('nothing new to sort'); expect(asked).toEqual([]);   // undone and fixed ones aren't asked again
    radio.askAgain('Someone / Hello'); await radio.namesStep(); expect(asked).toHaveLength(1);
  } finally { process.env = env; srv.close(); rmSync(dir, { recursive: true, force: true }); }
});
