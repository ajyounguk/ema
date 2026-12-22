// The demo (npm run demo): the seed runs, its pictures exist and are credited, and a second run leaves the data alone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb, closeDb } from '../src/db.js';
import { createCore } from '../src/core.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const BASE = 'http://ema-demo.invalid';

test('the demo seed makes its boards, with pictures that exist, and skips a database that has boards', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ema-demo-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  const seed = () => spawnSync(process.execPath, ['scripts/demo-seed.js', dir], { cwd: root, env: { ...process.env, EMA_DEMO_URL: BASE }, encoding: 'utf8' });
  const look = () => {
    const db = openDb(path.join(dir, 'ema.db'));
    try {
      const core = createCore({ db });
      return { setUp: core.loginState().setUp, boards: core.listBoards('ui'), exports: core.listBoards('ui').map((b) => core.exportBoard('ui', b.id, { cards: true })) };
    } finally { closeDb(db); }
  };

  const first = seed();
  assert.equal(first.status, 0, first.stderr);
  const { setUp, boards, exports } = look();
  assert.ok(setUp, 'the demo login works straight away');
  assert.deepEqual(boards.map((b) => b.name), ['Trip planning', 'Issues: web app', 'Tasks', 'Monitoring findings', 'Presents']);
  assert.ok(boards.every((b) => b.cards > 0), 'no empty boards');

  const used = new Set([...JSON.stringify(exports).matchAll(/http:\/\/ema-demo\.invalid\/demo\/([\w-]+\.jpg)/g)].map((m) => m[1]));
  const files = fs.readdirSync(path.join(root, 'public/demo')).filter((f) => f.endsWith('.jpg'));
  assert.deepEqual([...used].sort(), files.sort(), 'every picture is there, and none is left over');
  const credits = fs.readFileSync(path.join(root, 'public/demo/CREDITS.md'), 'utf8');
  for (const f of files) assert.ok(credits.includes(`| ${f} |`), `${f} is credited`);

  const second = seed();
  assert.equal(second.status, 0, second.stderr);
  assert.match(second.stdout, /already has boards/);
  assert.deepEqual(look().boards, boards);
});
