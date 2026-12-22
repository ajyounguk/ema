import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, closeDb } from '../src/db.js';
import { createCore } from '../src/core.js';
import { buildServer } from '../src/mcp.js';

test('card size: a board setting, small by default, changes logged', () => {
  const db = openDb(':memory:');
  const core = createCore({ db });
  const b = core.createBoard('ui', { name: 'Trips' });
  assert.equal(b.cardSize, 'small');
  assert.equal(core.createBoard('ui', { name: 'Photo wall', cardSize: 'large' }).cardSize, 'large');
  assert.throws(() => core.createBoard('ui', { name: 'x', cardSize: 'huge' }), /card size must be one of small, medium, large/);
  assert.throws(() => core.updateBoard('ui', b.id, { cardSize: 'XL' }), /card size/);
  assert.throws(() => db.prepare("UPDATE board SET card_size = 'xl' WHERE id = ?").run(b.id), /CHECK/, 'the database refuses it too');

  const m = core.updateBoard('ui', b.id, { cardSize: 'medium' });
  assert.equal(m.cardSize, 'medium');
  assert.deepEqual(core.listSettingsChanges('ui', b.id)[0].change.changed, ['card size']);
  core.updateBoard('ui', b.id, { cardSize: 'medium' });
  assert.equal(core.listSettingsChanges('ui', b.id).length, 2, 'no change, nothing logged');
  assert.equal(core.exportBoard('ui', b.id, { cards: false }).board.cardSize, 'medium');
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
  assert.equal((await call('get_board', { board: 'Trips' })).cardSize, 'small');
  assert.equal((await call('update_board', { board: 'Trips', card_size: 'large' })).cardSize, 'large');
  assert.equal(core.getBoard('ui', b.id).cardSize, 'large');
  assert.throws(() => server._registeredTools.update_board.inputSchema.parse({ board: 'Trips', card_size: 'huge' }));
});
