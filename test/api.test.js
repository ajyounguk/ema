import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { createCore } from '../src/core.js';
import { createApp, version } from '../src/app.js';

let server;
let base;

before(async () => {
  server = createApp({ core: createCore({ db: openDb(':memory:') }) }).listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

async function call(method, url, body) {
  const res = await fetch(base + url, {
    method,
    headers: body !== undefined ? { 'content-type': 'application/json' } : {},
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

test('health returns the version', async () => {
  assert.deepEqual(await call('GET', '/health'), { status: 200, body: { ok: true, version } });
});

test('boards can be created and read; the UI acts as "ui"', async () => {
  const created = await call('POST', '/api/boards', { name: 'Tasks', rows: ['Inside', 'Outside'] });
  assert.equal(created.status, 201);
  const { body } = await call('GET', `/api/boards/${created.body.id}`);
  assert.deepEqual(body.rows.map((r) => r.name), ['Inside', 'Outside']);
  assert.deepEqual((await call('GET', '/api/boards')).body.map((b) => b.name), ['Tasks']);
  const entry = (await call('GET', `/api/activity?board=${created.body.id}`)).body.find((a) => a.action === 'board.created');
  assert.equal(entry.actor, 'ui');
});

test('errors come back as JSON with a status', async () => {
  assert.equal((await call('POST', '/api/boards', {})).status, 400);
  assert.equal((await call('POST', '/api/boards', '{bad')).status, 400);
  assert.equal((await call('GET', '/api/boards/999')).status, 404);
  assert.equal((await call('GET', '/api/nope')).status, 404);
});

test('cards over the API: create, stale update is 409, move, comment, archive', async () => {
  const board = (await call('POST', '/api/boards', { name: 'Films', columns: ['Suggested', 'Watched'] })).body;
  const card = (await call('POST', `/api/boards/${board.id}/cards`, { title: 'Salt Road' })).body;
  const ok = await call('PATCH', `/api/cards/${card.id}`, { version: 1, description: 'Road film' });
  assert.equal(ok.body.version, 2);
  const stale = await call('PATCH', `/api/cards/${card.id}`, { version: 1, title: 'x' });
  assert.equal(stale.status, 409);
  assert.equal(stale.body.current, 2);
  const moved = await call('POST', `/api/cards/${card.id}/move`, { column: board.columns[1].id, version: 2 });
  assert.equal(moved.body.columnId, board.columns[1].id);
  assert.equal((await call('POST', `/api/cards/${card.id}/comments`, { body: 'Loved it' })).body.comments, 1);
  await call('POST', `/api/cards/${card.id}/archive`, {});
  const view = (await call('GET', `/api/boards/${board.id}/view`)).body;
  assert.equal(view.archivedCards, 1);
  assert.equal((await call('GET', `/api/boards/${board.id}/cards?archived=1&text=salt`)).body.total, 1);
  assert.equal((await call('DELETE', `/api/cards/${card.id}`)).status, 400);
  assert.equal((await call('DELETE', `/api/cards/${card.id}?confirm=1`)).status, 200);
});

test('removing a column with cards says how many, then moves them', async () => {
  const board = (await call('POST', '/api/boards', { name: 'Jobs', columns: ['A', 'B'] })).body;
  await call('POST', `/api/boards/${board.id}/cards`, { title: 'x', column: 'A' });
  const [a, bcol] = board.columns;
  const refused = await call('DELETE', `/api/boards/${board.id}/columns/${a.id}`);
  assert.equal(refused.status, 400);
  assert.equal(refused.body.cards, 1);
  const done = await call('DELETE', `/api/boards/${board.id}/columns/${a.id}?moveTo=${bcol.id}`);
  assert.deepEqual(done.body.columns.map((c) => c.name), ['B']);
});
