import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb, closeDb, loadMigrations } from '../src/db.js';
import { createCore } from '../src/core.js';
import { legacy } from './legacy.js';

const setup = () => {
  const core = createCore({ db: openDb(':memory:') });
  const b = core.createBoard('ui', {
    name: 'Films',
    fields: [
      { name: 'Where', type: 'multiselect', options: ['Flicker+', 'NorthTV'], onFace: true, colour: true },
      { name: 'Kind', type: 'select', options: ['Film', 'TV'], onFace: true },
      { name: 'Notes', type: 'text' },
    ],
  });
  const id = Object.fromEntries(b.fields.map((f) => [f.name, f.id]));
  return { core, b, id };
};

test('a select or multi-select field can colour its options; other types cannot', () => {
  const { core, b, id } = setup();
  assert.deepEqual(b.fields.map((f) => f.colour), [true, false, false]);
  const on = core.updateField('ui', b.id, id.Kind, { colour: true });
  assert.equal(on.fields.find((f) => f.id === id.Kind).colour, true);
  assert.throws(() => core.updateField('ui', b.id, id.Notes, { colour: true }), /only select fields/);
  assert.throws(() => core.addField('ui', b.id, { name: 'Due', type: 'date', colour: true }), /only select fields/);
  const added = core.addField('ui', b.id, { name: 'Mood', type: 'select', options: ['Light', 'Dark'], colour: true });
  assert.equal(added.fields.at(-1).colour, true);
});

test('the colour switch is part of the setup: logged, rolled back and exported', () => {
  const { core, b, id } = setup();
  const before = core.getBoard('ui', b.id).configVersion;
  core.updateField('ui', b.id, id.Where, { colour: false });
  assert.equal(core.getBoard('ui', b.id).fields.find((f) => f.id === id.Where).colour, false);
  core.rollbackConfig('ui', b.id, before);
  assert.equal(core.getBoard('ui', b.id).fields.find((f) => f.id === id.Where).colour, true);
  const out = core.exportBoard('ui', b.id, { cards: false });
  assert.equal(out.board.fields[0].colour, true);
  assert.equal(out.board.fields[1].colour, undefined);
});

test('migration 008 leaves existing fields uncoloured', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ema-test-')), 'ema.db');
  const all = loadMigrations();
  let db = openDb(file, { migrations: all.filter((m) => m.id < 8) });
  const b = legacy(db).board({ name: 'Films', fields: [{ name: 'Kind', type: 'select', options: ['Film', 'TV'] }] });
  closeDb(db);
  db = openDb(file, { migrations: all });
  const after = createCore({ db }).getBoard('ui', b.id);
  assert.deepEqual(after.fields.map((f) => [f.id, f.name, f.colour]), [[b.field.Kind, 'Kind', false]]);
  closeDb(db);
});
