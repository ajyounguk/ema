// Forgets the app login, so the next visit sets it up again (and every browser is logged out). Run it on the server,
// e.g. in the container: docker exec ema node bin/reset-login.js   MCP tokens and board passwords are untouched.
import path from 'node:path';
import { openDb, closeDb } from '../src/db.js';
import { createCore } from '../src/core.js';

const dir = process.env.DATA_DIR || process.argv[2] || path.resolve('data');
const db = openDb(path.join(dir, 'ema.db'));
const core = createCore({ db });
const was = core.loginState().login;
core.resetLogin();
console.log(was ? `ema: the login "${was}" is gone; the next visit sets up a new one` : 'ema: there was no login; the next visit sets one up');
closeDb(db);
