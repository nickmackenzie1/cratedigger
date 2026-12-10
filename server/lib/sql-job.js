'use strict';
// A one-off write job on its own thread (2026-12-01): rebuilding a summary table over a million rows would hold up the
// music side for seconds if run on the main thread. workerData: { file, sql: [statements] } → posts { ok } or { error }.
const { workerData, parentPort } = require('worker_threads');
const { DatabaseSync } = require('node:sqlite');
try {
  const db = new DatabaseSync(workerData.file);
  db.exec(`PRAGMA busy_timeout = ${Math.max(0, +workerData.busyMs || 30000)}`);
  for (const s of workerData.sql) db.exec(s);
  db.close(); parentPort.postMessage({ ok: true });
} catch (e) { parentPort.postMessage({ error: e.message }); }
