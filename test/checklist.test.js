import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { createCore } from '../src/core.js';

function setup() {
  const core = createCore({ db: openDb(':memory:') });
  const b = core.createBoard('ui', { name: 'Tasks', fields: [{ name: 'Steps', type: 'checklist' }] });
  return { core, b, steps: b.fields[0].id };
}

test('a checklist holds items with a done tick; plain strings are items not done', () => {
  const { core, b, steps } = setup();
  assert.equal(b.fields[0].type, 'checklist');
  const c = core.createCard('ui', b.id, { title: 'Fix the shed door', fields: { Steps: [' Buy hinges ', { text: 'Take the old door off', done: true }] } });
  assert.deepEqual(c.fields[steps], [{ text: 'Buy hinges', done: false }, { text: 'Take the old door off', done: true }]);
  // ticking one = sending the list back changed, against the card's version
  const ticked = core.updateCard('ui', c.id, { version: c.version, fields: { Steps: [{ text: 'Buy hinges', done: true }, { text: 'Take the old door off', done: true }] } });
  assert.deepEqual(ticked.fields[steps].map((x) => x.done), [true, true]);
  assert.equal(ticked.version, 2);
  // an empty list clears the value
  const cleared = core.updateCard('ui', c.id, { version: 2, fields: { Steps: [] } });
  assert.equal(cleared.fields[steps], undefined);
});

test('a checklist refuses what isn\'t a list of items', () => {
  const { core, b } = setup();
  const make = (Steps) => core.createCard('ui', b.id, { title: 'x', fields: { Steps } });
  assert.throws(() => make('Buy hinges'), /list of items/);
  assert.throws(() => make([{ text: '' }]), /item 1 is required/);
  assert.throws(() => make([{ text: 'a', done: 'yes' }]), /done must be true or false/);
  assert.throws(() => make([42]), /must be text/);
  assert.throws(() => make([{ text: 'x'.repeat(301) }]), /longer than 300/);
  assert.throws(() => make(Array.from({ length: 101 }, (_, i) => `item ${i}`)), /at most 100/);
});

test('checklist values are in the export by field name', () => {
  const { core, b } = setup();
  core.createCard('ui', b.id, { title: 'Paint the shed', fields: { Steps: ['First coat'] } });
  const out = core.exportBoard('ui', b.id);
  assert.deepEqual(out.board.fields[0], { name: 'Steps', type: 'checklist', showOn: ['small', 'medium', 'large'] });
  assert.deepEqual(out.cards[0].fields, { Steps: [{ text: 'First coat', done: false }] });
});
