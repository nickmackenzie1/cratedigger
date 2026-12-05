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
    // MusicBrainz and Deezer (fakes): only "CHRY Babies" is a real artist
    if (req.url.startsWith('/ws/2/artist')) { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ artists: [] })); }
    if (req.url.startsWith('/search/artist')) { const q = new URL(req.url, 'http://x').searchParams.get('q'); res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ data: q === 'CHRY Babies' ? [{ name: 'CHRY Babies' }] : [] })); }
    const lines = JSON.parse(b).messages[0].content.split('\n').filter(l => /^\d+\. /.test(l)); asked.push(...lines);
    const ans = lines.map(l => { const [i, ...t] = l.split('. '), x = t.join('. ');
      if (x.startsWith('CFRC')) return { i: +i, kind: 'show' };
      if (x.includes(' by ')) return { i: +i, kind: 'song', artist: 'Glass Lantern', song: 'Low Light' };
      if (x.startsWith('Someone')) return { i: +i, kind: 'song', artist: 'Made Up Band', song: 'Hello' };   // not in the text
      return { i: +i, kind: 'song', artist: 'Weird Nightmare', song: 'Searching For' }; });
    res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ message: { content: JSON.stringify(ans) } })); }); });
  await new Promise(r => srv.listen(0, r));
  try {
    Object.assign(process.env, { DATA_DIR: dir, RADIO_HISTORY: '0', OLLAMA_URL: `http://127.0.0.1:${srv.address().port}`, RADAR_MB_API: `http://127.0.0.1:${srv.address().port}`, RADIO_NOT_MUSIC_PLAYS: '2', RADIO_NOT_MUSIC_DAYS: '2', DEEZER_API: `http://127.0.0.1:${srv.address().port}` }); delete process.env.ANTHROPIC_API_KEY;
    const req = createRequire(import.meta.url);
    for (const k of Object.keys(req.cache)) if (/[\\/]server[\\/]/.test(k)) delete req.cache[k];   // another test in this worker may have loaded them with its own data folder
    const radio = req('../server/services/radio.js');
    expect(radio.doubtful('Alvvays - Archie, Marry Me', 'Alvvays')).toBe(false);
    expect(radio.doubtful('Low Light by Glass Lantern', null)).toBe(true);
    // not music at all, by rule (no AI): the station's name or frequency, the playout software, a show code with a year
    expect(radio.notMusic('Met Radio 1280 AM - Weekend', 'Met Radio 1280 AM', 'cjru')).toBe('station');
    expect(radio.notMusic('Airtime', null, 'cjru')).toBe('station');
    expect(radio.notMusic('RCHKR CZWARTEK.2026 - 7', 'RCHKR CZWARTEK.2026', 'chry')).toBe('other');
    expect(radio.notMusic('VIBE 105 - Station ID', 'VIBE 105', 'chry')).toBe('station');
    for (const [a, st] of [['Radiohead', 'cjai'], ['The Radio Dept.', 'cjai'], ['CG Tears', 'cjru'], ['Cor de Lux', 'cjru'], ['IDLES', 'cfrc'], ['M83', 'ckut'], ['Blink-182', 'ciut']]) expect(radio.notMusic(a + ' - x', a, st)).toBe(null);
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
    add.run('chry', 7, 'CHRY Babies', 'Ocean', 'CHRY Babies - Ocean');   // the station's call letters, but a real band
    add.run('chry', 8, 'VIBE 105', 'Station ID', 'VIBE 105 - Station ID');
    add.run('chry', 9, 'CHRY Juniors', 'Wave', 'CHRY Juniors - Wave');   // flagged by the rules, played once: waits, keeps its play
    // the next day, the station names come round again (here 2 plays on 2 days is enough to be dropped)
    add.run('cfrc', 90003, 'CFRC 101.9fm', 'Frisson Radio', 'CFRC 101.9fm - Frisson Radio');
    add.run('chry', 90007, 'CHRY Babies', 'Ocean', 'CHRY Babies - Ocean');
    add.run('chry', 90008, 'VIBE 105', 'Station ID', 'VIBE 105 - Station ID');
    const r = await radio.namesStep();
    expect(r.note).toContain('6 names sorted');   // 3 by the AI; CFRC's and VIBE 105's own names and CHRY Babies by the rules
    expect(asked.length).toBe(3);   // Alvvays was fine by the rules; the repeated text once; CFRC's name by rule
    // the queue on Background work: how far along the names are
    expect(req('../server/lib/scheduler.js').list().find(j => j.name === 'radio-names').progress).toMatchObject({ done: 6, total: 6, unit: 'names' });
    const rows = d.prepare('SELECT at, artist, song FROM radio_plays ORDER BY at').all().map(x => [x.artist, x.song]);
    expect(rows).toEqual([['Alvvays', 'Archie, Marry Me'], ['Glass Lantern', 'Low Light'], [null, 'CFRC 101.9fm - Frisson Radio'],
      ['Weird Nightmare', 'Searching For'], ['Glass Lantern', 'Low Light'], ['Someone / Hello', null],
      ['CHRY Babies', 'Ocean'], [null, 'VIBE 105 - Station ID'], ['CHRY Juniors', 'Wave'],
      [null, 'CFRC 101.9fm - Frisson Radio'], ['CHRY Babies', 'Ocean'], [null, 'VIBE 105 - Station ID']]);   // CHRY Babies: the call letters, but Deezer knows them, so they stay   // "Made Up Band" isn't in the text: left alone
    // AI corrections: listed with what the rules made of each, undone, fixed by hand, asked again
    let n = radio.names();
    expect(n.counts).toMatchObject({ changed: 2, notsong: 2, kept: 2, undone: 0 });
    expect(n.rows.find(r => r.raw.startsWith('CHRY')).note).toBe('kept: CHRY Babies is an artist (Deezer)');
    expect(n.rows.find(r => r.raw.startsWith('VIBE')).note).toMatch(/^VIBE 105: not found as an artist/);
    expect(radio.names({ kind: 'waiting' }).rows).toEqual([expect.objectContaining({ raw: 'CHRY Juniors - Wave', note: expect.stringMatching(/waits until it has come round 2 times on 2 days \(1 play on 1 day so far\)/) })]);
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
