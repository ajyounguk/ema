import path from 'node:path';
import { openDb, closeDb } from './db.js';
import { createCore } from './core.js';
import { createApp, version } from './app.js';

const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = process.env.DATA_DIR || process.argv[2] || path.resolve('data'); // argv: `npm run demo`

let db;
try {
  db = openDb(path.join(DATA_DIR, 'ema.db'));
} catch (e) {
  console.error(`ema: ${e.message}`); // e.g. a database from a newer version: say so, don't dump a stack
  process.exit(1);
}
const core = createCore({ db });
core.sweepSessions(); // expired logins
const app = createApp({ core });

const server = app.listen(PORT, () => {
  console.log(`ema ${version} listening on :${PORT} (data ${DATA_DIR}, tz ${process.env.TZ || 'system'})`);
});

// Close cleanly on docker stop: checkpoint the WAL so a copy of the data dir is complete.
for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, () => {
    const done = () => { closeDb(db); process.exit(0); };
    server.close(done);
    setTimeout(done, 3000).unref();
  });
}
