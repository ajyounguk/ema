// Removes a board's password, by id or name. Run it on the server, e.g. in the container:
//   docker exec ema node bin/clear-board-password.js "Presents"
import path from 'node:path';
import { openDb, closeDb } from '../src/db.js';
import { createCore } from '../src/core.js';

const key = process.argv[2];
if (!key) {
  console.error('usage: node bin/clear-board-password.js <board id or name> [data dir]');
  process.exit(2);
}
const dir = process.env.DATA_DIR || process.argv[3] || path.resolve('data');
const db = openDb(path.join(dir, 'ema.db'));
try {
  const b = createCore({ db }).clearBoardPassword(key);
  console.log(`ema: ${b.name} (board ${b.id}) has no password now`);
} catch (e) {
  console.error(`ema: ${e.message}`);
  process.exitCode = 1;
} finally {
  closeDb(db);
}
