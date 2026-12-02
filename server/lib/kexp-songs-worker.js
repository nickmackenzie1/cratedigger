'use strict';
// For Trends (2026-12-01): KEXP's plays per song, keyed with the shared song matcher, on a thread of its own. Only what
// the lists can use comes back (songs played at least twice, and anything that matches a charted song), so millions of
// plays never cross between threads. workerData: { file, since, charted: [keys], summary } → { rows } or { error }.
// With summary (kexp_songs is built: the running totals in kexp-log.js), the totals come from that table and only the
// plays since `since` are read (through the airdate index), for the "recent" counts. Otherwise every play is grouped.
const { workerData, parentPort } = require('worker_threads');
const { DatabaseSync } = require('node:sqlite');
const SK = require('./songkey');
const good = k => k && !k.startsWith('|') && !k.endsWith('|');
try {
  const db = new DatabaseSync(workerData.file, { readOnly: true });
  require('./sqlite-tune').tune(db, { cacheMB: 16, mmapMB: 128, busyMs: 10000 });
  const charted = new Set(workerData.charted || []), m = new Map();
  if (workerData.summary) {
    const recent = new Map();
    for (const r of db.prepare(`SELECT artist, song FROM kexp_plays WHERE airdate >= ? AND artist IS NOT NULL AND artist != '' AND song IS NOT NULL AND song != ''`).iterate(workerData.since)) {
      const k = SK.songKey(r.artist, r.song); if (good(k)) recent.set(k, (recent.get(k) || 0) + 1);
    }
    for (const r of db.prepare('SELECT k, artist, song, plays, first_at, last_at FROM kexp_songs').iterate())
      if (r.plays >= 2 || charted.has(r.k)) m.set(r.k, { k: r.k, a: r.artist, s: r.song, plays: r.plays, first: r.first_at, last: r.last_at, recent: recent.get(r.k) || 0 });
  } else {
    const all = new Map();
    const st = db.prepare(`SELECT MIN(artist) AS a, MIN(song) AS s, COUNT(*) AS plays, MIN(airdate) AS first, MAX(airdate) AS last, SUM(airdate >= ?) AS recent
      FROM kexp_plays WHERE artist IS NOT NULL AND artist != '' AND song IS NOT NULL AND song != '' GROUP BY artist COLLATE NOCASE, song COLLATE NOCASE`);
    for (const r of st.iterate(workerData.since)) {
      const k = SK.songKey(r.a, r.s); if (!good(k)) continue;
      const c = all.get(k);
      if (c) { c.plays += r.plays; c.first = Math.min(c.first, r.first); c.last = Math.max(c.last, r.last); c.recent += r.recent; }
      else all.set(k, { k, a: r.a, s: r.s, plays: r.plays, first: r.first, last: r.last, recent: r.recent });
    }
    // a song played once is kept only when it's a chart song (most of KEXP's songs are played once)
    for (const [k, r] of all) if (r.plays >= 2 || charted.has(k)) m.set(k, r);
  }
  db.close();
  parentPort.postMessage({ rows: [...m.values()] });
} catch (e) { parentPort.postMessage({ error: e.message }); }
