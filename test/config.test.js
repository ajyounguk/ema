import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { createCore } from '../src/core.js';

const fresh = () => createCore({ db: openDb(':memory:'), now: () => new Date('2026-12-18T10:00:00Z') });
const colNames = (b) => b.columns.map((c) => c.name);

test('columns: add, rename, reorder; a removed column with cards needs somewhere for them', () => {
  const core = fresh();
  let b = core.createBoard('ui', { name: 'Tasks', columns: ['To do', 'Done'] });
  b = core.addColumn('ui', b.id, { name: 'Doing', position: 1 });
  assert.deepEqual(colNames(b), ['To do', 'Doing', 'Done']);
  const [todo, doing, done] = b.columns;
  b = core.updateColumn('ui', b.id, doing.id, { name: 'In progress', position: 0 });
  assert.deepEqual(colNames(b), ['In progress', 'To do', 'Done']);
  assert.throws(() => core.addColumn('ui', b.id, { name: 'done' }), /already a column/);
  const card = core.createCard('ui', b.id, { title: 'Fix the gate', column: todo.id });
  assert.throws(() => core.removeColumn('ui', b.id, todo.id), (e) => /has 1 cards/.test(e.message) && e.cards === 1);
  b = core.removeColumn('ui', b.id, todo.id, { moveTo: done.id });
  assert.deepEqual(colNames(b), ['In progress', 'Done']);
  assert.equal(core.getCard('ui', card.id).columnId, done.id);
  b = core.removeColumn('ui', b.id, doing.id);
  assert.throws(() => core.removeColumn('ui', b.id, done.id), /at least one column/);
});

test('rows: the first row takes every card; removing the last row takes them out again', () => {
  const core = fresh();
  let b = core.createBoard('ui', { name: 'Tasks' });
  const card = core.createCard('ui', b.id, { title: 'Paint the shed' });
  assert.equal(card.rowId, null);
  b = core.addRow('ui', b.id, { name: 'Inside' });
  const inside = b.rows[0];
  assert.equal(core.getCard('ui', card.id).rowId, inside.id);
  b = core.addRow('ui', b.id, { name: 'Outside' });
  const outside = b.rows[1];
  assert.throws(() => core.removeRow('ui', b.id, inside.id), /say which row/);
  b = core.removeRow('ui', b.id, inside.id, { moveTo: outside.id });
  assert.equal(core.getCard('ui', card.id).rowId, outside.id);
  b = core.removeRow('ui', b.id, outside.id);
  assert.deepEqual(b.rows, []);
  assert.equal(core.getCard('ui', card.id).rowId, null);
  assert.throws(() => core.createCard('ui', b.id, { title: 'x', row: outside.id }), /no rows/);
});

test('fields: rename freely, type fixed, retire then delete with confirm', () => {
  const core = fresh();
  let b = core.createBoard('ui', { name: 'Films', fields: [{ name: 'Kind', type: 'select', options: ['Film', 'TV'] }] });
  const kind = b.fields[0];
  const card = core.createCard('ui', b.id, { title: 'Salt Road', fields: { Kind: 'Film' } });
  b = core.updateField('ui', b.id, kind.id, { name: 'Type', onFace: true });
  assert.equal(b.fields[0].name, 'Type');
  assert.equal(core.getCard('ui', card.id).fields[kind.id], 'Film', 'values follow the field id');
  assert.throws(() => core.updateField('ui', b.id, kind.id, { type: 'text' }), /type can't change/);
  assert.throws(() => core.deleteField('ui', b.id, kind.id, { confirm: true }), /retire the field first/);
  b = core.updateField('ui', b.id, kind.id, { retired: true });
  assert.throws(() => core.updateCard('ui', card.id, { version: 1, fields: { Type: 'TV' } }), /no field/);
  b = core.addField('ui', b.id, { name: 'Type', type: 'text' });
  assert.throws(() => core.updateField('ui', b.id, kind.id, { retired: false }), /already a field called Type/);
  assert.throws(() => core.deleteField('ui', b.id, kind.id), /confirm/);
  b = core.deleteField('ui', b.id, kind.id, { confirm: true });
  assert.deepEqual(b.fields.map((f) => f.name), ['Type']);
  assert.deepEqual(core.getCard('ui', card.id).fields, {});
  assert.throws(() => core.addField('ui', b.id, { name: 'Rating', type: 'stars' }), /type must be one of/);
  assert.throws(() => core.addField('ui', b.id, { name: 'Where', type: 'select', options: [] }), /at least one option/);
});

test('every config change is a version; rollback puts the setup back', () => {
  const core = fresh();
  let b = core.createBoard('ui', { name: 'Tasks', columns: ['To do', 'Done'], fields: [{ name: 'Due', type: 'date' }] });
  const v1 = b.configVersion;
  b = core.updateBoard('films', b.id, { name: 'House jobs', purpose: 'Around the house' });
  b = core.addColumn('ui', b.id, { name: 'Empty' });
  b = core.addColumn('ui', b.id, { name: 'Busy' });
  core.createCard('ui', b.id, { title: 'In busy', column: 'Busy' });
  b = core.addField('ui', b.id, { name: 'Effort', type: 'select', options: ['S', 'M', 'L'] });
  b = core.updateField('ui', b.id, b.fields[0].id, { name: 'Due by' });
  assert.equal(b.configVersion, v1 + 5);
  const history = core.listConfigVersions('ui', b.id);
  assert.equal(history[0].change.change, 'field.updated');
  assert.equal(history.at(-1).change.change, 'created');
  assert.equal(history.find((h) => h.change.change === 'board.updated').actor, 'films');

  const r = core.rollbackConfig('ui', b.id, v1);
  assert.equal(r.name, 'Tasks');
  assert.equal(r.purpose, '');
  assert.deepEqual(colNames(r), ['To do', 'Done', 'Busy'], 'Empty removed; Busy kept because it has a card');
  assert.deepEqual(r.kept, ['column Busy']);
  assert.deepEqual(r.fields.map((f) => [f.name, f.retired]), [['Due', false], ['Effort', true]]);
  assert.equal(core.listConfigVersions('ui', b.id)[0].change.change, 'rollback');
  assert.throws(() => core.rollbackConfig('ui', b.id, 999), (e) => e.code === 'not_found');
});

test('columns can be marked done, at creation or later, and rollback restores it', () => {
  const core = fresh();
  let b = core.createBoard('ui', { name: 'Films', columns: ['Suggested', { name: 'Watched', done: true }] });
  assert.deepEqual(b.columns.map((c) => c.done), [false, true]);
  const v = b.configVersion;
  b = core.updateColumn('ui', b.id, b.columns[0].id, { done: true });
  assert.equal(b.columns[0].done, true);
  b = core.addColumn('ui', b.id, { name: 'Not for us', done: true });
  assert.equal(b.columns[2].done, true);
  b = core.rollbackConfig('ui', b.id, v);
  assert.deepEqual(b.columns.map((c) => [c.name, c.done]), [['Suggested', false], ['Watched', true]]);
});

test('archive, restore and delete a board', () => {
  const core = fresh();
  const b = core.createBoard('ui', { name: 'Presents' });
  core.createCard('ui', b.id, { title: 'Socks' });
  core.archiveBoard('ui', b.id);
  assert.deepEqual(core.listBoards('ui').map((x) => x.name), []);
  assert.deepEqual(core.listBoards('ui', { archived: true }).map((x) => x.name), ['Presents']);
  assert.throws(() => core.createCard('ui', b.id, { title: 'Hat' }), /archived/);
  core.restoreBoard('ui', b.id);
  assert.throws(() => core.deleteBoard('ui', b.id), /confirm/);
  core.deleteBoard('ui', b.id, { confirm: true });
  assert.throws(() => core.getBoard('ui', b.id), (e) => e.code === 'not_found');
  assert.equal(core.getActivity('ui', { boardId: b.id })[0].detail.cards, 1);
});
