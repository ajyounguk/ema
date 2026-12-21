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
  assert.deepEqual(core.listBoards('ci-agent'), []);
});

test('createBoard stores the setup, snapshots the config and logs the actor', () => {
  const core = fresh();
  const b = core.createBoard('ci-agent', { name: ' Issues ', purpose: 'Bugs and features', stages: ['Backlog', 'Done'] });
  assert.equal(b.name, 'Issues');
  assert.deepEqual(b.stages.map((c) => c.name), ['Backlog', 'Done']);
  assert.deepEqual(b.lanes.map((x) => x.name), ['Main']); // every board has a lane
  const entry = core.getActivity('ui', { boardId: b.id }).find((a) => a.action === 'board.created');
  assert.equal(entry.actor, 'ci-agent');
  assert.equal(entry.action, 'board.created');
  assert.equal(entry.at, clock.toISOString());
  assert.deepEqual(entry.detail.stages, ['Backlog', 'Done']);
});

test('a board gets default stages, and may have lanes', () => {
  const core = fresh();
  assert.deepEqual(core.createBoard('ui', { name: 'Tasks' }).stages.map((c) => c.name), ['To do', 'Doing', 'Done']);
  const f = core.createBoard('ui', { name: 'Findings', lanes: ['Warnings', 'Info'] });
  assert.deepEqual(f.lanes.map((r) => r.name), ['Warnings', 'Info']);
  assert.deepEqual(core.listBoards('ui').map((x) => [x.name, x.cards]), [['Tasks', 0], ['Findings', 0]]);
});

test('createBoard validates its input', () => {
  const core = fresh();
  const invalid = (input, msg) => assert.throws(() => core.createBoard('ui', input), (e) => e.code === 'invalid' && msg.test(e.message));
  invalid({}, /Name is required/);
  invalid({ name: 'X', stages: [] }, /at least 1/);
  invalid({ name: 'X', stages: ['A', 'a'] }, /must be different/);
  invalid({ name: 'X', lanes: 'Warnings' }, /list of names/);
  invalid({ name: 'X'.repeat(81) }, /longer than 80/);
});

test('getBoard on a missing board is not_found', () => {
  assert.throws(() => fresh().getBoard('ui', 99), (e) => e.code === 'not_found');
});
