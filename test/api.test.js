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
  const [entry] = (await call('GET', `/api/activity?board=${created.body.id}`)).body;
  assert.equal(entry.actor, 'ui');
});

test('errors come back as JSON with a status', async () => {
  assert.equal((await call('POST', '/api/boards', {})).status, 400);
  assert.equal((await call('POST', '/api/boards', '{bad')).status, 400);
  assert.equal((await call('GET', '/api/boards/999')).status, 404);
  assert.equal((await call('GET', '/api/nope')).status, 404);
});
