import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb, closeDb, loadMigrations } from '../src/db.js';
import { createCore } from '../src/core.js';

function setup() {
  const core = createCore({ db: openDb(':memory:') });
  const b = core.createBoard('ui', { name: 'Tasks', fields: [{ name: 'Steps', type: 'checklist', onFace: true }] });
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
  assert.deepEqual(out.board.fields[0], { name: 'Steps', type: 'checklist', onFace: true });
  assert.deepEqual(out.cards[0].fields, { Steps: [{ text: 'First coat', done: false }] });
});

test('migration 007 keeps every field, its id and the id counter', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ema-test-')), 'ema.db');
  const all = loadMigrations();
  const before = all.filter((m) => m.id < 7);
  let db = openDb(file, { migrations: before });
  let core = createCore({ db });
  const b = core.createBoard('ui', { name: 'Films', fields: [{ name: 'Poster', type: 'image' }, { name: 'Gone', type: 'text' }] });
  const card = core.createCard('ui', b.id, { title: 'Salt Road', fields: { Poster: 'https://images.example.com/p.jpg' } });
  const gone = b.fields[1].id;
  core.updateField('ui', b.id, gone, { retired: true });
  core.deleteField('ui', b.id, gone, { confirm: true });
  closeDb(db);

  db = openDb(file, { migrations: all });
  core = createCore({ db });
  const after = core.getBoard('ui', b.id);
  assert.deepEqual(after.fields.map((f) => [f.id, f.name, f.type]), [[b.fields[0].id, 'Poster', 'image']]);
  assert.equal(core.getCard('ui', card.id).fields[b.fields[0].id], 'https://images.example.com/p.jpg');
  const added = core.addField('ui', b.id, { name: 'Steps', type: 'checklist' });
  assert.ok(added.fields.at(-1).id > gone, 'a deleted field\'s id is not reused');
  closeDb(db);
});
