import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb } from '../src/db.js';
import { createCore } from '../src/core.js';
import { createGuard, UNLOCK_IDLE_MS } from '../src/guard.js';
import { openEma } from '../src/ema.js';
import { serve, listen as listenOn, LOGIN } from './web.js';

const told = () => new Promise((r) => { setImmediate(() => setImmediate(r)); });

test('whoever watches a board is told of every kind of change to it, once per call, and of no other board', async () => {
  const core = createCore({ db: openDb(':memory:') });
  const b = core.createBoard('ui', { name: 'Watched', stages: ['To do', 'Done'] });
  const other = core.createBoard('ui', { name: 'Other' });
  await told();
  const revs = [];
  const stop = core.watchBoard(b.id, (rev) => revs.push(rev));
  const tells = async (what, fn) => {
    const n = revs.length;
    const out = fn();
    await told();
    assert.equal(revs.length, n + 1, what);
    assert.equal(revs.at(-1), core.boardView('ui', b.id).rev, `${what}: the revision the board now has`);
    if (n) assert.ok(revs[n] > revs[n - 1], `${what}: a higher one`);
    return out;
  };
  const card = await tells('a new card', () => core.createCard('ui', b.id, { title: 'A', clientCardId: 'a' }));
  await tells('an edit', () => core.updateCard('ui', card.id, { title: 'B', version: 1 }));
  await tells('sent again and moved: one call', () => core.createCard('bot', b.id, { title: 'C', clientCardId: 'a', stage: 'Done' }));
  await tells('a new order in the same stage', () => core.moveCard('ui', card.id, { index: 0 }));
  await tells('a comment', () => core.commentCard('bot', card.id, 'hello'));
  await tells('settings', () => core.updateBoard('ui', b.id, { purpose: 'New' }));
  await tells('archiving a stage', () => core.archiveOlderThan('ui', b.id, core.getBoard('ui', b.id).stages[1].id, 0) && core.archiveCard('ui', card.id));

  const n = revs.length;
  core.createCard('ui', other.id, { title: 'Elsewhere' });
  assert.throws(() => core.updateCard('ui', card.id, { title: '', version: 99 }));
  await told();
  assert.equal(revs.length, n, 'another board, or a refused change');
  stop();
  core.createCard('ui', b.id, { title: 'Later' });
  await told();
  assert.equal(revs.length, n, 'not after it stops watching');
});

test('a board view holds more cards in the cells it is asked to', () => {
  const core = createCore({ db: openDb(':memory:') });
  const b = core.createBoard('ui', { name: 'Long', stages: ['To do', 'Done'] });
  for (let i = 0; i < 140; i++) core.createCard('ui', b.id, { title: `${i}`, stage: i % 2 ? 'Done' : 'To do' });
  const [todo] = b.stages;
  const count = (view, stage) => view.cells.find((c) => c.stageId === stage.id).cards.length;
  const view = core.boardView('ui', b.id, { shown: { [`${todo.id}:${b.lanes[0].id}`]: 65 } });
  assert.deepEqual(b.stages.map((s) => count(view, s)), [65, 60]);
});

// Opens a live update stream and hands over its messages one by one; null when it has ended.
async function listen(web, boardId) {
  const res = await fetch(`${web.base}/api/boards/${boardId}/events`, { headers: { cookie: web.jar.cookie } });
  if (res.status !== 200) return { status: res.status };
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let text = '';
  return {
    status: 200,
    type: res.headers.get('content-type'),
    async next() {
      for (;;) {
        const m = /data: (\d+)\n\n/.exec(text);
        if (m) { text = text.slice(m.index + m[0].length); return Number(m[1]); }
        const { value, done } = await reader.read();
        if (done) return null;
        text += value;
      }
    },
    close: () => reader.cancel(),
  };
}

test('the stream: needs a login, starts with the revision now, follows changes, and ends at logout', async () => {
  const core = createCore({ db: openDb(':memory:') });
  const b = core.createBoard('ui', { name: 'Open' });
  const web = await serve(core);
  try {
    assert.equal((await fetch(`${web.base}/api/boards/${b.id}/events`)).status, 401);
    assert.equal((await listen(web, 999)).status, 404);
    const stream = await listen(web, b.id);
    assert.match(stream.type, /^text\/event-stream/);
    const first = await stream.next();
    assert.equal(first, (await web.call('GET', `/api/boards/${b.id}/view`)).body.rev);
    core.createCard('bot', b.id, { title: 'From a client' });
    assert.ok(await stream.next() > first);
    const { cookie } = web.jar;
    await web.call('POST', '/api/auth/logout');
    core.createCard('bot', b.id, { title: 'After logout' });
    assert.deepEqual([await stream.next(), await stream.next()], [0, null], 'ended, without the revision');
    web.jar.cookie = cookie;
    assert.equal((await listen(web, b.id)).status, 401);
  } finally { web.close(); }
});

test('the stream of a board with a password: only while unlocked, and it does not keep the board unlocked', async () => {
  let clock = Date.now();
  const guard = createGuard({ delayMs: 0, now: () => clock });
  const core = createCore({ db: openDb(':memory:') });
  const b = core.createBoard('ui', { name: 'Shut' });
  core.setBoardPassword('ui', b.id, 'sesame');
  const web = await serve(core, { guard });
  try {
    assert.equal((await listen(web, b.id)).status, 423);
    await web.call('POST', `/api/boards/${b.id}/unlock`, { password: 'sesame' });
    const stream = await listen(web, b.id);
    await stream.next();
    clock += UNLOCK_IDLE_MS - 1000;
    core.createCard('bot', b.id, { title: 'One' });
    assert.ok(await stream.next());
    assert.equal((await web.call('GET', `/api/boards/${b.id}/view?live=1`)).status, 200);
    clock += 2000; // idle for 30 minutes, whatever arrived in between
    core.createCard('bot', b.id, { title: 'Two' });
    assert.deepEqual([await stream.next(), await stream.next()], [0, null]);
    assert.equal((await web.call('GET', `/api/boards/${b.id}/view?live=1`)).status, 423);
  } finally { web.close(); }
});

test('restoring a backup and stopping both end the streams, even with a change still to be told', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ema-live-'));
  const ema = openEma({ dataDir: dir, newGuard: () => createGuard({ delayMs: 0 }) });
  const web = await listenOn(ema.handler);
  try {
    const b = ema.core.createBoard('ui', { name: 'Kept' });
    const { name } = (await web.call('POST', '/api/backups')).body;
    const before = await listen(web, b.id);
    const rev = await before.next();
    ema.core.createCard('ui', b.id, { title: 'Lost in the restore' });
    assert.equal((await web.call('POST', `/api/backups/${name}/restore`, { password: LOGIN.password })).status, 200);
    while (await before.next() !== null); // the stream ends
    await web.call('POST', '/api/auth/login', LOGIN);
    const after = await listen(web, b.id);
    assert.ok(await after.next() !== rev, 'the board on screen is out of date');
    ema.core.createCard('ui', b.id, { title: 'As it stops' });
    ema.close();
    assert.equal(await after.next(), null);
    await told();
  } finally {
    web.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});
