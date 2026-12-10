'use strict';
/* Keeping the write-ahead logs small (2026-12-02). On the NAS kexp.db's log had grown to about 1 GB: SQLite only folds
   the log back into the database when no reader is in the middle of something, and with long reads and constant
   writes that moment rarely came, so every read had more log to look through. Every few hours, in a quiet moment,
   each music database's log is folded in and cut back (on a thread of its own; if a reader is busy it simply tries
   again next time). journal_size_limit (lib/sqlite-tune.js) keeps it from growing back past 64 MB. */
const path = require('path');
const fs = require('fs');
const { DATA_DIR } = require('../config');
const sched = require('../lib/scheduler');
const FILES = ['kexp.db', 'stations.db', 'charts.db', 'pitchfork.db', 'cadence.db'];
const mb = f => { try { return fs.statSync(f + '-wal').size / 1048576; } catch { return 0; } };
function fold(file) {
  const { Worker } = require('worker_threads');
  return new Promise(ok => {
    const w = new Worker(path.join(__dirname, '..', 'lib', 'sql-job.js'), { workerData: { file, busyMs: 250, sql: ['PRAGMA journal_size_limit = 67108864', 'PRAGMA wal_checkpoint(PASSIVE)', 'PRAGMA wal_checkpoint(TRUNCATE)'] } });
    w.once('message', m => { w.terminate(); ok(!m.error); }); w.once('error', () => { w.terminate(); ok(false); });
  });
}
async function tidy() {
  const out = [];
  for (const name of FILES) {
    const f = path.join(DATA_DIR, name); if (!fs.existsSync(f)) continue;
    const before = mb(f); if (before < 64) continue;
    await fold(f); const after = mb(f);
    out.push(`${name} ${Math.round(before)} → ${Math.round(after)} MB`);
  }
  return out.length ? { note: 'Write-ahead logs: ' + out.join(', ') } : undefined;
}
sched.add('db-tidy', tidy, { label: 'Databases: keeping the write-ahead logs small', heavy: true, quiet: true, every: 3 * 3600e3, first: +process.env.DB_TIDY_DELAY || 30 * 60e3, retry: 3600e3 });
module.exports = { tidy };
