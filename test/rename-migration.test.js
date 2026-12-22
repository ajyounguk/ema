import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb, closeDb, loadMigrations } from '../src/db.js';
import { createCore } from '../src/core.js';

test('upgrading a 0.13 database: columns, types, access and history words are renamed, and every value and id is kept', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ema-test-')), 'ema.db');
  const old = openDb(file, { migrations: loadMigrations().filter((m) => m.id === 12) });
  const at = '2026-12-20T10:00:00.000Z';
  const add = (sql, ...v) => Number(old.prepare(sql).run(...v).lastInsertRowid);
  const b = add('INSERT INTO board (name, created_at, updated_at) VALUES (?, ?, ?)', 'Issues', at, at);
  const open = add('INSERT INTO stage (board_id, name, position, done, colour) VALUES (?, ?, 1, 0, 3)', b, 'Open');
  const done = add('INSERT INTO stage (board_id, name, position, done) VALUES (?, ?, 2, 1)', b, 'Done');
  const lane = add('INSERT INTO lane (board_id, name, position) VALUES (?, ?, 1)', b, 'Main');
  const link = add('INSERT INTO field (board_id, name, type, on_face, position) VALUES (?, ?, ?, 1, 1)', b, 'PR', 'url');
  const note = add('INSERT INTO field (board_id, name, type, on_face, position) VALUES (?, ?, ?, 0, 2)', b, 'Note', 'text');
  const steps = add('INSERT INTO field (board_id, name, type, position) VALUES (?, ?, ?, 3)', b, 'Steps', 'checklist');
  const fields = { [link]: 'https://git.example.com/1', [note]: 'the "external id" on face', [steps]: [{ text: 'One', done: true }] };
  const card = add(`INSERT INTO card (board_id, stage_id, lane_id, position, title, fields, external_id, version, created_at, updated_at)
    VALUES (?, ?, ?, 1, ?, ?, ?, 7, ?, ?)`, b, done, lane, 'First', JSON.stringify(fields), 'WEB-1', at, at);
  const token = (name, access, boards) => add('INSERT INTO token (name, hash, hint, access, boards, created_at) VALUES (?, ?, ?, ?, ?, ?)', name, `hash-${name}`, 'abcd', access, boards, at);
  const t = [token('setup', 'config', `[${b}]`), token('writer', 'write', null)];
  old.prepare('DELETE FROM token WHERE id = ?').run(token('gone', 'read', null)); // the id counter stays above it
  const log = (action, detail, cardId = null) => add('INSERT INTO activity (at, actor, board_id, card_id, action, detail, user_id) VALUES (?, ?, ?, ?, ?, ?, 1)', at, 'ui', b, cardId, action, detail && JSON.stringify(detail));
  log('card.updated', { title: 'The external id', changed: ['title', 'external id'], by: 'external id' }, card);
  log('card.updated', { title: 'First', changed: ['Note'], by: 'option change' }, card);
  log('board.config', { change: 'field.updated', name: 'PR', what: ['on face', 'required'] });
  log('board.config', { change: 'stage.updated', name: 'Done', what: ['marked done'] });
  log('board.config', { change: 'created' });
  log('board.archived', null);
  const seq = () => Object.fromEntries((db ?? old).prepare('SELECT name, seq FROM sqlite_sequence ORDER BY name').all().map((x) => [x.name, x.seq]));
  let db = null;
  const seqBefore = seq();
  closeDb(old);

  db = openDb(file);
  assert.deepEqual(seq(), seqBefore);
  const core = createCore({ db });
  const board = core.getBoard('ui', b);
  assert.deepEqual(board.stages.map((x) => [x.id, x.name, x.finished, x.colour]), [[open, 'Open', false, 3], [done, 'Done', true, null]]);
  assert.deepEqual(board.fields.map((f) => [f.id, f.name, f.type, f.onCard]), [[link, 'PR', 'link', true], [note, 'Note', 'text', false], [steps, 'Steps', 'checklist', false]]);
  const c = core.getCard('ui', card);
  assert.deepEqual([c.title, c.clientCardId, c.version, c.stageId, c.fields], ['First', 'WEB-1', 7, done, fields]);
  assert.equal(core.createCard('ui', b, { title: 'Again', clientCardId: 'WEB-1' }).id, card, 'still matched by the same id');
  assert.deepEqual(db.prepare('SELECT id, name, hash, access, boards FROM token ORDER BY id').all(),
    [{ id: t[0], name: 'setup', hash: 'hash-setup', access: 'settings', boards: `[${b}]` }, { id: t[1], name: 'writer', hash: 'hash-writer', access: 'write', boards: null }]);
  assert.deepEqual(core.getHistory('ui', { boardId: b }).slice(-6).reverse().map((h) => [h.action, h.detail]), [
    ['card.updated', { title: 'The external id', changed: ['title', "MCP client's id"], by: 're-sent' }],
    ['card.updated', { title: 'First', changed: ['Note'], by: 'option change' }],
    ['board.settings', { change: 'field.updated', name: 'PR', what: ['show on card', 'required'] }],
    ['board.settings', { change: 'stage.updated', name: 'Done', what: ['marked finished'] }],
    ['board.settings', { change: 'created' }],
    ['board.archived', null],
  ]);
  assert.throws(() => db.prepare("UPDATE token SET access = 'config'").run(), /CHECK/);
  assert.equal(db.pragma('integrity_check', { simple: true }), 'ok');
  assert.equal(db.pragma('foreign_key_check').length, 0);
  closeDb(db);
});
