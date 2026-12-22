// Runs once before the browser tests: makes their boards (boards.js) in a temporary database, which each test copies.
// Presents gets a password, for the tests that need a locked board.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb, closeDb } from '../src/db.js';
import { createCore } from '../src/core.js';
import { seedBoards } from './boards.js';

export const PICTURES = 'http://ema-demo.invalid'; // the boards' pictures: fixtures.js serves them from public/
export const LOGIN = { login: 'demo', password: 'password' };

export default function seed() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ema-e2e-'));
  const db = openDb(path.join(dir, 'ema.db'));
  const core = createCore({ db });
  core.setupLogin(LOGIN);
  seedBoards(core, (name) => `${PICTURES}/demo/${name}.jpg`);
  core.setBoardPassword('ui', core.listBoards('ui').find((b) => b.name === 'Presents').id, 'password');
  closeDb(db);
  process.env.EMA_E2E_SEED = dir; // handed to the test workers
  return () => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
