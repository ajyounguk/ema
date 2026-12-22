import http from 'node:http';
import path from 'node:path';
import { openEma } from './ema.js';
import { version } from './app.js';

const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = process.env.DATA_DIR || process.argv[2] || path.resolve('data'); // argv: `npm run demo`

let ema;
try {
  ema = openEma({ dataDir: DATA_DIR });
} catch (e) {
  console.error(`ema: ${e.message}`); // e.g. a database from a newer version: say so, don't dump a stack
  process.exit(1);
}

const server = http.createServer(ema.handler).listen(PORT, () => {
  console.log(`ema ${version} listening on :${PORT} (data ${DATA_DIR}, tz ${process.env.TZ || 'system'})`);
  ema.startDaily();
});

// Close cleanly on docker stop: checkpoint the WAL so a copy of the data dir is complete.
for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, () => {
    const done = () => { ema.close(); process.exit(0); };
    server.close(done);
    ema.endStreams();
    setTimeout(done, 3000).unref();
  });
}
