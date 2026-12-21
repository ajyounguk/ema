import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb, closeDb, loadMigrations } from '../src/db.js';
import { createCore } from '../src/core.js';

test('upgrading a 0.10 database: a board without lanes gets "Main" holding its cards; ids, order and counters kept', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ema-test-')), 'ema.db');
  const old = openDb(file, { migrations: loadMigrations().filter((m) => m.id <= 11) });
  const at = new Date().toISOString();
  const board = (name) => Number(old.prepare('INSERT INTO board (name, created_at, updated_at) VALUES (?, ?, ?)').run(name, at, at).lastInsertRowid);
  const stage = (b, name, pos) => Number(old.prepare('INSERT INTO stage (board_id, name, position) VALUES (?, ?, ?)').run(b, name, pos).lastInsertRowid);
  const lane = (b, name, pos) => Number(old.prepare('INSERT INTO lane (board_id, name, position) VALUES (?, ?, ?)').run(b, name, pos).lastInsertRowid);
  const card = (b, s, l, title, pos, ext = null) => Number(old.prepare(`INSERT INTO card (board_id, stage_id, lane_id, position, title, external_id, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(b, s, l, pos, title, ext, at, at).lastInsertRowid);

  const plain = board('Plain'); // no lanes
  const todo = stage(plain, 'To do', 1);
  const done = stage(plain, 'Done', 2);
  card(plain, todo, null, 'B', 2);
  card(plain, todo, null, 'A', 1, 'ext-a');
  card(plain, done, null, 'C', 1);
  const gone = card(plain, done, null, 'Deleted later', 2);
  old.prepare('INSERT INTO comment (card_id, actor, body, created_at) VALUES (?, ?, ?, ?)').run(gone - 1, 'ui', 'hi', at);
  old.prepare('DELETE FROM card WHERE id = ?').run(gone); // the counter stays above it
  const laned = board('Laned');
  const s = stage(laned, 'Only', 1);
  const l2 = lane(laned, 'Second', 2);
  const l1 = lane(laned, 'First', 1);
  card(laned, s, l2, 'In second', 1);
  const seqBefore = old.prepare("SELECT seq FROM sqlite_sequence WHERE name = 'card'").get().seq;
  const cardsBefore = old.prepare('SELECT id, board_id, stage_id, position, title, external_id FROM card ORDER BY id').all();
  closeDb(old);

  const db = openDb(file);
  const core = createCore({ db });
  assert.equal(db.prepare("SELECT seq FROM sqlite_sequence WHERE name = 'card'").get().seq, seqBefore);
  assert.deepEqual(db.prepare('SELECT id, board_id, stage_id, position, title, external_id FROM card ORDER BY id').all(), cardsBefore);
  const p = core.getBoard('ui', plain);
  assert.deepEqual(p.lanes.map((x) => x.name), ['Main']);
  const view = core.boardView('ui', plain);
  assert.deepEqual(view.cells.map((c) => [c.stageId, c.laneId, c.cards.map((x) => x.title)]),
    [[todo, p.lanes[0].id, ['A', 'B']], [done, p.lanes[0].id, ['C']]]);
  assert.deepEqual(core.getBoard('ui', laned).lanes.map((x) => [x.id, x.name]), [[l1, 'First'], [l2, 'Second']]); // untouched
  assert.equal(db.prepare('SELECT COUNT(*) n FROM comment').get().n, 1);
  assert.throws(() => db.prepare('UPDATE card SET lane_id = NULL').run(), /NOT NULL/);
  assert.throws(() => db.prepare('INSERT INTO card (board_id, stage_id, lane_id, position, title, external_id, created_at, updated_at) VALUES (?, ?, ?, 9, ?, ?, ?, ?)')
    .run(plain, todo, p.lanes[0].id, 'dup', 'ext-a', at, at), /UNIQUE/); // the external id index came back
  const made = core.createCard('ui', plain, { title: 'New' });
  assert.ok(made.id > seqBefore, 'ids are never reused');
  const cols = db.prepare('SELECT name FROM pragma_table_info(?)').all('board').map((c) => c.name);
  assert.ok(!cols.includes('stage_label') && !cols.includes('lane_label'), 'the stage and lane labels are dropped');
  assert.equal(db.pragma('integrity_check', { simple: true }), 'ok');
  assert.equal(db.pragma('foreign_key_check').length, 0);
  closeDb(db);
});
