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
    name: 'Films',
    fields: [
      { name: 'Where', type: 'multiselect', options: ['Flicker+', 'NorthTV'], onFace: true, colourMode: 'option' },
      { name: 'Kind', type: 'select', options: ['Film', 'TV'], onFace: true },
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
  core.updateField('ui', b.id, id.Kind, { colourMode: 'field' });
  assert.equal(field('Kind').colourMode, 'field');
  assert.throws(() => core.updateField('ui', b.id, id.Kind, { colourMode: 'rainbow' }), /colour mode must be one of/);
  assert.throws(() => core.updateField('ui', b.id, id.Notes, { colourMode: 'field' }), /only select fields/);
  assert.throws(() => core.updateField('ui', b.id, id.Notes, { fieldColour: 2 }), /only select fields/);
  assert.throws(() => core.addField('ui', b.id, { name: 'Due', type: 'date', colourMode: 'option' }), /only select fields/);
  core.updateField('ui', b.id, id.Notes, { colourMode: 'none' }); // none is fine on any field
});

test('the colour switch from before 0.9 still works: true is per option, false is none', () => {
  const { core, b, id, field } = setup();
  core.updateField('ui', b.id, id.Kind, { colour: true });
  assert.equal(field('Kind').colourMode, 'option');
  core.updateField('ui', b.id, id.Kind, { colour: false });
  assert.equal(field('Kind').colourMode, 'none');
  assert.throws(() => core.updateField('ui', b.id, id.Notes, { colour: true }), /only select fields/);
});

test('each select field gets the next palette colour no other live field has; it can be picked', () => {
  const { core, b, id, field } = setup();
  assert.deepEqual(core.getBoard('ui', b.id).fields.map((f) => f.fieldColour), [1, 2, null]);
  const added = core.addField('ui', b.id, { name: 'Mood', type: 'select', options: ['Light', 'Dark'] });
  assert.equal(added.fields.at(-1).fieldColour, 3);
  core.updateField('ui', b.id, id.Kind, { fieldColour: 5 });
  const next = core.addField('ui', b.id, { name: 'Genre', type: 'select', options: ['Drama'] });
  assert.equal(next.fields.at(-1).fieldColour, 2); // 2 is free again
  core.updateField('ui', b.id, id.Where, { retired: true }); // a retired field's colour is free to take
  assert.equal(core.addField('ui', b.id, { name: 'Era', type: 'select', options: ['Old'] }).fields.find((f) => f.name === 'Era').fieldColour, 1);
  assert.throws(() => core.updateField('ui', b.id, id.Kind, { fieldColour: 7 }), /from 1 to 6/);
  assert.throws(() => core.updateField('ui', b.id, id.Kind, { fieldColour: 1.5 }), /from 1 to 6/);
  assert.equal(field('Kind').fieldColour, 5);
  const many = core.createBoard('ui', { name: 'Many', fields: Array.from({ length: 9 }, (_, i) => ({ name: `S${i}`, type: 'select', options: ['a'] })) });
  assert.deepEqual(many.fields.map((f) => f.fieldColour), [1, 2, 3, 4, 5, 6, 1, 2, 3]); // past 6, round again
});

test('the colour mode and field colour are part of the setup: logged, rolled back and exported', () => {
  const { core, b, id, field } = setup();
  const before = core.getBoard('ui', b.id).configVersion;
  core.updateField('ui', b.id, id.Where, { colourMode: 'field', fieldColour: 4 });
  const last = core.listConfigVersions('ui', b.id)[0];
  assert.deepEqual(last.change.what, ['colour']); // mode and colour changed together: one entry
  core.rollbackConfig('ui', b.id, before);
  assert.equal(field('Where').colourMode, 'option');
  assert.equal(field('Where').fieldColour, 1);
  core.updateField('ui', b.id, id.Kind, { colourMode: 'field' });
  const out = core.exportBoard('ui', b.id, { cards: false });
  assert.equal(out.formatVersion, 3);
  assert.deepEqual(out.board.fields.map(({ colourMode, fieldColour }) => ({ colourMode, fieldColour })),
    [{ colourMode: 'option', fieldColour: 1 }, { colourMode: 'field', fieldColour: 2 }, { colourMode: undefined, fieldColour: undefined }]);
});

test('rolling back to a setup saved before 0.9 reads its colour switch and keeps the field colours', () => {
  const { db, core, b, id, field } = setup();
  core.updateField('ui', b.id, id.Kind, { fieldColour: 6, colourMode: 'field' });
  const v = core.getBoard('ui', b.id).configVersion;
  // Rewrite that version as 0.8 saved it: a colour switch, no mode or field colour.
  const row = db.prepare('SELECT config FROM board_config WHERE board_id = ? AND version = ?').get(b.id, v);
  const cfg = JSON.parse(row.config);
  cfg.fields = cfg.fields.map(({ colourMode, fieldColour, ...f }) => ({ ...f, colour: colourMode === 'option' }));
  db.prepare('UPDATE board_config SET config = ? WHERE board_id = ? AND version = ?').run(JSON.stringify(cfg), b.id, v);
  core.updateField('ui', b.id, id.Where, { colourMode: 'none' });
  core.rollbackConfig('ui', b.id, v);
  assert.equal(field('Where').colourMode, 'option');
  assert.equal(field('Kind').colourMode, 'none'); // the old switch was off for Kind
  assert.equal(field('Kind').fieldColour, 6); // kept
});

test('upgrading a 0.8 database: the colour switch becomes per option, select fields get colours in board order', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ema-test-')), 'ema.db');
  const old = openDb(file, { migrations: loadMigrations().filter((m) => m.id === 9) });
  const at = new Date().toISOString();
  const board = (name) => Number(old.prepare('INSERT INTO board (name, created_at, updated_at) VALUES (?, ?, ?)').run(name, at, at).lastInsertRowid);
  const field = (boardId, name, type, colour, position, retired = null, onFace = 0) => old.prepare(`INSERT INTO field (board_id, name, type, options, colour, on_face, position, retired_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(boardId, name, type, type.includes('select') ? '["a"]' : null, colour, onFace, position, retired);
  const a = board('A');
  field(a, 'Notes', 'text', 0, 1);
  field(a, 'Kind', 'select', 1, 2);
  field(a, 'Old', 'select', 0, 3, at); // retired: coloured after the live ones
  field(a, 'Where', 'multiselect', 0, 4);
  const b = board('B');
  for (let i = 1; i <= 8; i++) field(b, `S${i}`, 'select', 0, i);
  // The lead select (first select on the face, board without lanes) kept its per-option stripe: it becomes per option.
  const c = board('C');
  field(c, 'Gone', 'select', 0, 1, at, 1); // retired: not the lead
  field(c, 'Tags', 'multiselect', 0, 2, null, 1); // multi-select: never the lead
  field(c, 'Lead', 'select', 0, 3, null, 1);
  field(c, 'Second', 'select', 0, 4, null, 1);
  const d = board('D'); // with lanes: the stripe is the lane's, no lead select
  old.prepare('INSERT INTO lane (board_id, name, position) VALUES (?, ?, 1)').run(d, 'L');
  field(d, 'First', 'select', 0, 1, null, 1);
  closeDb(old);

  const db = openDb(file);
  const core = createCore({ db });
  const fa = core.getBoard('ui', a).fields;
  assert.deepEqual(fa.map((f) => [f.name, f.colourMode, f.fieldColour]),
    [['Notes', 'none', null], ['Kind', 'option', 1], ['Old', 'none', 3], ['Where', 'none', 2]]);
  assert.deepEqual(core.getBoard('ui', b).fields.map((f) => f.fieldColour), [1, 2, 3, 4, 5, 6, 1, 2]);
  assert.deepEqual(core.getBoard('ui', c).fields.map((f) => [f.name, f.colourMode]),
    [['Gone', 'none'], ['Tags', 'none'], ['Lead', 'option'], ['Second', 'none']]);
  assert.equal(core.getBoard('ui', d).fields[0].colourMode, 'none');
  assert.ok(!db.prepare('PRAGMA table_info(field)').all().some((x) => x.name === 'colour'));
  closeDb(db);
});
