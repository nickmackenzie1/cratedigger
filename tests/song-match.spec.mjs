// Song matching, second try (user, 2026-12-04): when the spelling rules miss but the artist is there, the AI is asked
// once in the background, and may only pick one of the titles that are really there.
import { test, expect } from '@playwright/test';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('a chart song spelled differently is asked about once, matched to a real title, and kept', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cadence-sm-')), env = { ...process.env };
  let calls = 0;
  const srv = createServer((req, res) => { let b = ''; req.on('data', c => b += c); req.on('end', () => { calls++;
    const qs = JSON.parse(b).messages[0].content.split('\n').filter(l => /^\d+\. artist/.test(l)).map(l => +l.split('.')[0]);
    // the first question: title 0 (best peak first); the second: a pick that isn't on the list (thrown away, so "none")
    res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ message: { content: JSON.stringify(qs.map(i => ({ i, pick: i === 0 ? 0 : 9 }))) } })); }); });
  await new Promise(r => srv.listen(0, r));
  try {
    Object.assign(process.env, { DATA_DIR: dir, OLLAMA_URL: `http://127.0.0.1:${srv.address().port}` }); delete process.env.ANTHROPIC_API_KEY;
    const req = createRequire(import.meta.url);
    for (const k of Object.keys(req.cache)) if (/[\\/]server[\\/]/.test(k)) delete req.cache[k];   // another test in this worker may have loaded them with its own data folder
    const charts = req('../server/services/charts.js'), SM = req('../server/lib/song-match.js'), SK = req('../server/lib/songkey.js');
    charts.status();   // makes the tables
    const { DatabaseSync } = await import('node:sqlite'), d = new DatabaseSync(join(dir, 'charts.db'));
    const put = d.prepare("INSERT INTO ch_songs (chart, k, ak, title, artist, peak, weeks) VALUES ('hot100', ?, ?, ?, 'Glass Lantern', ?, 4)");
    put.run(SK.songKey('Glass Lantern', 'Other Song'), SK.artistKey('Glass Lantern'), 'Other Song', 40);
    put.run(SK.songKey('Glass Lantern', 'Low Light'), SK.artistKey('Glass Lantern'), 'Low Light', 12);
    expect(charts.song('Glass Lantern', 'Low Light')).toMatchObject({ peak: 12 });                    // the rules match: nothing asked
    expect(charts.song('Glass Lantern', 'Low Light (Theme from Night Drive)')).toBe(null);           // a miss: put aside, the page doesn't wait
    expect(charts.song('Glass Lantern', 'Totally Different')).toBe(null);
    expect(charts.song('Nobody Charted', 'Anything')).toBe(null);                                   // artist not there: nothing to ask
    const r = await SM.step();
    expect(r.note).toBe('2 asked, 1 matched'); expect(calls).toBe(1);
    expect(charts.song('Glass Lantern', 'Low Light (Theme from Night Drive)')).toMatchObject({ peak: 12, title: 'Low Light' });   // the chart's own words
    expect(charts.song('Glass Lantern', 'Totally Different')).toBe(null);
    expect(charts.peaks([{ artist: 'Glass Lantern', title: 'Low Light (Theme from Night Drive)' }])).toEqual({ 'glass lantern|low light (theme from night drive)': { peak: 12, peakWeek: null, weeks: 4 } });
    expect((await SM.step()).note).toBe('nothing to ask'); expect(calls).toBe(1);   // kept: never asked twice
    // songs already played: the sweep puts them aside too (only artists that charted)
    const k = new DatabaseSync(join(dir, 'kexp.db'));
    k.exec('CREATE TABLE kexp_songs (k TEXT PRIMARY KEY, artist TEXT, song TEXT, plays INTEGER NOT NULL, first_at INTEGER, last_at INTEGER)');
    k.prepare('INSERT INTO kexp_songs VALUES (?, ?, ?, ?, 0, 0)').run('a', 'Glass Lantern', 'Low Light - Single Edit Remix', 9);
    k.prepare('INSERT INTO kexp_songs VALUES (?, ?, ?, ?, 0, 0)').run('b', 'Never Charted', 'Song', 50); k.close();
    expect(charts.sweepStep().note).toBe('1 songs checked, all caught up');
    expect(SM.get('hot100', SK.songKey('Glass Lantern', 'Low Light - Single Edit Remix'))).toBe(null);   // waiting for its answer
  } finally { process.env = env; srv.close(); rmSync(dir, { recursive: true, force: true }); }
});
