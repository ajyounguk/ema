import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { createCore } from '../src/core.js';

let clock;
function setup() {
  clock = new Date('2026-12-18T10:00:00Z');
  const core = createCore({ db: openDb(':memory:'), now: () => clock });
  const board = core.createBoard('ui', {
    name: 'Findings',
    stages: ['New', 'Looking', 'Done'],
    lanes: ['Warnings', 'Info'],
    fields: [
      { name: 'Area', type: 'select', options: ['Storage', 'Network'], required: true },
      { name: 'Times seen', type: 'number' },
      { name: 'First seen', type: 'date' },
      { name: 'Report', type: 'link' },
      { name: 'Tags', type: 'multiselect', options: ['a', 'b'] },
      { name: 'Checked', type: 'checkbox' },
    ],
  });
  const col = Object.fromEntries(board.stages.map((c) => [c.name, c.id]));
  const row = Object.fromEntries(board.lanes.map((r) => [r.name, r.id]));
  const field = Object.fromEntries(board.fields.map((f) => [f.name, f.id]));
  return { core, board, col, row, field };
}
const titles = (core, boardId, colId, laneId) =>
  core.listCards('ui', boardId, { stage: colId, lane: laneId }).cards.map((c) => c.title);

test('a new card goes to the top of the first stage and first lane', () => {
  const { core, board, col, row, field } = setup();
  const a = core.createCard('ui', board.id, { title: 'A', fields: { Area: 'Storage' } });
  core.createCard('ui', board.id, { title: 'B', fields: { area: 'Network' } }); // names are case-insensitive
  assert.equal(a.stageId, col.New);
  assert.equal(a.laneId, row.Warnings);
  assert.deepEqual(a.fields, { [field.Area]: 'Storage' });
  assert.equal(a.version, 1);
  assert.deepEqual(titles(core, board.id, col.New, row.Warnings), ['B', 'A']);
});

test('field values are checked against their type', () => {
  const { core, board } = setup();
  const bad = (fields, msg) => assert.throws(() => core.createCard('ui', board.id, { title: 'X', fields: { Area: 'Storage', ...fields } }),
    (e) => e.code === 'invalid' && msg.test(e.message));
  bad({ Area: 'Kitchen' }, /must be one of Storage, Network/);
  bad({ 'Times seen': 'lots' }, /must be a number/);
  bad({ 'First seen': '2026-02-30' }, /not a real date/);
  bad({ 'First seen': '30/01/2026' }, /like 2026-12-18/);
  bad({ Report: 'ftp://x' }, /http/);
  bad({ Tags: ['a', 'z'] }, /"z" is not one of/);
  bad({ Checked: 'yes' }, /true or false/);
  bad({ Nope: 1 }, /no field "Nope"/);
  assert.throws(() => core.createCard('ui', board.id, { title: 'X' }), /Area is required/);
  const ok = core.createCard('ui', board.id, { title: 'X', fields: { Area: 'Network', 'Times seen': '3', 'First seen': '2026-12-01', Report: 'https://example.com/r', Tags: ['b', 'b'], Checked: true } });
  assert.deepEqual(Object.values(ok.fields), ['Network', 3, '2026-12-01', 'https://example.com/r', ['b'], true]);
});

test('updates need the current version; a stale one is a conflict', () => {
  const { core, board } = setup();
  const c = core.createCard('ui', board.id, { title: 'A', fields: { Area: 'Storage' } });
  assert.throws(() => core.updateCard('ui', c.id, { title: 'B' }), /version is required/);
  const v2 = core.updateCard('ui', c.id, { version: 1, title: 'B', fields: { 'Times seen': 2 } });
  assert.equal(v2.version, 2);
  assert.throws(() => core.updateCard('ci-agent', c.id, { version: 1, title: 'C' }), (e) => e.code === 'conflict' && e.current === 2);
  assert.throws(() => core.updateCard('ui', c.id, { version: 2, fields: { Area: null } }), /Area is required/);
  const log = core.getCard('ui', c.id).history;
  assert.deepEqual(log[0].detail.changed, ['title', 'Times seen']);
});

test('an existing client card id updates that card instead of adding one', () => {
  const { core, board, col } = setup();
  const first = core.createCard('monitoring', board.id, { title: 'Disk 4 sectors', clientCardId: 'STO-1', fields: { Area: 'Storage', 'Times seen': 1 } });
  const again = core.createCard('monitoring', board.id, { title: 'Disk 4 sectors', clientCardId: 'STO-1', fields: { 'Times seen': 2 }, stage: 'Looking' });
  assert.equal(again.id, first.id);
  assert.equal(again.upserted, true);
  assert.equal(again.stageId, col.Looking);
  assert.equal(core.listCards('ui', board.id).total, 1);
  const other = core.createCard('ui', board.id, { title: 'Other', fields: { Area: 'Storage' } });
  assert.throws(() => core.updateCard('ui', other.id, { version: 1, clientCardId: 'STO-1' }), (e) => e.code === 'conflict');
});

test('moving places the card at a slot and logs from → to', () => {
  const { core, board, col, row } = setup();
  const mk = (t) => core.createCard('ui', board.id, { title: t, fields: { Area: 'Storage' }, stage: col.Looking, lane: row.Info });
  mk('C'); mk('B'); mk('A'); // top-first: A B C
  const x = core.createCard('ui', board.id, { title: 'X', fields: { Area: 'Storage' } });
  core.moveCard('ui', x.id, { stage: col.Looking, lane: row.Info, index: 2 });
  assert.deepEqual(titles(core, board.id, col.Looking, row.Info), ['A', 'B', 'X', 'C']);
  core.moveCard('ui', x.id, { index: 0 }); // same cell, new slot
  assert.deepEqual(titles(core, board.id, col.Looking, row.Info), ['X', 'A', 'B', 'C']);
  core.moveCard('ui', x.id, { index: 99 });
  assert.deepEqual(titles(core, board.id, col.Looking, row.Info), ['A', 'B', 'C', 'X']);
  const moved = core.getCard('ui', x.id).history.find((a) => a.action === 'card.moved');
  assert.deepEqual(moved.detail.from, { stage: 'New', lane: 'Warnings' });
  assert.deepEqual(moved.detail.to, { stage: 'Looking', lane: 'Info' });
  assert.throws(() => core.moveCard('ui', x.id, { version: 1, index: 0 }), (e) => e.code === 'conflict');
});

test('many moves into the same gap keep the order (cell renumbering)', () => {
  const { core, board, col, row } = setup();
  const a = core.createCard('ui', board.id, { title: 'A', fields: { Area: 'Storage' } });
  core.createCard('ui', board.id, { title: 'B', fields: { Area: 'Storage' } });
  for (let i = 0; i < 60; i++) {
    const c = core.createCard('ui', board.id, { title: `n${i}`, fields: { Area: 'Storage' }, stage: col.Done });
    core.moveCard('ui', c.id, { stage: col.New, lane: row.Warnings, index: 1 });
  }
  const list = core.listCards('ui', board.id, { stage: col.New, limit: 200 }).cards.map((c) => c.title);
  assert.equal(list[0], 'B');
  assert.equal(list[1], 'n59');
  assert.equal(list.at(-1), 'A');
  assert.equal(new Set(list).size, 62);
  assert.ok(a);
});

test('archive, restore, archive older than N days, and the archive search', () => {
  const { core, board, col } = setup();
  const old = core.createCard('ui', board.id, { title: 'Old finding', fields: { Area: 'Storage' }, stage: col.Done });
  clock = new Date('2026-12-28T10:00:00Z');
  core.createCard('ui', board.id, { title: 'Recent finding', fields: { Area: 'Storage' }, stage: col.Done });
  assert.deepEqual(core.archiveOlderThan('ui', board.id, col.Done, 7), { archived: 1 });
  assert.equal(core.getCard('ui', old.id).archived, true);
  assert.deepEqual(core.listCards('ui', board.id, { archived: true, text: 'old' }).cards.map((c) => c.title), ['Old finding']);
  assert.equal(core.listCards('ui', board.id, { archived: true, text: '%' }).total, 0, 'LIKE wildcards are escaped');
  assert.throws(() => core.moveCard('ui', old.id, { index: 0 }), /archived/);
  core.restoreCard('ui', old.id);
  assert.deepEqual(titles(core, board.id, col.Done), ['Old finding', 'Recent finding']);
  assert.equal(core.boardView('ui', board.id).archivedCards, 0);
});

test('comments are kept with their actor; delete needs confirm', () => {
  const { core, board } = setup();
  const c = core.createCard('ui', board.id, { title: 'A', fields: { Area: 'Storage' } });
  const after = core.commentCard('ci-agent', c.id, 'Seen again in run 812');
  assert.deepEqual(after.commentList.map((m) => [m.actor, m.body]), [['ci-agent', 'Seen again in run 812']]);
  assert.equal(after.comments, 1);
  assert.throws(() => core.deleteCard('ui', c.id), /confirm/);
  core.deleteCard('ui', c.id, { confirm: true });
  assert.throws(() => core.getCard('ui', c.id), (e) => e.code === 'not_found');
  assert.equal(core.getHistory('ui', { boardId: board.id })[0].action, 'card.deleted');
});

test('the board view gives each cell its first cards and its total', () => {
  const { core, board, col, row } = setup();
  for (let i = 0; i < 65; i++) core.createCard('ui', board.id, { title: `c${i}`, fields: { Area: 'Storage' } });
  core.createCard('ui', board.id, { title: 'info', fields: { Area: 'Storage' }, lane: row.Info });
  const { cells } = core.boardView('ui', board.id);
  const warn = cells.find((c) => c.stageId === col.New && c.laneId === row.Warnings);
  assert.equal(warn.total, 65);
  assert.equal(warn.cards.length, 60, 'whole rows at 1 to 5 cards per row');
  assert.equal(warn.cards[0].title, 'c64');
  const page2 = core.listCards('ui', board.id, { stage: col.New, lane: row.Warnings, offset: 60 });
  assert.deepEqual(page2.cards.map((c) => c.title), ['c4', 'c3', 'c2', 'c1', 'c0']);
});
