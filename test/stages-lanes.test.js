import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { createCore } from '../src/core.js';
import { buildServer } from '../src/mcp.js';

test('boards have no stage or lane labels (dropped in 0.11): always Stage and Lane', async () => {
  const core = createCore({ db: openDb(':memory:') });
  const b = core.createBoard('ui', { name: 'Trips', stages: ['Ideas', 'Done'], lanes: ['Lisbon', 'Kyoto'], stageLabel: 'Status' });
  assert.equal('stageLabel' in b || 'laneLabel' in b, false);
  core.updateBoard('ui', b.id, { laneLabel: 'Trip' });
  assert.equal(core.listSettingsChanges('ui', b.id).length, 1, 'a label alone changes nothing');
  assert.equal('laneLabel' in core.exportBoard('ui', b.id, { cards: false }).board, false);

  const t = core.createToken('ui', { name: 'trip-planner', access: 'settings', boards: [b.id] });
  const server = buildServer({ core, token: core.authenticate(t.secret), version: 'test' });
  const call = async (name, args) => {
    const tool = server._registeredTools[name];
    const r = await tool.handler(tool.inputSchema.parse(args), {});
    return r.isError ? { error: r.content[0].text } : JSON.parse(r.content[0].text);
  };
  assert.equal('stageLabel' in (await call('get_board', { board: 'Trips' })), false);
  const made = await call('create_board', { name: 'Jobs', stages: ['To do', { name: 'Done', finished: true }], lanes: ['Inside'] });
  assert.deepEqual([made.stageLabel, made.stages, made.lanes], [undefined, [{ name: 'To do' }, { name: 'Done', finished: true }], ['Inside']]);
  assert.ok(server._registeredTools.add_stage && server._registeredTools.remove_lane && !server._registeredTools.add_column);
});

test('re-sending the client card id of an archived card updates it and leaves it archived, even with a stage given', () => {
  const core = createCore({ db: openDb(':memory:') });
  const b = core.createBoard('ui', { name: 'Findings', stages: ['New', 'Resolved'] });
  const c = core.createCard('checkup', b.id, { title: 'Disk 3 SMART', clientCardId: 'disk3-smart' });
  core.archiveCard('ui', c.id);
  const again = core.createCard('checkup', b.id, { title: 'Disk 3 SMART (again)', clientCardId: 'disk3-smart', stage: 'New' });
  assert.deepEqual([again.id, again.upserted, again.archived, again.title], [c.id, true, true, 'Disk 3 SMART (again)']);
  assert.equal(core.restoreCard('checkup', c.id).archived, false, 'the client restores it if it should come back');
});

test('stage colours: set, cleared, checked, logged, exported and over MCP', async () => {
  const core = createCore({ db: openDb(':memory:') });
  const b = core.createBoard('ui', { name: 'Issues', stages: ['Backlog', { name: 'In progress', colour: 2 }, { name: 'Done', finished: true, colour: 'none' }] });
  assert.deepEqual(b.stages.map((x) => x.colour), [null, 2, null]);
  const u = core.updateStage('ui', b.id, 'Backlog', { colour: 5 });
  assert.equal(u.stages[0].colour, 5);
  assert.deepEqual(core.listSettingsChanges('ui', b.id)[0].change.what, ['colour 5']);
  assert.equal(core.updateStage('ui', b.id, 'In progress', { colour: null }).stages[1].colour, null);
  core.updateStage('ui', b.id, 'In progress', { colour: 0 });
  assert.equal(core.listSettingsChanges('ui', b.id).length, 3, 'no change, nothing logged');
  for (const bad of [7, 1.5, 'red']) assert.throws(() => core.updateStage('ui', b.id, 'Done', { colour: bad }), /palette colour from 1 to 6/);
  assert.equal(core.addStage('ui', b.id, { name: 'Review', colour: 3 }).stages.at(-1).colour, 3);
  assert.deepEqual(core.exportBoard('ui', b.id, { cards: false }).board.stages.find((x) => x.name === 'Backlog'), { name: 'Backlog', colour: 5 });

  const t = core.createToken('ui', { name: 'tracker', access: 'settings', boards: [b.id] });
  const server = buildServer({ core, token: core.authenticate(t.secret), version: 'test' });
  const call = async (name, args) => {
    const tool = server._registeredTools[name];
    const r = await tool.handler(tool.inputSchema.parse(args), {});
    return r.isError ? { error: r.content[0].text } : JSON.parse(r.content[0].text);
  };
  await call('update_stage', { board: 'Issues', stage: 'Done', colour: 4 });
  assert.deepEqual((await call('get_board', { board: 'Issues' })).stages.find((x) => x.name === 'Done'), { name: 'Done', finished: true, colour: 4, cards: 0 });
  await call('update_stage', { board: 'Issues', stage: 'Done', colour: 'none' });
  assert.equal((await call('get_board', { board: 'Issues' })).stages.find((x) => x.name === 'Done').colour, undefined);
  assert.throws(() => server._registeredTools.update_stage.inputSchema.parse({ board: 'Issues', stage: 'Done', colour: 9 }));
});
