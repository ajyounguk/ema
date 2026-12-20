import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb, closeDb, loadMigrations } from '../src/db.js';
import { createCore } from '../src/core.js';
import { buildServer } from '../src/mcp.js';
import { legacy } from './legacy.js';

test('migration 009: columns → stages and rows → lanes in place, history rewritten, ids and references kept', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ema-'));
  const file = path.join(dir, 'ema.db');
  const all = loadMigrations();
  let db = openDb(file, { migrations: all.filter((m) => m.id < 9) });
  const seed = legacy(db);
  const b = seed.board({
    name: 'Films', columns: ['Suggested', { name: 'Watched', done: true }], rows: ['Film', 'TV'],
    fields: [{ name: 'Year', type: 'number', onFace: true }],
  });
  const card = seed.card(b, { title: 'Salt Road', row: 'Film', fields: { Year: 2024 } });
  seed.move(b, card, { column: 'Watched' });
  seed.comment(card, 'Loved it');
  db.prepare('INSERT INTO board_column (board_id, name, position) VALUES (?, ?, 3)').run(b.id, 'Later');
  seed.config(b, { change: 'column.added', name: 'Later' });
  seed.config(b, { change: 'row.updated', name: 'TV', what: ['moved'] });
  db.prepare(`INSERT INTO activity (at, actor, board_id, action, detail) VALUES ('2026-12-18T11:00:00.000Z', 'ui', ?, 'board.config', ?)`)
    .run(b.id, JSON.stringify({ version: 4, change: 'rollback', to: 1, kept: ['column Later', 'row Kids', 'option X of Kind'] }));
  const maxStage = db.prepare('SELECT seq FROM sqlite_sequence WHERE name = ?').get('board_column').seq;
  closeDb(db);

  db = openDb(file, { migrations: all });
  const core = createCore({ db });
  assert.deepEqual(db.pragma('foreign_key_check'), []);
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((t) => t.name);
  assert.ok(tables.includes('stage') && tables.includes('lane') && tables.includes('session'));
  assert.ok(!tables.includes('board_column') && !tables.includes('board_row'));
  const indexes = db.prepare("SELECT name FROM sqlite_master WHERE type = 'index'").all().map((t) => t.name);
  assert.ok(indexes.includes('stage_board') && indexes.includes('lane_board') && !indexes.includes('board_column_board'));

  // The board and card, by the new names and the same ids.
  const board = core.getBoard('ui', b.id);
  assert.deepEqual(board.stages.map((x) => [x.id, x.name, x.done]), [[b.col.Suggested, 'Suggested', false], [b.col.Watched, 'Watched', true], [b.col.Watched + 1, 'Later', false]]);
  assert.deepEqual(board.lanes.map((x) => [x.id, x.name]), [[b.row.Film, 'Film'], [b.row.TV, 'TV']]);
  assert.deepEqual([board.stageLabel, board.laneLabel, board.locked], ['', '', false]);
  const c = core.getCard('ui', card);
  assert.deepEqual([c.stageId, c.laneId, c.fields[b.field.Year]], [b.col.Watched, b.row.Film, 2024]);
  assert.deepEqual(c.commentList.map((m) => [m.actor, m.userId, m.body]), [['ui', 1, 'Loved it']]);
  assert.ok(db.prepare('SELECT seq FROM sqlite_sequence WHERE name = ?').get('stage').seq >= maxStage, 'the id counter moved with the table');

  // The history, in the new words.
  const log = core.getActivity('ui', { boardId: b.id, limit: 50 });
  assert.ok(log.every((a) => a.userId === 1), 'everything so far was the default user');
  const byAction = (action) => log.filter((a) => a.action === action).map((a) => a.detail);
  assert.deepEqual(byAction('board.created')[0], { name: 'Films', stages: ['Suggested', 'Watched'], lanes: ['Film', 'TV'] });
  assert.deepEqual(byAction('card.created')[0], { title: 'Salt Road', stage: 'Suggested', lane: 'Film' });
  assert.deepEqual(byAction('card.moved')[0], { title: 'Salt Road', from: { stage: 'Suggested', lane: 'Film' }, to: { stage: 'Watched', lane: 'Film' } });
  const changes = byAction('board.config').map((d) => d.change);
  assert.ok(changes.includes('stage.added') && changes.includes('lane.updated') && !changes.some((x) => /column|row/.test(x)));
  assert.deepEqual(byAction('board.config').find((d) => d.change === 'rollback').kept, ['stage Later', 'lane Kids', 'option X of Kind']);
  const snaps = db.prepare('SELECT config, user_id FROM board_config WHERE board_id = ?').all(b.id);
  for (const s of snaps) {
    const cfg = JSON.parse(s.config);
    assert.ok(cfg.stages && cfg.lanes && !('columns' in cfg) && !('rows' in cfg));
    assert.equal(s.user_id, 1);
  }

  // Rollback reads the rewritten snapshots: back to version 1 drops the empty "Later" stage.
  const r = core.rollbackConfig('ui', b.id, 1);
  assert.deepEqual(r.stages.map((x) => x.name), ['Suggested', 'Watched']);
  assert.deepEqual(r.kept, []);

  // The field table lost its type CHECK: the core is the only judge of types now.
  db.prepare("INSERT INTO field (board_id, name, type, position) VALUES (?, 'Future', 'stars', 9)").run(b.id);
  closeDb(db);
  fs.rmSync(dir, { recursive: true, force: true });
});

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
