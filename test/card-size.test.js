import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb, closeDb, loadMigrations } from '../src/db.js';
import { createCore } from '../src/core.js';
import { buildServer } from '../src/mcp.js';

test('card size: a board setting, medium by default, changes logged', () => {
  const db = openDb(':memory:');
  const core = createCore({ db });
  const b = core.createBoard('ui', { name: 'Trips' });
  assert.equal(b.cardSize, 'medium');
  assert.equal(core.createBoard('ui', { name: 'Photo wall', cardSize: 'large' }).cardSize, 'large');
  assert.throws(() => core.createBoard('ui', { name: 'x', cardSize: 'huge' }), /card size must be one of small, medium, large/);
  assert.throws(() => core.updateBoard('ui', b.id, { cardSize: 'XL' }), /card size/);
  assert.throws(() => db.prepare("UPDATE board SET card_size = 'xl' WHERE id = ?").run(b.id), /CHECK/, 'the database refuses it too');

  const m = core.updateBoard('ui', b.id, { cardSize: 'small' });
  assert.equal(m.cardSize, 'small');
  assert.deepEqual(core.listSettingsChanges('ui', b.id)[0].change.changed, ['card size']);
  core.updateBoard('ui', b.id, { cardSize: 'small' });
  assert.equal(core.listSettingsChanges('ui', b.id).length, 2, 'no change, nothing logged');
  assert.equal(core.exportBoard('ui', b.id, { cards: false }).board.cardSize, 'small');
  closeDb(db);
});

test('card size over MCP: get_board shows it, update_board sets it (settings access)', async () => {
  const core = createCore({ db: openDb(':memory:') });
  const b = core.createBoard('ui', { name: 'Trips' });
  const t = core.createToken('ui', { name: 'trip-planner', access: 'settings', boards: [b.id] });
  const server = buildServer({ core, token: core.authenticate(t.secret), version: 'test' });
  const call = async (name, args) => {
    const tool = server._registeredTools[name];
    const r = await tool.handler(tool.inputSchema ? tool.inputSchema.parse(args) : args, {});
    return r.isError ? { error: r.content[0].text } : JSON.parse(r.content[0].text);
  };
  assert.equal((await call('get_board', { board: 'Trips' })).cardSize, 'medium');
  assert.equal((await call('update_board', { board: 'Trips', card_size: 'large' })).cardSize, 'large');
  assert.equal(core.getBoard('ui', b.id).cardSize, 'large');
  assert.throws(() => server._registeredTools.update_board.inputSchema.parse({ board: 'Trips', card_size: 'huge' }));

  // A stage's own size, and what a field shows on.
  const stage = async (name) => (await call('get_board', { board: 'Trips' })).stages.find((x) => x.name === name);
  await call('update_stage', { board: 'Trips', stage: 'Done', card_size: 'small' });
  assert.equal((await stage('Done')).cardSize, 'small');
  await call('update_stage', { board: 'Trips', stage: 'Done', card_size: 'board' });
  assert.equal((await stage('Done')).cardSize, undefined);
  await call('add_stage', { board: 'Trips', name: 'Skipped', card_size: 'small' });
  assert.equal((await stage('Skipped')).cardSize, 'small');
  await call('add_field', { board: 'Trips', name: 'Photo', type: 'image', show_on: ['large'], picture_size: 'large' });
  const photo = (await call('update_field', { board: 'Trips', field: 'Photo', show_on: [] })).fields[0];
  assert.deepEqual(photo, { name: 'Photo', type: 'image', showOn: [], pictureSize: 'large' });
  const made = await call('create_board', { name: 'Walks', stages: ['To do', { name: 'Done', finished: true, card_size: 'small' }] });
  assert.deepEqual(made.stages, [{ name: 'To do' }, { name: 'Done', finished: true, cardSize: 'small' }]);
});

test('a stage can have its own card size: set, cleared, checked, logged and exported', () => {
  const core = createCore({ db: openDb(':memory:') });
  const b = core.createBoard('ui', { name: 'Trips', stages: ['Ideas', { name: 'Done', cardSize: 'small' }] });
  assert.deepEqual(b.stages.map((x) => x.cardSize), [null, 'small']);
  assert.deepEqual(core.exportBoard('ui', b.id, { cards: false }).board.stages, [{ name: 'Ideas' }, { name: 'Done', cardSize: 'small' }]);
  const last = () => core.listSettingsChanges('ui', b.id)[0].change;
  assert.equal(core.updateStage('ui', b.id, 'Ideas', { cardSize: 'large' }).stages[0].cardSize, 'large');
  assert.deepEqual(last(), { change: 'stage.updated', name: 'Ideas', what: ['large cards'] });
  assert.equal(core.updateStage('ui', b.id, 'Ideas', { cardSize: null }).stages[0].cardSize, null);
  assert.deepEqual(last().what, ['the board’s card size']);
  const n = core.listSettingsChanges('ui', b.id).length;
  core.updateStage('ui', b.id, 'Done', { cardSize: 'small' });
  assert.equal(core.listSettingsChanges('ui', b.id).length, n, 'no change, nothing logged');
  assert.throws(() => core.updateStage('ui', b.id, 'Done', { cardSize: 'huge' }), /card size must be one of/);
});

test('a new field shows on large cards, the first three on medium, the first short one on small; anyone can pick others', () => {
  const core = createCore({ db: openDb(':memory:') });
  const all = [['Photo', 'image'], ['Notes', 'longtext'], ['Type', 'text'], ['Cost', 'number']].map(([name, type]) => ({ name, type }));
  const want = [['medium', 'large'], ['medium', 'large'], ['small', 'medium', 'large'], ['large']];
  const atOnce = core.createBoard('ui', { name: 'At once', fields: all });
  assert.deepEqual(atOnce.fields.map((f) => f.showOn), want);
  let one = core.createBoard('ui', { name: 'One by one' });
  for (const f of all) one = core.addField('ui', one.id, f);
  assert.deepEqual(one.fields.map((f) => f.showOn), want, 'the same, however they are added');

  one = core.updateField('ui', one.id, 'Cost', { showOn: ['large', 'small', 'small'] });
  assert.deepEqual(one.fields[3].showOn, ['small', 'large'], 'in order, once each');
  assert.deepEqual(core.addField('ui', one.id, { name: 'Link', type: 'link', showOn: [] }).fields[4].showOn, []);
  assert.throws(() => core.updateField('ui', one.id, 'Cost', { showOn: ['huge'] }), /card size must be one of/);
  assert.throws(() => core.updateField('ui', one.id, 'Cost', { showOn: 'small' }), /must be a list/);
});

test('an image field has its own picture size, medium unless told; no other field has one', () => {
  const core = createCore({ db: openDb(':memory:') });
  const b = core.createBoard('ui', { name: 'Trips', cardSize: 'large', fields: [{ name: 'Photo', type: 'image' }, { name: 'Cost', type: 'number' }] });
  assert.deepEqual(b.fields.map((f) => f.pictureSize), ['medium', null]);
  assert.equal(core.updateField('ui', b.id, 'Photo', { pictureSize: 'small' }).fields[0].pictureSize, 'small');
  assert.deepEqual(core.listSettingsChanges('ui', b.id)[0].change.what, ['small picture']);
  assert.throws(() => core.updateField('ui', b.id, 'Photo', { pictureSize: 'huge' }), /picture size must be one of/);
  assert.throws(() => core.updateField('ui', b.id, 'Cost', { pictureSize: 'small' }), /only image fields/);
});

test('upgrading: cards show what they did at every size, the picture takes the board’s size, and no small board becomes a list', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ema-sizes-')), 'ema.db');
  const old = openDb(file, { migrations: loadMigrations().filter((m) => m.id < 15) });
  const board = old.prepare("INSERT INTO board (id, name, card_size, created_at, updated_at) VALUES (?, ?, ?, 'then', 'then')");
  const field = old.prepare('INSERT INTO field (board_id, name, type, on_card, position) VALUES (?, ?, ?, ?, ?)');
  [[1, 'Small', 'small'], [2, 'Large', 'large']].forEach((b) => {
    board.run(...b);
    field.run(b[0], 'Type', 'text', 1, 1);
    field.run(b[0], 'Photo', 'image', 1, 2);
    field.run(b[0], 'Link', 'link', 0, 3);
    old.prepare("INSERT INTO stage (board_id, name, position) VALUES (?, 'To do', 1)").run(b[0]);
    old.prepare("INSERT INTO lane (board_id, name, position) VALUES (?, 'Main', 1)").run(b[0]);
  });
  const { id } = old.prepare("INSERT INTO card (board_id, stage_id, lane_id, position, title, fields, created_at, updated_at) VALUES (1, 1, 1, 1, 'Kept', '{\"1\":\"x\"}', 'then', 'then') RETURNING id").get();
  closeDb(old);

  const db = openDb(file);
  const core = createCore({ db });
  const [small, large] = [core.getBoard('ui', 1), core.getBoard('ui', 2)];
  assert.deepEqual([small.cardSize, large.cardSize], ['medium', 'large']);
  for (const b of [small, large]) {
    assert.deepEqual(b.fields.map((f) => f.showOn), [['small', 'medium', 'large'], ['small', 'medium', 'large'], []]);
    assert.equal(b.stages[0].cardSize, null);
  }
  assert.deepEqual([small, large].map((b) => b.fields.map((f) => f.pictureSize)), [[null, 'small', null], [null, 'large', null]]);
  const c = core.getCard('ui', id);
  assert.deepEqual([c.title, c.fields, c.version], ['Kept', { 1: 'x' }, 1]);
  closeDb(db);
});
