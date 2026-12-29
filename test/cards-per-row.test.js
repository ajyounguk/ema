import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb, closeDb, loadMigrations } from '../src/db.js';
import { createCore } from '../src/core.js';
import { buildServer } from '../src/mcp.js';

test('cards per row: 1 unless told, set, checked, logged and exported', () => {
  const db = openDb(':memory:');
  const core = createCore({ db });
  const b = core.createBoard('ui', { name: 'Trips', stages: ['Ideas', { name: 'Done', cardsPerRow: 3 }] });
  assert.deepEqual(b.stages.map((x) => x.cardsPerRow), [1, 3]);
  assert.deepEqual(core.exportBoard('ui', b.id, { cards: false }).board.stages, [{ name: 'Ideas' }, { name: 'Done', cardsPerRow: 3 }]);
  assert.deepEqual(core.addStage('ui', b.id, { name: 'Skipped' }).stages[2].cardsPerRow, 1);
  assert.deepEqual(core.addStage('ui', b.id, { name: 'Later', cardsPerRow: 2 }).stages[3].cardsPerRow, 2);

  const last = () => core.listSettingsChanges('ui', b.id)[0].change;
  assert.equal(core.updateStage('ui', b.id, 'Ideas', { cardsPerRow: 5 }).stages[0].cardsPerRow, 5);
  assert.deepEqual(last(), { change: 'stage.updated', name: 'Ideas', what: ['5 cards per row'] });
  core.updateStage('ui', b.id, 'Ideas', { cardsPerRow: 1 });
  assert.deepEqual(last().what, ['1 card per row']);
  const n = core.listSettingsChanges('ui', b.id).length;
  core.updateStage('ui', b.id, 'Done', { cardsPerRow: 3 });
  assert.equal(core.listSettingsChanges('ui', b.id).length, n, 'no change, nothing logged');
  core.updateStage('ui', b.id, 'Done', { name: 'Finished' });
  assert.equal(core.getBoard('ui', b.id).stages[1].cardsPerRow, 3, 'left alone by other changes');

  for (const bad of [0, 6, 2.5, '3', null]) {
    assert.throws(() => core.updateStage('ui', b.id, 'Ideas', { cardsPerRow: bad }), /cards per row must be a whole number from 1 to 5/);
  }
  assert.throws(() => core.createBoard('ui', { name: 'x', stages: [{ name: 'Done', cardsPerRow: 9 }] }), /cards per row/);
  assert.throws(() => db.prepare('UPDATE stage SET cards_per_row = 6').run(), /CHECK/, 'the database refuses it too');
  closeDb(db);
});

test('cards per row over MCP: create_board, add_stage, update_stage and get_board', async () => {
  const core = createCore({ db: openDb(':memory:') });
  const t = core.createToken('ui', { name: 'trip-planner', access: 'settings', boards: [core.createBoard('ui', { name: 'Trips' }).id] });
  const server = buildServer({ core, token: core.authenticate(t.secret), version: 'test' });
  const call = async (name, args) => {
    const tool = server._registeredTools[name];
    const r = await tool.handler(tool.inputSchema.parse(args), {});
    return JSON.parse(r.content[0].text);
  };
  const made = await call('create_board', { name: 'Walks', stages: ['To do', { name: 'Done', finished: true, card_size: 'small', cards_per_row: 3 }] });
  assert.deepEqual(made.stages, [{ name: 'To do' }, { name: 'Done', finished: true, cardSize: 'small', cardsPerRow: 3 }]);
  await call('add_stage', { board: 'Trips', name: 'Skipped', cards_per_row: 2 });
  await call('update_stage', { board: 'Trips', stage: 'Done', cards_per_row: 4 });
  const stages = async () => Object.fromEntries((await call('get_board', { board: 'Trips' })).stages.map((x) => [x.name, x.cardsPerRow]));
  assert.deepEqual(await stages(), { 'To do': undefined, Doing: undefined, Done: 4, Skipped: 2 });
  await call('update_stage', { board: 'Trips', stage: 'Done', cards_per_row: 1 });
  assert.equal((await stages()).Done, undefined);
  assert.throws(() => server._registeredTools.update_stage.inputSchema.parse({ board: 'Trips', stage: 'Done', cards_per_row: 6 }));
});

test('upgrading: every stage starts at one card per row, and nothing else changes', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ema-per-row-')), 'ema.db');
  const old = openDb(file, { migrations: loadMigrations().filter((m) => m.id < 16) });
  old.prepare("INSERT INTO board (id, name, created_at, updated_at) VALUES (1, 'Trips', 'then', 'then')").run();
  old.prepare("INSERT INTO stage (board_id, name, position, colour, card_size) VALUES (1, 'Done', 1, 2, 'small')").run();
  const before = old.prepare('SELECT * FROM stage').all();
  closeDb(old);
  const db = openDb(file);
  assert.deepEqual(db.prepare('SELECT * FROM stage').all(), before.map((x) => ({ ...x, cards_per_row: 1 })));
  closeDb(db);
});
