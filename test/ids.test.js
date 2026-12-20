import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb, closeDb, loadMigrations } from '../src/db.js';
import { createCore } from '../src/core.js';
import { legacy } from './legacy.js';

test('ids are never reused: a deleted board or card does not hand its id (or its history) on', () => {
  const core = createCore({ db: openDb(':memory:') });
  const a = core.createBoard('ui', { name: 'A' });
  core.deleteBoard('ui', a.id, { confirm: true });
  const b = core.createBoard('ui', { name: 'B' });
  assert.notEqual(b.id, a.id);
  assert.equal(core.listConfigVersions('ui', b.id).length, 1, "B's history is its own");

  const c1 = core.createCard('ui', b.id, { title: 'one' });
  core.deleteCard('ui', c1.id, { confirm: true });
  const c2 = core.createCard('ui', b.id, { title: 'two' });
  assert.notEqual(c2.id, c1.id);
  assert.deepEqual(core.getCard('ui', c2.id).activity.map((x) => x.action), ['card.created']);

  const stage = b.stages.at(-1);
  core.removeStage('ui', b.id, stage.id);
  const added = core.addStage('ui', b.id, { name: 'Later' }).stages.at(-1);
  assert.notEqual(added.id, stage.id);
});

test('migration 002 keeps the data of a 001 database and starts ids above everything already used', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ema-'));
  const file = path.join(dir, 'ema.db');
  const [m1] = loadMigrations();
  // a 0.2-era database: board 1 kept, board 2 deleted (only in the activity log), card 1 kept, card 2 deleted
  let db = openDb(file, { migrations: [m1] });
  const seed = legacy(db);
  const keep = seed.board({ name: 'Keep', rows: ['R'], fields: [{ name: 'F', type: 'text' }] });
  const gone = seed.board({ name: 'Gone' });
  const card = { id: seed.card(keep, { title: 'stays', fields: { F: 'x' } }) };
  const doomed = { id: seed.card(keep, { title: 'goes' }) };
  seed.comment(card.id, 'hello');
  seed.deleteCard(keep, doomed.id);
  seed.deleteBoard(gone);
  closeDb(db);

  db = openDb(file);
  const core = createCore({ db });
  assert.deepEqual(db.prepare('SELECT name FROM schema_migration ORDER BY id').all().map((r) => r.name), loadMigrations().map((m) => m.name));
  assert.equal(db.pragma('foreign_keys', { simple: true }), 1, 'foreign keys back on');
  assert.deepEqual(db.pragma('foreign_key_check'), []);
  const got = core.getCard('ui', card.id);
  assert.equal(got.title, 'stays');
  assert.equal(got.commentList.length, 1);
  assert.deepEqual(core.listBoards('ui').map((b) => b.name), ['Keep']);
  assert.ok(core.createBoard('ui', { name: 'New' }).id > gone.id, 'above the deleted board');
  assert.ok(core.createCard('ui', keep.id, { title: 'new' }).id > doomed.id, 'above the deleted card');

  // deleting a board still cascades after the rebuild
  core.deleteBoard('ui', keep.id, { confirm: true });
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM stage WHERE board_id = ?').get(keep.id).n, 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM comment').get().n, 0);
  closeDb(db);
  fs.rmSync(dir, { recursive: true, force: true });
});
