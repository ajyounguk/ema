// Seeds a demo database with the example board shapes (made-up, generic). Skips a database that already has boards.
// Usage: node scripts/demo-seed.js <data dir>   (npm run demo does this, then starts the server on it)
import path from 'node:path';
import { openDb, closeDb } from '../src/db.js';
import { createCore } from '../src/core.js';

const dir = process.argv[2] || 'demo-data';
const db = openDb(path.join(dir, 'ema.db'));
const core = createCore({ db });

if (core.listBoards('demo-seed', { archived: true }).length) {
  console.log(`demo-seed: ${dir} already has boards, leaving it alone`);
} else {
  core.createBoard('demo-seed', {
    name: 'Films & TV to watch',
    purpose: 'Films and series we might watch. Suggestions come in from chats; we move them along as we watch.',
    rules: 'One card per title. Say why in one line. Nothing already in Watched or Not for us.',
    columns: ['Suggested', 'Want to watch', 'Watching', 'Watched', 'Not for us'],
  });
  core.createBoard('demo-seed', {
    name: 'Tasks',
    purpose: 'Jobs around the house.',
    columns: ['To do', 'This week', 'Doing', 'Done'],
  });
  core.createBoard('demo-seed', {
    name: 'Monitoring findings',
    purpose: 'Things the monitoring jobs found that need a human look. One card per finding id.',
    rules: 'External id = the finding id. Re-send to update, never a second card.',
    columns: ['New', 'Looking at it', 'Waiting', 'Resolved', "Won't fix"],
    rows: ['Warnings', 'Info', 'Recommendations'],
  });
  console.log(`demo-seed: 3 example boards created in ${dir}`);
}
closeDb(db);
