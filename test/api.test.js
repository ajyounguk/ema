import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { createCore } from '../src/core.js';
import { version } from '../src/app.js';
import { serve } from './web.js';

let web;
let call;

before(async () => {
  web = await serve(createCore({ db: openDb(':memory:') }));
  call = web.call;
});
after(() => web.close());

test('health returns the version', async () => {
  const r = await call('GET', '/health', undefined, { as: null });
  assert.deepEqual([r.status, r.body], [200, { ok: true, version }]);
});

test('boards can be created and read; the UI acts as "ui" for the logged-in user', async () => {
  const created = await call('POST', '/api/boards', { name: 'Tasks', lanes: ['Inside', 'Outside'] });
  assert.equal(created.status, 201);
  const { body } = await call('GET', `/api/boards/${created.body.id}`);
  assert.deepEqual(body.lanes.map((r) => r.name), ['Inside', 'Outside']);
  assert.deepEqual((await call('GET', '/api/boards')).body.map((b) => b.name), ['Tasks']);
  const entry = (await call('GET', `/api/activity?board=${created.body.id}`)).body.find((a) => a.action === 'board.created');
  assert.equal(entry.actor, 'ui');
  assert.equal(entry.userId, 1);
});

test('errors come back as JSON with a status', async () => {
  assert.equal((await call('POST', '/api/boards', {})).status, 400);
  assert.equal((await call('POST', '/api/boards', '{bad')).status, 400);
  assert.equal((await call('GET', '/api/boards/999')).status, 404);
  assert.equal((await call('GET', '/api/nope')).status, 404);
});

test('cards over the API: create, stale update is 409, move, comment, archive', async () => {
  const board = (await call('POST', '/api/boards', { name: 'Issues', stages: ['Backlog', 'Done'] })).body;
  const card = (await call('POST', `/api/boards/${board.id}/cards`, { title: 'Login fails on mobile' })).body;
  const ok = await call('PATCH', `/api/cards/${card.id}`, { version: 1, description: 'Only on small screens' });
  assert.equal(ok.body.version, 2);
  const stale = await call('PATCH', `/api/cards/${card.id}`, { version: 1, title: 'x' });
  assert.equal(stale.status, 409);
  assert.equal(stale.body.current, 2);
  const moved = await call('POST', `/api/cards/${card.id}/move`, { stage: board.stages[1].id, version: 2 });
  assert.equal(moved.body.stageId, board.stages[1].id);
  assert.equal((await call('POST', `/api/cards/${card.id}/comments`, { body: 'Loved it' })).body.comments, 1);
  await call('POST', `/api/cards/${card.id}/archive`, {});
  const view = (await call('GET', `/api/boards/${board.id}/view`)).body;
  assert.equal(view.archivedCards, 1);
  assert.equal((await call('GET', `/api/boards/${board.id}/cards?archived=1&text=mobile`)).body.total, 1);
  assert.equal((await call('DELETE', `/api/cards/${card.id}`)).status, 400);
  assert.equal((await call('DELETE', `/api/cards/${card.id}?confirm=1`)).status, 200);
});

test('removing a stage with cards says how many, then moves them', async () => {
  const board = (await call('POST', '/api/boards', { name: 'Jobs', stages: ['A', 'B'] })).body;
  await call('POST', `/api/boards/${board.id}/cards`, { title: 'x', stage: 'A' });
  const [a, bcol] = board.stages;
  const refused = await call('DELETE', `/api/boards/${board.id}/stages/${a.id}`);
  assert.equal(refused.status, 400);
  assert.equal(refused.body.cards, 1);
  const done = await call('DELETE', `/api/boards/${board.id}/stages/${a.id}?moveTo=${bcol.id}`);
  assert.deepEqual(done.body.stages.map((c) => c.name), ['B']);
});
