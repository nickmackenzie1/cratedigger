'use strict';
// One setup for every connection to cadence.db (2026-11-17, "anything else to support the database?"):
//   busy_timeout   wait for another connection's write instead of failing
//   synchronous    NORMAL: safe with WAL (a power cut can lose the last moment, never corrupt), far fewer disk syncs
//   cache_size     pages kept in memory per connection (negative = KB)
//   mmap_size      read through the OS file cache instead of copying pages (big win on a NAS disk)
//   temp_store     sorts and temporary indexes on disk (2026-12-02: in memory, a big sort over KEXP's history used
//                  so much of the NAS's 1.75 GB that the whole NAS stopped answering)
//   journal_size_limit  the write-ahead log shrinks back to 64 MB after a checkpoint (2026-12-02: kexp.db's had grown to ~1 GB)
//   optimize       refresh the planner's statistics where they're stale, sampling only (analysis_limit), so it
//                  keeps choosing the right index as tables grow; cheap, and again hourly from storage upkeep
// The TV box has memory to spare (user, 2026-12-10: "increase the memory limit, i have a lot"): every database's cache
// and memory-mapped reads are scaled up by SQLITE_MEM_X (4 by default; 1 gives the old Synology sizes), mmap at most 4 GB.
const MEM_X = Math.max(0.25, Math.min(16, +process.env.SQLITE_MEM_X || 4));
function tune(db, { cacheMB = 16, mmapMB = 256, busyMs = 5000 } = {}) {
  cacheMB = cacheMB * MEM_X; mmapMB = Math.min(4096, mmapMB * MEM_X);
  try { db.exec(`PRAGMA busy_timeout=${busyMs | 0}`); } catch {}
  for (const p of ['synchronous=NORMAL', `cache_size=${-Math.round(cacheMB * 1024)}`, `mmap_size=${Math.round(mmapMB * 1024 * 1024)}`, 'temp_store=FILE', 'analysis_limit=400', 'journal_size_limit=67108864', 'optimize=0x10002']) {
    try { db.exec(`PRAGMA ${p}`); } catch (e) { /* an older SQLite without one of these: carry on */ }
  }
  return db;
}
const optimize = db => { try { db.exec('PRAGMA analysis_limit=400; PRAGMA optimize'); } catch {} };
module.exports = { tune, optimize };
