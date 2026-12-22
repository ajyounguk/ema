import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb, closeDb, loadMigrations } from '../src/db.js';
import { createCore } from '../src/core.js';

const setup = () => {
  const db = openDb(':memory:');
  const core = createCore({ db });
  const b = core.createBoard('ui', {
    name: 'Trips',
    fields: [
      { name: 'Where', type: 'multiselect', options: ['City', 'Coast'], onCard: true, colourMode: 'option' },
      { name: 'Type', type: 'select', options: ['Stay', 'Food'], onCard: true },
      { name: 'Notes', type: 'text' },
    ],
  });
  const id = Object.fromEntries(b.fields.map((f) => [f.name, f.id]));
  const field = (name) => core.getBoard('ui', b.id).fields.find((f) => f.id === id[name]);
  return { db, core, b, id, field };
};

test('a select field colours its chips none (the default), per option or in the field colour; other types cannot', () => {
  const { core, b, id, field } = setup();
  assert.deepEqual(b.fields.map((f) => f.colourMode), ['option', 'none', 'none']);
  core.updateField('ui', b.id, id.Type, { colourMode: 'field' });
  assert.equal(field('Type').colourMode, 'field');
  assert.throws(() => core.updateField('ui', b.id, id.Type, { colourMode: 'rainbow' }), /colour mode must be one of/);
  assert.throws(() => core.updateField('ui', b.id, id.Notes, { colourMode: 'field' }), /only select fields/);
  assert.throws(() => core.updateField('ui', b.id, id.Notes, { fieldColour: 2 }), /only select fields/);
  assert.throws(() => core.addField('ui', b.id, { name: 'Due', type: 'date', colourMode: 'option' }), /only select fields/);
  core.updateField('ui', b.id, id.Notes, { colourMode: 'none' }); // none is fine on any field
});

test('each select field gets the next palette colour no other live field has; it can be picked', () => {
  const { core, b, id, field } = setup();
  assert.deepEqual(core.getBoard('ui', b.id).fields.map((f) => f.fieldColour), [1, 2, null]);
  const added = core.addField('ui', b.id, { name: 'Mood', type: 'select', options: ['Light', 'Dark'] });
  assert.equal(added.fields.at(-1).fieldColour, 3);
  core.updateField('ui', b.id, id.Type, { fieldColour: 5 });
  const next = core.addField('ui', b.id, { name: 'Genre', type: 'select', options: ['Drama'] });
  assert.equal(next.fields.at(-1).fieldColour, 2); // 2 is free again
  core.updateField('ui', b.id, id.Where, { retired: true }); // a retired field's colour is free to take
  assert.equal(core.addField('ui', b.id, { name: 'Era', type: 'select', options: ['Old'] }).fields.find((f) => f.name === 'Era').fieldColour, 1);
  assert.throws(() => core.updateField('ui', b.id, id.Type, { fieldColour: 7 }), /from 1 to 6/);
  assert.throws(() => core.updateField('ui', b.id, id.Type, { fieldColour: 1.5 }), /from 1 to 6/);
  assert.equal(field('Type').fieldColour, 5);
  const many = core.createBoard('ui', { name: 'Many', fields: Array.from({ length: 9 }, (_, i) => ({ name: `S${i}`, type: 'select', options: ['a'] })) });
  assert.deepEqual(many.fields.map((f) => f.fieldColour), [1, 2, 3, 4, 5, 6, 1, 2, 3]); // past 6, round again
});

test('the colour mode and field colour are part of the settings: logged and exported', () => {
  const { core, b, id } = setup();
  core.updateField('ui', b.id, id.Where, { colourMode: 'field', fieldColour: 4 });
  const last = core.listSettingsChanges('ui', b.id)[0];
  assert.deepEqual(last.change.what, ['colour']); // mode and colour changed together: one entry
  core.updateField('ui', b.id, id.Type, { colourMode: 'field' });
  const out = core.exportBoard('ui', b.id, { cards: false });
  assert.equal(out.formatVersion, 4);
  assert.deepEqual(out.board.fields.map(({ colourMode, fieldColour }) => ({ colourMode, fieldColour })),
    [{ colourMode: 'field', fieldColour: 4 }, { colourMode: 'field', fieldColour: 2 }, { colourMode: undefined, fieldColour: undefined }]);
});
