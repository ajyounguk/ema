import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { createCore, checkPassword, hashPassword } from '../src/core.js';
import { createGuard } from '../src/guard.js';
import { serve, LOGIN } from './web.js';

test('passwords are salted scrypt hashes', () => {
  const h = hashPassword('correct horse');
  assert.match(h, /^scrypt\$16384\$8\$1\$[\w-]+\$[\w-]+$/);
  assert.notEqual(h, hashPassword('correct horse'), 'salted');
  assert.equal(checkPassword('correct horse', h), true);
  assert.equal(checkPassword('Correct horse', h), false);
  assert.equal(checkPassword(undefined, h), false);
});

test('login: set up on the first visit, then required for every API call but /health and /api/auth', async () => {
  const core = createCore({ db: openDb(':memory:') });
  const web = await serve(core, { setUp: false });
  const { call } = web;
  try {
    assert.deepEqual((await call('GET', '/api/auth')).body, { setUp: false, loggedIn: false });
    assert.equal((await call('GET', '/api/boards')).status, 401);
    assert.equal((await call('GET', '/health')).status, 200);
    assert.equal((await call('POST', '/api/auth/setup', { login: 'andy', password: 'short' })).status, 400);
    assert.equal((await call('POST', '/api/auth/setup', { login: 'has space', password: 'long enough' })).status, 400);
    const setup = await call('POST', '/api/auth/setup', LOGIN);
    assert.equal(setup.status, 201);
    assert.match(setup.headers.get('set-cookie'), /^ema_session=[\w-]+; Path=\/; HttpOnly; SameSite=Strict; Max-Age=2592000$/);
    assert.deepEqual((await call('GET', '/api/auth')).body, { setUp: true, loggedIn: true, login: 'andy' });
    assert.equal((await call('GET', '/api/boards')).status, 200);
    assert.equal((await call('POST', '/api/auth/setup', { login: 'eve', password: 'take it over' }, { as: {} })).status, 400, 'only once');
    assert.equal(core.getActivity('ui').find((a) => a.action === 'login.set-up').detail.login, 'andy');
    assert.equal(JSON.stringify(core.getActivity('ui')).includes(LOGIN.password), false, 'the password is never logged');

    // Another browser: wrong password refused, right one (login case-insensitive) gets its own session.
    const other = {};
    assert.equal((await call('POST', '/api/auth/login', { login: 'andy', password: 'nope' }, { as: other })).status, 400);
    assert.equal((await call('POST', '/api/auth/login', { login: 'ANDY', password: LOGIN.password }, { as: other })).status, 200);
    assert.equal((await call('GET', '/api/boards', undefined, { as: other })).status, 200);
    // Logout ends that browser's session only.
    await call('POST', '/api/auth/logout', undefined, { as: other });
    assert.equal(other.cookie, '');
    assert.equal((await call('GET', '/api/boards')).status, 200);
  } finally { web.close(); }
});

test('login: changing the password ends every other session; the reset script forgets the login', async () => {
  const core = createCore({ db: openDb(':memory:') });
  const web = await serve(core);
  const { call } = web;
  try {
    const other = {};
    await call('POST', '/api/auth/login', LOGIN, { as: other });
    assert.equal((await call('POST', '/api/auth/password', { current: 'wrong', password: 'a new password' })).status, 400);
    assert.equal((await call('POST', '/api/auth/password', { current: LOGIN.password, password: 'a new password' })).status, 200);
    assert.equal((await call('GET', '/api/boards')).status, 200, 'this browser got a new session');
    assert.equal((await call('GET', '/api/boards', undefined, { as: other })).status, 401, 'the other one is logged out');
    assert.equal((await call('POST', '/api/auth/login', { login: 'andy', password: 'a new password' }, { as: other })).status, 200);

    core.resetLogin();
    assert.equal((await call('GET', '/api/boards')).status, 401);
    assert.deepEqual((await call('GET', '/api/auth')).body, { setUp: false, loggedIn: false });
  } finally { web.close(); }
});

test('login: sessions expire after 30 days unused, and are pushed on while in use', () => {
  let clock = new Date('2026-12-20T10:00:00Z');
  const core = createCore({ db: openDb(':memory:'), now: () => clock });
  const { secret } = core.setupLogin(LOGIN);
  clock = new Date('2027-01-15T10:00:00Z'); // 26 days on: still in, and pushed on
  assert.equal(core.session(secret).login, 'andy');
  clock = new Date('2027-02-10T10:00:00Z'); // 26 more days
  assert.ok(core.session(secret));
  clock = new Date('2027-03-20T10:00:00Z'); // 38 days unused
  assert.equal(core.session(secret), null);
  assert.equal(core.session('made-up'), null);
});

test('login: wrong guesses are throttled (5, then a pause)', async () => {
  let clock = 0;
  const core = createCore({ db: openDb(':memory:') });
  const web = await serve(core, { guard: createGuard({ delayMs: 0, now: () => clock }) });
  try {
    const guess = (password) => web.call('POST', '/api/auth/login', { login: 'andy', password }, { as: {} });
    for (let i = 0; i < 5; i++) assert.equal((await guess('nope')).status, 400);
    const blocked = await guess(LOGIN.password);
    assert.equal(blocked.status, 429, 'even the right password waits');
    assert.equal(blocked.headers.get('retry-after'), '300');
    clock += 5 * 60 * 1000 + 1;
    assert.equal((await guess(LOGIN.password)).status, 200);
  } finally { web.close(); }
});

test('changing the password: wrong guesses are throttled, together with those for deleting a board', async () => {
  let clock = 0;
  const core = createCore({ db: openDb(':memory:') });
  const web = await serve(core, { guard: createGuard({ delayMs: 0, now: () => clock }) });
  try {
    const b = core.createBoard('ui', { name: 'Tasks' });
    const change = (current) => web.call('POST', '/api/auth/password', { current, password: 'a new password' });
    for (let i = 0; i < 4; i++) assert.equal((await change('nope')).status, 400);
    assert.equal((await web.call('DELETE', `/api/boards/${b.id}`, { password: 'nope' })).status, 403);
    assert.equal((await change(LOGIN.password)).status, 429, 'even the right password waits');
    assert.equal((await web.call('DELETE', `/api/boards/${b.id}`, { password: LOGIN.password })).status, 429);
    clock += 5 * 60 * 1000 + 1;
    assert.equal((await change(LOGIN.password)).status, 200);
  } finally { web.close(); }
});

test('deleting a board needs the login password, checked on the server and throttled', async () => {
  let clock = 0;
  const core = createCore({ db: openDb(':memory:') });
  const web = await serve(core, { guard: createGuard({ delayMs: 0, now: () => clock }) });
  try {
    const b = core.createBoard('ui', { name: 'Presents' });
    core.setBoardPassword('ui', b.id, 'sleigh');
    await web.call('POST', `/api/boards/${b.id}/unlock`, { password: 'sleigh' });
    const del = (body, query = '') => web.call('DELETE', `/api/boards/${b.id}${query}`, body);
    assert.equal((await del(undefined, '?confirm=1')).status, 403, 'the cookie alone is not enough');
    for (const body of [{ confirm: true }, { password: 'nope' }, { password: 'sleigh' }, { password: 'Presents' }]) {
      const r = await del(body);
      assert.equal(r.status, 403, JSON.stringify(body));
      assert.equal(r.body.error, 'forbidden');
    }
    assert.equal((await del({ password: LOGIN.password })).status, 429, 'after 5 wrong tries even the right one waits');
    assert.equal(core.getBoard('ui', b.id).name, 'Presents', 'still there');
    clock += 5 * 60 * 1000 + 1;
    assert.equal((await del({ password: LOGIN.password })).status, 200);
    assert.throws(() => core.getBoard('ui', b.id), (e) => e.code === 'not_found');
  } finally { web.close(); }
});

test('board passwords: a locked board shows its name only until this session unlocks it', async () => {
  const core = createCore({ db: openDb(':memory:') });
  const web = await serve(core);
  const { call } = web;
  try {
    const open = core.createBoard('ui', { name: 'Tasks' });
    const b = core.createBoard('ui', { name: 'Presents', purpose: 'Christmas', stages: ['Ideas', 'Bought'] });
    const card = core.createCard('ui', b.id, { title: 'Made-up gift' });
    assert.throws(() => core.setBoardPassword('ci-agent', b.id, 'secret'), /web UI only/);
    assert.throws(() => core.setBoardPassword('ui', b.id, 'abc'), /at least 4/);
    core.setBoardPassword('ui', b.id, 'sleigh');
    assert.equal(core.getActivity('ui', { boardId: b.id })[0].action, 'board.password-set');

    const list = (await call('GET', '/api/boards')).body;
    assert.deepEqual(list.find((x) => x.id === b.id), { id: b.id, name: 'Presents', archived: false, locked: true });
    assert.equal(list.find((x) => x.id === open.id).cards, 0);
    for (const [method, url] of [['GET', `/api/boards/${b.id}`], ['GET', `/api/boards/${b.id}/view`], ['GET', `/api/boards/${b.id}/export`],
      ['GET', `/api/cards/${card.id}`], ['POST', `/api/cards/${card.id}/comments`], ['GET', `/api/activity?board=${b.id}`],
      ['PUT', `/api/boards/${b.id}/password`], ['DELETE', `/api/boards/${b.id}`]]) {
      const r = await call(method, url, method === 'GET' ? undefined : { body: 'x' });
      assert.equal(r.status, 423, `${method} ${url}`);
      assert.equal(r.body.error, 'locked');
    }
    assert.ok((await call('GET', '/api/activity')).body.every((a) => a.boardId !== b.id), 'its activity is hidden too');

    assert.equal((await call('POST', `/api/boards/${b.id}/unlock`, { password: 'nope' })).status, 400);
    assert.equal((await call('POST', `/api/boards/${b.id}/unlock`, { password: 'sleigh' })).status, 200);
    assert.equal((await call('GET', `/api/cards/${card.id}`)).status, 200);
    assert.equal((await call('GET', '/api/boards')).body.find((x) => x.id === b.id).purpose, 'Christmas');

    // Another browser of the same login still needs the password.
    const other = {};
    await call('POST', '/api/auth/login', LOGIN, { as: other });
    assert.equal((await call('GET', `/api/boards/${b.id}`, undefined, { as: other })).status, 423);
    await call('POST', `/api/boards/${b.id}/unlock`, { password: 'sleigh' }, { as: other });

    // Changing the password: this browser stays unlocked, the other is locked again.
    const changed = await call('PUT', `/api/boards/${b.id}/password`, { password: 'reindeer' });
    assert.equal(changed.body.locked, true);
    assert.equal((await call('GET', `/api/boards/${b.id}`)).status, 200);
    assert.equal((await call('GET', `/api/boards/${b.id}`, undefined, { as: other })).status, 423);

    // Lock it again by hand; then clear the password.
    await call('POST', `/api/boards/${b.id}/lock`);
    assert.equal((await call('GET', `/api/boards/${b.id}`)).status, 423);
    await call('POST', `/api/boards/${b.id}/unlock`, { password: 'reindeer' });
    assert.equal((await call('PUT', `/api/boards/${b.id}/password`, { password: null })).body.locked, false);
    assert.equal((await call('GET', `/api/boards/${b.id}`, undefined, { as: other })).status, 200);
  } finally { web.close(); }
});

test('board passwords: not part of the setup, not exported, no hurdle for MCP tokens, cleared by the script', () => {
  const core = createCore({ db: openDb(':memory:') });
  const b = core.createBoard('ui', { name: 'Presents' });
  const v = b.configVersion;
  core.setBoardPassword('ui', b.id, 'sleigh');
  assert.equal(core.getBoard('ui', b.id).configVersion, v, 'no new setup version');
  assert.equal(core.rollbackConfig('ui', b.id, v).locked, true, 'a rollback keeps the password');
  assert.equal(JSON.stringify(core.exportBoard('ui', b.id)).includes('scrypt'), false);
  assert.equal(core.createCard('elves', b.id, { title: 'Made-up gift' }).title, 'Made-up gift', 'tokens are scoped by board instead');
  assert.equal(core.checkBoardPassword(b.id, 'sleigh'), true);
  assert.equal(core.clearBoardPassword('presents').locked, false);
  assert.throws(() => core.clearBoardPassword('Nope'), /no board/);
});

test('board passwords: wrong guesses are throttled per session and board', async () => {
  let clock = 0;
  const core = createCore({ db: openDb(':memory:') });
  const web = await serve(core, { guard: createGuard({ delayMs: 0, now: () => clock }) });
  try {
    const b = core.createBoard('ui', { name: 'Presents' });
    core.setBoardPassword('ui', b.id, 'sleigh');
    for (let i = 0; i < 5; i++) await web.call('POST', `/api/boards/${b.id}/unlock`, { password: 'nope' });
    assert.equal((await web.call('POST', `/api/boards/${b.id}/unlock`, { password: 'sleigh' })).status, 429);
    clock += 30 * 60 * 1000; // past the pause
    assert.equal((await web.call('POST', `/api/boards/${b.id}/unlock`, { password: 'sleigh' })).status, 200);
    clock += 31 * 60 * 1000; // unused for over 30 minutes: locked again
    assert.equal((await web.call('GET', `/api/boards/${b.id}`)).status, 423);
  } finally { web.close(); }
});
