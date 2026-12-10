// Writers (user, 2026-12-05): every blog post Radar reads, kept with its text; each headline read once (not again every
// scan); with an AI, each post read once for all the records in it (names copied from the post only); the page.
import { test, expect } from '@playwright/test';
import { createServer as netServer } from 'node:net';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const freePort = () => new Promise(r => { const s = netServer().listen(0, () => { const p = s.address().port; s.close(() => r(p)); }); });
const item = (title, html, link) => `<item><title><![CDATA[${title}]]></title><link>${link}</link><pubDate>Fri, 04 Dec 2026 12:00:00 GMT</pubDate><content:encoded><![CDATA[${html}]]></content:encoded></item>`;
const feed = items => `<?xml version="1.0"?><rss version="2.0"><channel><title>x</title>${items.join('')}</channel></rss>`;
const env0 = { ...process.env };
let dir;
test.afterAll(() => { process.env = env0; dir && rmSync(dir, { recursive: true, force: true }); });

test('posts are kept, headlines read once, the AI finds every record in a post (only names in it), and the page shows them', async ({ page }) => {
  dir = mkdtempSync(join(tmpdir(), 'cadence-writers-'));
  Object.assign(process.env, { DATA_DIR: dir, RADAR_DATA: join(dir, 'radar'), RADAR_DB: join(dir, 'cadence.db') });
  delete process.env.ANTHROPIC_API_KEY; delete process.env.OLLAMA_URL;
  // fresh copies: another test in this worker may have opened the store on its own database
  const store = await import('../server/services/radar/lib/store.mjs?writers'), S = await import('../server/services/radar/lib/sources.mjs?writers');
  const feeds = { 'stg.example': feed([
    item('Glass Lantern - "Low Light"', '<p>Glass Lantern made a quiet song.</p><p>Also this week: Mira Vale\'s <em>Low Tide</em>, and an old one from Fog Lake, "Rattlesnake".</p><p>It reminds me of Radiohead.</p>', 'https://stg.example/1'),
    item('Some thoughts on winter', '<p>No music here, just snow.</p>', 'https://stg.example/2'),
  ]) };
  const real = globalThis.fetch;
  globalThis.fetch = async (u, o) => {
    const url = new URL(String(u));
    return feeds[url.host] ? new Response(feeds[url.host], { headers: { 'content-type': 'application/rss+xml' } }) : new Response('no', { status: 404 });
  };
  try {
    const blogs = [{ name: 'Said the Gramophone', url: 'https://stg.example/feed' }];
    const run = () => S.runSources({ blogs }, { store, only: ['blogs'], state: { picks: [], feedback: {} }, log: () => {} });
    await run();
    let w = store.writers();
    expect(w.feeds).toEqual([expect.objectContaining({ feed: 'Said the Gramophone', posts: 2 })]);
    expect(w.posts.map(p => [p.title, p.releases])).toEqual([['Glass Lantern - "Low Light"', [{ artist: 'Glass Lantern', title: 'Low Light', type: 'track' }]]]);   // the rules: the headline's record
    expect(store.postHeads(['https://stg.example/1', 'https://stg.example/2', 'https://stg.example/3'])).toEqual(new Map([['https://stg.example/1', expect.objectContaining({ artist: 'Glass Lantern' })], ['https://stg.example/2', null]]));
    await run();   // a second scan: the same posts aren't read again, and still count for Radar
    expect(store.signals({ source: 'blogs' }).find(s => s.artist === 'Glass Lantern')).toMatchObject({ seen: 2 });

  } finally { globalThis.fetch = real; }

  // the AI reads each post once (the background job, run from Background work)
  let asked = 0;
  const ollama = createServer((req, res) => { let b = ''; req.on('data', c => b += c); req.on('end', () => { asked++;
    // two real records, one name that isn't in the post (dropped), a title that isn't (kept without it)
    res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ message: { content: JSON.stringify([{ artist: 'Glass Lantern', title: 'Low Light', type: 'track' }, { artist: 'Mira Vale', title: 'Low Tide', type: 'album' },
      { artist: 'Fog Lake', title: 'Rattlesnake (Remastered 2019)', type: 'track' }, { artist: 'Made Up Band', title: 'Nope', type: 'album' }]) }, prompt_eval_count: 300, eval_count: 40 })); }); });
  await new Promise(r => ollama.listen(0, '127.0.0.1', r));
  const PORT = await freePort(), B = `http://localhost:${PORT}`;
  const server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server.js'], { env: { ...env0, PORT: String(PORT), DATA_DIR: dir, TLS_DIR: join(dir, 'tls'), OLLAMA_URL: `http://127.0.0.1:${ollama.address().port}`, WRITERS_DELAY: '600000' }, stdio: 'ignore' });
  try {
    for (let i = 0; i < 150; i++) { try { if ((await fetch(B + '/api/health')).ok) break; } catch {} await new Promise(r => setTimeout(r, 100)); }
    const run = async () => {
      const j = async () => ((await (await fetch(B + '/api/radar/jobs')).json()).find(x => x.name === 'writer-picks') || {});
      await expect.poll(async () => (await j()).name, { timeout: 15000 }).toBe('writer-picks');
      const before = (await j()).runs || 0;
      await fetch(B + '/api/radar/jobs/writer-picks', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'run' }) });
      await expect.poll(async () => { const x = await j(); return (x.runs || 0) > before && x.state !== 'running'; }, { timeout: 20000 }).toBe(true);
      return (await j()).last || {};
    };
    expect((await run()).note).toBe('1 posts read, 3 records found');   // the snowy post is too short to read
    expect(asked).toBe(1);
    const w = await (await fetch(B + '/api/radar/writers')).json();
    expect(w.posts[0].releases).toEqual([{ artist: 'Glass Lantern', title: 'Low Light', type: 'track' }, { artist: 'Mira Vale', title: 'Low Tide', type: 'album' }, { artist: 'Fog Lake', title: null, type: 'track' }]);
    expect((await run()).note).toBe('nothing new to read'); expect(asked).toBe(1);
    expect((await (await fetch(B + '/api/radar/ai-usage')).json()).today).toEqual([expect.objectContaining({ job: 'writer-picks', tin: 300, tout: 40 })]);
    // the question and answer are logged, with what was kept
    const lg = await (await fetch(B + '/api/radar/ai-log?job=writer-picks')).json();
    expect(lg).toHaveLength(1);
    expect(lg[0].prompt).toContain('Mira Vale'); expect(lg[0].answer).toContain('Made Up Band');
    expect(lg[0].kept).toBe('Glass Lantern / Low Light (track)\nMira Vale / Low Tide (album)\nFog Lake (track)');


    // Background work: open the job in AI use and read the question
    await page.goto(B + '/#view-jobs');
    await page.locator('[data-jt="ai"]').click();   // its own tab (2026-12-09)
    await page.locator('[data-aulog="writer-picks"]').click();
    await page.locator('.jb-ai-q summary').first().click();
    await expect(page.locator('.jb-ai-q pre').first()).toContainText('Mira Vale / Low Tide (album)');

    // the page
    await page.goto(B + '/#view-writers');
    const post = page.locator('.wr-p').first();
    await expect(post.locator('.wr-h a')).toHaveAttribute('href', 'https://stg.example/1');
    await expect(post.locator('.wr-feed')).toHaveText('Said the Gramophone');
    await expect(post.locator('.wr-r')).toHaveCount(3);
    await expect(post.locator('.wr-r').nth(1)).toContainText('Mira Vale');
    await expect(post.locator('.wr-r').nth(1)).toContainText('Low Tide');
    await expect(page.locator('.wr-feeds .kx-chip')).toHaveText(['All writers', 'Said the Gramophone']);
    // a post that is a year-end list Stereo read in full (2026-12-10): the whole list, in its order
    const { DatabaseSync } = await import('node:sqlite'), y = new DatabaseSync(join(dir, 'yearlists.db'));
    y.exec(`CREATE TABLE IF NOT EXISTS yl_sites (id TEXT PRIMARY KEY, name TEXT NOT NULL, start TEXT NOT NULL, mine INTEGER NOT NULL DEFAULT 0, off INTEGER NOT NULL DEFAULT 0, last INTEGER, note TEXT);
      CREATE TABLE IF NOT EXISTS yl_pages (url TEXT PRIMARY KEY, site TEXT NOT NULL, year INTEGER NOT NULL, title TEXT, kind TEXT, status TEXT NOT NULL DEFAULT 'todo', how TEXT, entries INTEGER, ranked INTEGER, dropped INTEGER, found INTEGER, read_at INTEGER, note TEXT);
      CREATE TABLE IF NOT EXISTS yl_entries (url TEXT NOT NULL, n INTEGER NOT NULL, pos INTEGER, artist TEXT NOT NULL, title TEXT NOT NULL, extra TEXT, kind TEXT, ak TEXT, k TEXT, PRIMARY KEY (url, n)) WITHOUT ROWID;`);
    y.prepare("INSERT INTO yl_pages (url, site, year, title, kind, status) VALUES ('https://www.stg.example/1/lists/year-in-review', 'stg.example', 2026, 'The 3 Best Records Of 2026', 'albums', 'read')").run();
    const ye = y.prepare("INSERT INTO yl_entries (url, n, pos, artist, title, kind) VALUES ('https://www.stg.example/1/lists/year-in-review', ?, ?, ?, ?, 'albums')");
    ye.run(1, 3, 'Mira Vale', 'Low Tide'); ye.run(2, 2, 'Fog Lake', 'Tiny Burials'); ye.run(3, 1, 'Glass Lantern', 'Night Swim'); y.close();
    const wl = (await (await fetch(B + '/api/radar/writers')).json()).posts[0];
    expect(wl.list).toMatchObject({ n: 3, ranked: true });
    expect(wl.releases.map(r => [r.pos, r.artist, r.title])).toEqual([[1, 'Glass Lantern', 'Night Swim'], [2, 'Fog Lake', 'Tiny Burials'], [3, 'Mira Vale', 'Low Tide']]);
  } finally { server.kill(); ollama.close(); }
});
