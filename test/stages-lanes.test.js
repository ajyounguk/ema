import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { createCore } from '../src/core.js';
import { buildServer } from '../src/mcp.js';

test('stage and lane labels: part of the setup (versioned, rolled back, exported, over MCP)', async () => {
  const core = createCore({ db: openDb(':memory:') });
  const b = core.createBoard('ui', { name: 'Films', stages: ['Suggested', 'Watched'], lanes: ['Film', 'TV'], stageLabel: 'Watch status' });
  assert.deepEqual([b.stageLabel, b.laneLabel], ['Watch status', '']);
  const v = b.configVersion;
  const u = core.updateBoard('ui', b.id, { laneLabel: 'Kind' });
  assert.equal(u.laneLabel, 'Kind');
  assert.deepEqual(core.listConfigVersions('ui', b.id)[0].change.changed, ['lane label']);
  assert.throws(() => core.updateBoard('ui', b.id, { stageLabel: 'x'.repeat(41) }), /longer than 40/);
  assert.deepEqual(core.exportBoard('ui', b.id, { cards: false }).board.laneLabel, 'Kind');
  assert.equal(core.rollbackConfig('ui', b.id, v).laneLabel, '');

  const t = core.createToken('ui', { name: 'films', access: 'config', boards: [b.id] });
  const server = buildServer({ core, token: core.authenticate(t.secret), version: 'test' });
  const call = async (name, args) => {
    const tool = server._registeredTools[name];
    const r = await tool.handler(tool.inputSchema.parse(args), {});
    return r.isError ? { error: r.content[0].text } : JSON.parse(r.content[0].text);
  };
  assert.equal((await call('get_board', { board: 'Films' })).stageLabel, 'Watch status');
  const after = await call('update_board', { board: 'Films', lane_label: 'Who for' });
  assert.equal(after.laneLabel, 'Who for');
  const made = await call('create_board', { name: 'Jobs', stages: ['To do', { name: 'Done', done: true }], lanes: ['Inside'], stage_label: 'Progress' });
  assert.deepEqual([made.stageLabel, made.stages, made.lanes], ['Progress', [{ name: 'To do' }, { name: 'Done', done: true }], ['Inside']]);
  assert.ok(server._registeredTools.add_stage && server._registeredTools.remove_lane && !server._registeredTools.add_column);
});

test('re-sending the external id of an archived card updates it and leaves it archived, even with a stage given', () => {
  const core = createCore({ db: openDb(':memory:') });
  const b = core.createBoard('ui', { name: 'Findings', stages: ['New', 'Resolved'] });
  const c = core.createCard('checkup', b.id, { title: 'Disk 3 SMART', externalId: 'disk3-smart' });
  core.archiveCard('ui', c.id);
  const again = core.createCard('checkup', b.id, { title: 'Disk 3 SMART (again)', externalId: 'disk3-smart', stage: 'New' });
  assert.deepEqual([again.id, again.upserted, again.archived, again.title], [c.id, true, true, 'Disk 3 SMART (again)']);
  assert.equal(core.restoreCard('checkup', c.id).archived, false, 'the client restores it if it should come back');
});
