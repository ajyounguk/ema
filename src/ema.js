// A running Ema: its database, the core and the web app over it, and its backups. Restoring a backup puts another
// database under all of that while the server keeps listening, so the server talks to `handler`, never to one app.
import fs from 'node:fs';
import path from 'node:path';
import { openDb, closeDb } from './db.js';
import { createCore } from './core.js';
import { createApp, version } from './app.js';
import { createGuard } from './guard.js';
import { createBackups, KEEP_DAILY } from './backups.js';

const CHECK_MS = 10 * 60 * 1000; // how often to see whether the daily backup is due
const RETRY_MS = 60 * 60 * 1000; // after one failed

export function openEma({ dataDir, now = () => new Date(), newGuard = createGuard }) {
  const file = path.join(dataDir, 'ema.db');
  const files = createBackups({ dir: path.join(dataDir, 'backups'), version, now });
  let live; // { db, core, app }
  let failed = null; // the last daily backup, if it failed: { at, message }
  let timer;

  function start() {
    // An upgrade that changes the database takes a copy first. If it can't, it stops there, with nothing changed.
    const beforeUpgrade = (db) => {
      try { files.make(db, 'upgrade'); } catch (e) { throw new Error(`no upgrade without a backup first, and that failed: ${e.message}`); }
    };
    const db = openDb(file, { beforeUpgrade });
    try {
      const core = createCore({ db, now });
      core.sweepSessions(); // expired logins
      live?.app.endStreams(); // open boards were listening to the database this one replaces
      live = { db, core, app: createApp({ core, guard: newGuard(), backups }) }; // a new guard: boards lock again
    } catch (e) { closeDb(db); throw e; }
  }

  const clear = (f) => { for (const end of ['', '-wal', '-shm']) fs.rmSync(f + end, { force: true }); };
  // A copy of a backup, brought up to this version and ready to run.
  function prepare(source, madeAt) {
    const next = `${file}.restoring`;
    clear(next);
    try {
      fs.copyFileSync(source, next);
      const db = openDb(next);
      try {
        db.exec('DROP TABLE IF EXISTS backup_info');
        createCore({ db, now }).noteRestored(madeAt);
      } finally { closeDb(db); }
      return next;
    } catch (e) { clear(next); throw e; }
  }
  function swapIn(next) {
    for (const end of ['-wal', '-shm']) fs.rmSync(file + end, { force: true }); // the old database's, never the new one's
    fs.renameSync(next, file);
  }
  // Everything that can go wrong is tried before the running database is touched. It all happens in one go, with no
  // other request in between.
  function restore(source) {
    const { madeAt, lastChange } = files.inspect(source);
    const next = prepare(source, madeAt ?? lastChange);
    let safety = null;
    try { if (!live.core.isNew()) safety = files.make(live.db, 'restore'); } catch (e) { clear(next); throw e; }
    closeDb(live.db);
    let swapped = false;
    try {
      swapIn(next);
      swapped = true;
      start();
    } catch (e) {
      console.error('ema: the restore failed, going back to how things were:', e);
      if (swapped) { if (safety) swapIn(prepare(files.path(safety.name), safety.madeAt)); else clear(file); }
      start();
      throw e;
    }
  }

  // What the web layer can do with backups.
  const backups = {
    list: () => ({ backups: files.list(), failed, keepDaily: KEEP_DAILY }),
    make() { const b = files.make(live.db, 'manual'); failed = null; return b; },
    path: files.path,
    remove: files.remove,
    receive: files.receive,
    restore: (name) => restore(files.path(name)),
    restoreUpload(id) { const f = files.uploaded(id); restore(f); fs.rmSync(f, { force: true }); },
  };

  // Makes the daily backup if it's due. An Ema without boards has nothing to back up.
  function daily() {
    files.sweepUploads();
    if (!live.core.hasBoards() || !files.dailyDue()) return;
    if (failed && now() - new Date(failed.at) < RETRY_MS) return;
    try {
      files.make(live.db, 'daily');
      failed = null;
      files.prune();
    } catch (e) {
      failed = { at: now().toISOString(), message: e.message };
      console.error(`ema: the daily backup failed: ${e.message}`);
    }
  }

  start();
  return {
    handler: (req, res) => live.app(req, res),
    get core() { return live.core; },
    daily,
    startDaily() { daily(); timer = setInterval(daily, CHECK_MS); timer.unref(); },
    // Open boards hold a connection each: ended first, or the server would wait for them.
    endStreams() { live.app.endStreams(); },
    close() { clearInterval(timer); live.app.endStreams(); closeDb(live.db); },
  };
}
