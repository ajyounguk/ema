import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb, closeDb, loadMigrations } from '../src/db.js';
import { createCore } from '../src/core.js';

test('users: one default user owns every board and token; shares go with their board', () => {
  const db = openDb(':memory:');
  const core = createCore({ db });
  assert.deepEqual(db.prepare('SELECT id, name, login FROM user').all(), [{ id: 1, name: 'Owner', login: null }]);
  const b = core.createBoard('ui', { name: 'Tasks' });
  assert.equal(db.prepare('SELECT owner_id FROM board WHERE id = ?').get(b.id).owner_id, 1);
  const t = core.createToken('ui', { name: 'helper', access: 'read' });
  assert.equal(db.prepare('SELECT user_id FROM token WHERE id = ?').get(t.id).user_id, 1);

  // A second user (no UI for this yet): a share must name real users, and goes when its board is deleted.
  const other = Number(db.prepare("INSERT INTO user (name, created_at) VALUES ('Someone', '2026-12-19T10:00:00Z')").run().lastInsertRowid);
  assert.ok(other > 1);
  const share = db.prepare('INSERT INTO board_member (board_id, user_id, added_by, added_at) VALUES (?, ?, 1, ?)');
  share.run(b.id, other, '2026-12-19T10:00:00Z');
  assert.throws(() => share.run(b.id, 999, '2026-12-19T10:00:00Z'), /FOREIGN KEY/);
  assert.throws(() => share.run(b.id, other, '2026-12-19T10:00:00Z'), /UNIQUE|PRIMARY KEY/, 'shared once per user');
  assert.throws(() => db.prepare('UPDATE board SET owner_id = 999 WHERE id = ?').run(b.id), /FOREIGN KEY/);
  core.deleteBoard('ui', b.id, { confirm: true });
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM board_member').get().n, 0);

  // A card's activity is read through its own index, not by scanning the log.
  const plan = db.prepare('EXPLAIN QUERY PLAN SELECT id FROM activity WHERE card_id = ? ORDER BY id DESC LIMIT 50').all(1);
  assert.match(plan.map((p) => p.detail).join(' '), /activity_card/);
  closeDb(db);
});

test('migration 004 gives the boards and tokens of a 0.3 database to the default user', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ema-'));
  const file = path.join(dir, 'ema.db');
  let db = openDb(file, { migrations: loadMigrations().slice(0, 3) });
  let core = createCore({ db });
  const b = core.createBoard('ui', { name: 'Films' });
  const t = core.createToken('ui', { name: 'films', access: 'write', boards: [b.id] });
  closeDb(db);

  db = openDb(file);
  core = createCore({ db });
  assert.deepEqual(db.pragma('foreign_key_check'), []);
  assert.equal(db.prepare('SELECT owner_id FROM board WHERE id = ?').get(b.id).owner_id, 1);
  assert.equal(db.prepare('SELECT user_id FROM token WHERE id = ?').get(t.id).user_id, 1);
  assert.equal(core.authenticate(t.secret).name, 'films', 'the token still works');
  closeDb(db);
  fs.rmSync(dir, { recursive: true, force: true });
});
