'use strict';
// For Trends (2026-12-01): KEXP's plays per song, keyed with the shared song matcher, on a thread of its own. Only what
// the lists can use comes back (songs played at least twice, and anything that matches a charted song), so millions of
// plays never cross between threads. workerData: { file, since, charted: [keys] } → { rows } or { error }.
const { workerData, parentPort } = require('worker_threads');
const { DatabaseSync } = require('node:sqlite');
const SK = require('./songkey');
try {
  const db = new DatabaseSync(workerData.file, { readOnly: true });
  require('./sqlite-tune').tune(db, { cacheMB: 16, mmapMB: 128, busyMs: 10000 });
  const charted = new Set(workerData.charted || []), m = new Map();
  const st = db.prepare(`SELECT MIN(artist) AS a, MIN(song) AS s, COUNT(*) AS plays, MIN(airdate) AS first, MAX(airdate) AS last, SUM(airdate >= ?) AS recent
    FROM kexp_plays WHERE artist IS NOT NULL AND artist != '' AND song IS NOT NULL AND song != '' GROUP BY artist COLLATE NOCASE, song COLLATE NOCASE`);
  for (const r of st.iterate(workerData.since)) {
    const k = SK.songKey(r.a, r.s); if (!k || k.startsWith('|') || k.endsWith('|')) continue;
    const c = m.get(k);
    if (c) { c.plays += r.plays; c.first = Math.min(c.first, r.first); c.last = Math.max(c.last, r.last); c.recent += r.recent; }
    // a song played once is kept only when it's a chart song (most of KEXP's songs are played once: keeping them all
    // would hold hundreds of thousands in memory for nothing)
    else if (r.plays >= 2 || charted.has(k)) m.set(k, { k, a: r.a, s: r.s, plays: r.plays, first: r.first, last: r.last, recent: r.recent });
  }
  db.close();
  const rows = [...m.values()];
  parentPort.postMessage({ rows });
} catch (e) { parentPort.postMessage({ error: e.message }); }
