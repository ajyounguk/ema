import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { createCore } from '../src/core.js';

const fresh = () => createCore({ db: openDb(':memory:'), now: () => new Date('2026-12-18T10:00:00Z') });
const colNames = (b) => b.stages.map((c) => c.name);

test('stages: add, rename, reorder; a removed stage with cards needs somewhere for them', () => {
  const core = fresh();
  let b = core.createBoard('ui', { name: 'Tasks', stages: ['To do', 'Done'] });
  b = core.addStage('ui', b.id, { name: 'Doing', position: 1 });
  assert.deepEqual(colNames(b), ['To do', 'Doing', 'Done']);
  const [todo, doing, done] = b.stages;
  b = core.updateStage('ui', b.id, doing.id, { name: 'In progress', position: 0 });
  assert.deepEqual(colNames(b), ['In progress', 'To do', 'Done']);
  assert.throws(() => core.addStage('ui', b.id, { name: 'done' }), /already a stage/);
  const card = core.createCard('ui', b.id, { title: 'Fix the gate', stage: todo.id });
  assert.throws(() => core.removeStage('ui', b.id, todo.id), (e) => /has 1 cards/.test(e.message) && e.cards === 1);
  b = core.removeStage('ui', b.id, todo.id, { moveTo: done.id });
  assert.deepEqual(colNames(b), ['In progress', 'Done']);
  assert.equal(core.getCard('ui', card.id).stageId, done.id);
  b = core.removeStage('ui', b.id, doing.id);
  assert.throws(() => core.removeStage('ui', b.id, done.id), /at least one stage/);
});

test('lanes: every board has one ("Main" when given none); a new lane starts empty; the last one stays', () => {
  const core = fresh();
  let b = core.createBoard('ui', { name: 'Tasks' });
  assert.deepEqual(b.lanes.map((x) => x.name), ['Main']);
  const main = b.lanes[0];
  const card = core.createCard('ui', b.id, { title: 'Paint the shed' });
  assert.equal(card.laneId, main.id);
  b = core.addLane('ui', b.id, { name: 'Outside' });
  const outside = b.lanes[1];
  assert.equal(core.getCard('ui', card.id).laneId, main.id, 'a new lane starts empty');
  assert.equal(core.createCard('ui', b.id, { title: 'Mow', lane: 'Outside' }).laneId, outside.id);
  assert.throws(() => core.removeLane('ui', b.id, main.id), /say which lane/);
  b = core.removeLane('ui', b.id, main.id, { moveTo: outside.id });
  assert.equal(core.getCard('ui', card.id).laneId, outside.id);
  assert.throws(() => core.removeLane('ui', b.id, outside.id), /only lane/);
  assert.throws(() => core.createCard('ui', b.id, { title: 'x', lane: main.id }), /not on this board/);
  assert.throws(() => core.listCards('ui', b.id, { lane: 'none' }), /no lane|not on this board|none/i);
  b = core.updateLane('ui', b.id, outside.id, { name: 'Jobs' });
  assert.deepEqual(b.lanes.map((x) => x.name), ['Jobs']);
});

test('fields: rename freely, type fixed, retire then delete with confirm', () => {
  const core = fresh();
  let b = core.createBoard('ui', { name: 'Trips', fields: [{ name: 'Kind', type: 'select', options: ['Stay', 'Food'] }] });
  const kind = b.fields[0];
  const card = core.createCard('ui', b.id, { title: 'Guesthouse in Alfama', fields: { Kind: 'Stay' } });
  b = core.updateField('ui', b.id, kind.id, { name: 'Type', showOn: ['large'] });
  assert.equal(b.fields[0].name, 'Type');
  assert.equal(core.getCard('ui', card.id).fields[kind.id], 'Stay', 'values follow the field id');
  assert.throws(() => core.updateField('ui', b.id, kind.id, { type: 'text' }), /type can't change/);
  assert.throws(() => core.deleteField('ui', b.id, kind.id, { confirm: true }), /retire the field first/);
  b = core.updateField('ui', b.id, kind.id, { retired: true });
  assert.throws(() => core.updateCard('ui', card.id, { version: 1, fields: { Type: 'Food' } }), /no field/);
  b = core.addField('ui', b.id, { name: 'Type', type: 'text' });
  assert.throws(() => core.updateField('ui', b.id, kind.id, { retired: false }), /already a field called Type/);
  assert.throws(() => core.deleteField('ui', b.id, kind.id), /confirm/);
  b = core.deleteField('ui', b.id, kind.id, { confirm: true });
  assert.deepEqual(b.fields.map((f) => f.name), ['Type']);
  assert.deepEqual(core.getCard('ui', card.id).fields, {});
  assert.throws(() => core.addField('ui', b.id, { name: 'Rating', type: 'stars' }), /type must be one of/);
  assert.throws(() => core.addField('ui', b.id, { name: 'Where', type: 'select', options: [] }), /at least one option/);
});

test('every setup change is logged with its actor; the old purpose and rules are kept in the log', () => {
  const core = fresh();
  const b = core.createBoard('ui', { name: 'Tasks', rules: 'One job per card.' });
  core.updateBoard('trip-planner', b.id, { name: 'House jobs', purpose: 'Around the house', rules: 'Anything goes.' });
  core.addStage('ui', b.id, { name: 'Waiting' });
  core.updateBoard('ui', b.id, { name: 'House jobs' }); // no change: not logged
  const log = core.listSettingsChanges('ui', b.id);
  assert.deepEqual(log.map((x) => [x.actor, x.change.change]), [['ui', 'stage.added'], ['trip-planner', 'board.updated'], ['ui', 'created']]);
  assert.deepEqual(log[1].change.changed, ['name', 'purpose', 'rules']);
  assert.deepEqual(log[1].change.was, { rules: 'One job per card.' }, 'an empty purpose is not worth keeping');
  assert.equal(core.listSettingsChanges('ui', b.id, { limit: 1 }).length, 1);
});

test('the settings changes give a renamed field its old and new name, and the card sizes that show it', () => {
  const core = createCore({ db: openDb(':memory:') });
  const b = core.createBoard('ui', { name: 'Jobs', fields: [{ name: 'Due', type: 'date' }] });
  core.updateField('ui', b.id, 'Due', { name: 'Deadline', showOn: ['large', 'medium'] });
  assert.deepEqual(core.listSettingsChanges('ui', b.id)[0].change, { change: 'field.updated', name: 'Due', what: ['renamed Due → Deadline', 'shows on medium, large cards'] });
});

test('stages can be marked finished, at creation or later', () => {
  const core = fresh();
  let b = core.createBoard('ui', { name: 'Trips', stages: ['Ideas', { name: 'Done', finished: true }] });
  assert.deepEqual(b.stages.map((c) => c.finished), [false, true]);
  b = core.updateStage('ui', b.id, b.stages[0].id, { finished: true });
  assert.equal(b.stages[0].finished, true);
  b = core.addStage('ui', b.id, { name: 'Skipped', finished: true });
  assert.equal(b.stages[2].finished, true);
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
  assert.equal(core.getHistory('ui', { boardId: b.id })[0].detail.cards, 1);
});

test('select options: a rename carries the cards along; dropping an option that cards hold needs confirm', () => {
  const core = fresh();
  const b = core.createBoard('ui', {
    name: 'Issues', stages: ['To do', 'Done'],
    fields: [{ name: 'Component', type: 'select', options: ['API', 'Web', 'Billing'] },
      { name: 'Tags', type: 'multiselect', options: ['funny', 'scary', 'long'] }],
  });
  const a = core.createCard('ui', b.id, { title: 'Made-up issue A', fields: { Component: 'Web', Tags: ['funny', 'long'] } });
  const z = core.createCard('ui', b.id, { title: 'Made-up issue B', fields: { Component: 'API', Tags: ['scary'] } });
  core.archiveCard('ui', z.id);
  const field = (name) => core.getBoard('ui', b.id).fields.find((f) => f.name === name);
  const val = (c, name) => core.getCard('ui', c.id).fields[field(name).id];

  // Rename in place: the option keeps its slot, every card holding it follows (archived ones too), versions go up.
  core.updateField('ui', b.id, 'Component', { renameOptions: { Web: 'Web app' } });
  assert.deepEqual(field('Component').options, ['API', 'Web app', 'Billing']);
  assert.equal(val(a, 'Component'), 'Web app');
  assert.equal(core.getCard('ui', a.id).version, a.version + 1);
  const card = core.updateCard('ui', a.id, { version: a.version + 1, fields: { Component: 'Web app' } }); // re-sending works
  assert.equal(card.version, a.version + 1, 'nothing changed, so no new version');
  const log = core.getHistory('ui', { boardId: b.id });
  assert.ok(log.some((x) => x.action === 'card.updated' && x.cardId === a.id && x.detail.by === 'option change'));
  assert.deepEqual(log.find((x) => x.action === 'board.settings').detail.renamed, { Web: 'Web app' });

  // A new list that drops an option still on cards is refused, with counts, until renamed or confirmed.
  assert.throws(() => core.updateField('ui', b.id, 'Tags', { options: ['funny', 'scary', 'epic'] }),
    (e) => /"long" is on 1 card/.test(e.message) && e.inUse.long === 1);
  core.updateField('ui', b.id, 'Tags', { options: ['funny', 'scary', 'epic'], renameOptions: { long: 'epic' } });
  assert.deepEqual(val(a, 'Tags'), ['funny', 'epic']);
  // Merging two options into one keeps one copy on a card that had both.
  core.updateField('ui', b.id, 'Tags', { options: ['funny', 'scary'], renameOptions: { epic: 'funny' } });
  assert.deepEqual(val(a, 'Tags'), ['funny']);
  // Confirmed: the dropped option is cleared from the cards; an emptied multiselect is removed.
  core.updateField('ui', b.id, 'Tags', { options: ['scary'], confirm: true });
  assert.equal(val(a, 'Tags'), undefined);
  assert.deepEqual(val(z, 'Tags'), ['scary']);
  // An option nobody holds goes without asking.
  core.updateField('ui', b.id, 'Component', { options: ['API', 'Web app'] });

  assert.throws(() => core.updateField('ui', b.id, 'Component', { renameOptions: { Nope: 'X' } }), /no option "Nope"/);
  assert.throws(() => core.updateField('ui', b.id, 'Component', { options: ['Web app'], renameOptions: { API: 'Other' } }), /must be one of the new options/);
  core.addField('ui', b.id, { name: 'Year', type: 'number' });
  assert.throws(() => core.updateField('ui', b.id, 'Year', { renameOptions: { a: 'b' } }), /only select fields/);
});
