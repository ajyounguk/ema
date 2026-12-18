import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { createCore, CoreError } from '../src/core.js';

const clock = new Date('2026-12-18T10:00:00Z');
const fresh = () => createCore({ db: openDb(':memory:'), now: () => clock });

test('every call needs a valid actor', () => {
  const core = fresh();
  for (const actor of [undefined, '', 'UI', 'has space', 'x'.repeat(41)]) {
    assert.throws(() => core.listBoards(actor), (e) => e instanceof CoreError && e.code === 'invalid', String(actor));
  }
  assert.deepEqual(core.listBoards('ui'), []);
  assert.deepEqual(core.listBoards('films'), []);
});

test('createBoard stores the setup, snapshots the config and logs the actor', () => {
  const core = fresh();
  const b = core.createBoard('films', { name: ' Films ', purpose: 'Things to watch', columns: ['Suggested', 'Watched'] });
  assert.equal(b.name, 'Films');
  assert.deepEqual(b.columns.map((c) => c.name), ['Suggested', 'Watched']);
  assert.deepEqual(b.rows, []);
  const entry = core.getActivity('ui', { boardId: b.id }).find((a) => a.action === 'board.created');
  assert.equal(entry.actor, 'films');
  assert.equal(entry.action, 'board.created');
  assert.equal(entry.at, clock.toISOString());
  assert.deepEqual(entry.detail.columns, ['Suggested', 'Watched']);
});

test('a board gets default columns, and may have rows', () => {
  const core = fresh();
  assert.deepEqual(core.createBoard('ui', { name: 'Tasks' }).columns.map((c) => c.name), ['To do', 'Doing', 'Done']);
  const f = core.createBoard('ui', { name: 'Findings', rows: ['Warnings', 'Info'] });
  assert.deepEqual(f.rows.map((r) => r.name), ['Warnings', 'Info']);
  assert.deepEqual(core.listBoards('ui').map((x) => [x.name, x.cards]), [['Tasks', 0], ['Findings', 0]]);
});

test('createBoard validates its input', () => {
  const core = fresh();
  const invalid = (input, msg) => assert.throws(() => core.createBoard('ui', input), (e) => e.code === 'invalid' && msg.test(e.message));
  invalid({}, /Name is required/);
  invalid({ name: 'X', columns: [] }, /at least 1/);
  invalid({ name: 'X', columns: ['A', 'a'] }, /must be different/);
  invalid({ name: 'X', rows: 'Warnings' }, /list of names/);
  invalid({ name: 'X'.repeat(81) }, /longer than 80/);
});

test('getBoard on a missing board is not_found', () => {
  assert.throws(() => fresh().getBoard('ui', 99), (e) => e.code === 'not_found');
});
