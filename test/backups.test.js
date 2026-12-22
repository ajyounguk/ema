import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { openDb, closeDb, loadMigrations } from '../src/db.js';
import { createCore } from '../src/core.js';
import { version } from '../src/app.js';
import { createGuard } from '../src/guard.js';
import { openEma } from '../src/ema.js';
import { listen, LOGIN } from './web.js';

const PW = { password: LOGIN.password };
// An Ema in a folder of its own, served over HTTP, with a clock the test can move. Everything goes when the test ends.
async function ema(t, { setUp = true, at = '2026-12-22T14:00:00', dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ema-backups-')) } = {}) {
  const clock = { now: new Date(at) }; // local time, like the daily hour
  const it = openEma({ dataDir, now: () => clock.now, newGuard: () => createGuard({ delayMs: 0 }) });
  const web = await listen(it.handler, { setUp });
  t.after(() => { web.close(); it.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });
  return { it, dataDir, clock, call: web.call, base: web.base, kinds: async () => (await web.call('GET', '/api/backups')).body.backups.map((b) => b.kind) };
}
const titles = (core, boardId) => core.listCards('ui', boardId).cards.map((c) => c.title).sort();

test('back up, change things, restore: everything is as it was, and the restore can be undone', async (t) => {
  const { it, call, kinds, dataDir } = await ema(t);
  const b = it.core.createBoard('ui', { name: 'Tasks' });
  it.core.createCard('ui', b.id, { title: 'Before' });
  it.core.setBoardPassword('ui', b.id, 'sleigh');
  const token = it.core.createToken('ui', { name: 'helper', access: 'read' });

  const made = await call('POST', '/api/backups');
  assert.equal(made.status, 201);
  assert.deepEqual([made.body.kind, made.body.boards, made.body.cards, made.body.version], ['manual', 1, 1, version]);
  assert.deepEqual(fs.readdirSync(path.join(dataDir, 'backups')), [made.body.name], 'one file, nothing left beside it');

  it.core.createCard('ui', b.id, { title: 'After' });
  it.core.revokeToken('ui', token.id);
  await call('POST', '/api/auth/password', { current: LOGIN.password, password: 'a newer password' });
  assert.equal((await call('POST', `/api/backups/${made.body.name}/restore`, PW)).status, 403, "today's password, not the backup's");
  assert.deepEqual(titles(it.core, b.id), ['After', 'Before']);
  assert.equal((await call('POST', `/api/backups/${made.body.name}/restore`, { password: 'a newer password' })).status, 200);

  assert.equal((await call('GET', '/api/boards')).status, 401, 'logged out');
  assert.equal((await call('POST', '/api/auth/login', { ...LOGIN, password: 'a newer password' })).status, 400);
  assert.equal((await call('POST', '/api/auth/login', LOGIN)).status, 200, "the backup's password");
  assert.deepEqual(titles(it.core, b.id), ['Before']);
  assert.equal((await call('GET', `/api/boards/${b.id}`)).status, 423, 'its board password is back, and it is locked');
  assert.ok(it.core.authenticate(token.secret), 'so is the token');
  assert.equal(it.core.getHistory('ui')[0].action, 'app.restored');

  assert.deepEqual((await kinds()).sort(), ['manual', 'restore']);
  const safety = (await call('GET', '/api/backups')).body.backups.find((x) => x.kind === 'restore');
  assert.equal((await call('POST', `/api/backups/${safety.name}/restore`, PW)).status, 200);
  assert.deepEqual(titles(it.core, b.id), ['After', 'Before']);
  assert.deepEqual(fs.readdirSync(dataDir).filter((f) => !/^(backups|ema\.db(-wal|-shm)?)$/.test(f)), [], 'no working files left');
});

test('download asks for the login password and gives a file that restores on a new Ema, without logging in', async (t) => {
  const one = await ema(t);
  const b = one.it.core.createBoard('ui', { name: 'Trips' });
  one.it.core.createCard('ui', b.id, { title: 'Tram ride' });
  const { name } = (await one.call('POST', '/api/backups')).body;
  assert.equal((await one.call('POST', `/api/backups/${name}/download`, {})).status, 403);
  const file = await one.call('POST', `/api/backups/${name}/download`, PW);
  assert.equal(file.status, 200);
  assert.match(file.headers.get('content-disposition'), new RegExp(`filename="?${name}`));

  const two = await ema(t, { setUp: false });
  assert.equal((await two.call('GET', '/api/auth')).body.canRestore, true);
  const up = (await two.call('POST', '/api/auth/restore', file.bytes)).body;
  assert.deepEqual([up.boards, up.cards, up.version], [1, 1, version]);
  assert.equal((await two.call('POST', `/api/auth/restore/${up.id}`)).status, 200);
  assert.deepEqual((await two.call('GET', '/api/auth')).body, { setUp: true, loggedIn: false, canRestore: false });
  await two.call('POST', '/api/auth/login', LOGIN);
  assert.deepEqual(titles(two.it.core, b.id), ['Tram ride']);
  assert.deepEqual(await two.kinds(), [], 'there was nothing to keep a copy of');
  assert.deepEqual(fs.readdirSync(path.join(two.dataDir, 'backups')), [], 'the upload is gone');
});

test('restoring without a login is only for an empty Ema, even after a login reset', async (t) => {
  const { it, call } = await ema(t);
  for (const url of ['/api/auth/restore', '/api/auth/restore/0123456789abcdef01234567']) assert.equal((await call('POST', url, Buffer.from('x'), { as: {} })).status, 401);
  it.core.createBoard('ui', { name: 'Tasks' });
  it.core.resetLogin();
  assert.deepEqual((await call('GET', '/api/auth')).body, { setUp: false, loggedIn: false, canRestore: false });
  assert.equal((await call('POST', '/api/auth/restore', Buffer.from('x'))).status, 401);
});

test('backups need a login and the admin', async (t) => {
  const { it, call, dataDir } = await ema(t);
  for (const [m, url] of [['GET', '/api/backups'], ['POST', '/api/backups'], ['POST', '/api/uploads'], ['POST', '/api/export']]) {
    assert.equal((await call(m, url, undefined, { as: {} })).status, 401, `${m} ${url}`);
  }
  assert.equal((await call('GET', '/api/auth')).body.admin, true);
  const db = new Database(path.join(dataDir, 'ema.db'));
  db.prepare('UPDATE user SET admin = 0').run();
  db.close();
  for (const [m, url] of [['GET', '/api/backups'], ['POST', '/api/backups'], ['POST', '/api/uploads'], ['POST', '/api/export']]) {
    assert.equal((await call(m, url, m === 'GET' ? undefined : PW)).status, 403, `${m} ${url}`);
  }
  assert.throws(() => it.core.checkAdmin('ci-agent'), /web UI only/);
});

test('a file that can’t be restored is refused, says why, and changes nothing', async (t) => {
  const { it, call, dataDir } = await ema(t);
  const b = it.core.createBoard('ui', { name: 'Tasks' });
  const { name } = (await call('POST', '/api/backups')).body;
  const good = path.join(dataDir, 'backups', name);
  const changed = (sql) => {
    const f = path.join(dataDir, 'changed.db');
    fs.copyFileSync(good, f);
    const db = new Database(f); db.exec(sql); db.close();
    const bytes = fs.readFileSync(f); fs.rmSync(f);
    return bytes;
  };
  const cut = fs.readFileSync(good).fill(7, 4096, 40960);
  for (const [bytes, why] of [
    [Buffer.from('hello'), /isn’t an Ema backup/], [Buffer.alloc(0), /isn’t an Ema backup/],
    [Buffer.from('{ "format": "ema-boards" }'), /JSON export/],
    [changed("INSERT INTO schema_migration VALUES (999, '999-later.sql', 'then')"), /newer version/],
    [changed('DELETE FROM schema_migration WHERE id >= 13; INSERT INTO schema_migration VALUES (12, \'old\', \'then\')'), /older than 0\.14\.0/],
    [changed('DROP TABLE card'), /isn’t an Ema backup/],
    [changed('CREATE TRIGGER sneaky AFTER INSERT ON card BEGIN DELETE FROM board; END'), /has been changed/],
    [cut, /damaged/],
  ]) {
    const r = await call('POST', '/api/uploads', bytes);
    assert.equal(r.status, 400, String(why));
    assert.match(r.body.message, why);
  }
  assert.equal((await call('POST', '/api/uploads', { not: 'a file' })).status, 400);
  assert.equal((await call('POST', '/api/uploads/0123456789abcdef01234567/restore', PW)).status, 404);
  for (const bad of ['..%2Fema.db', 'ema.db', 'ema-2026-01-01T000000Z-daily.db']) assert.equal((await call('POST', `/api/backups/${bad}/restore`, PW)).status, 404, bad);
  assert.equal(it.core.getBoard('ui', b.id).name, 'Tasks');
  assert.deepEqual(fs.readdirSync(path.join(dataDir, 'backups')), [name]);
});

test('a backup that passes the checks but doesn’t run is dropped before the database is touched', async (t) => {
  const { it, call, dataDir } = await ema(t);
  const b = it.core.createBoard('ui', { name: 'Tasks' });
  const { name } = (await call('POST', '/api/backups')).body;
  const db = new Database(path.join(dataDir, 'backups', name));
  db.exec('ALTER TABLE card DROP COLUMN description; DROP TABLE comment');
  db.close();
  t.mock.method(console, 'error', () => {});
  assert.equal((await call('POST', `/api/backups/${name}/restore`, PW)).status, 500);
  assert.equal((await call('GET', `/api/boards/${b.id}`)).status, 200, 'still running, still logged in');
  assert.ok(!fs.existsSync(path.join(dataDir, 'ema.db.restoring')));
});

test('a restore that fails halfway goes back to how things were', async (t) => {
  const { it, call, dataDir, kinds } = await ema(t);
  const file = path.join(dataDir, 'ema.db');
  const b = it.core.createBoard('ui', { name: 'Tasks' });
  const { name } = (await call('POST', '/api/backups')).body;
  it.core.createCard('ui', b.id, { title: 'Since then' });
  t.mock.method(console, 'error', () => {});
  const real = fs.renameSync;
  for (const how of ['the swap is refused', 'the new database is ruined']) {
    let hits = 0;
    const mock = t.mock.method(fs, 'renameSync', (from, to) => {
      if (to !== file || hits++) return real(from, to);
      if (how === 'the swap is refused') throw Object.assign(new Error('busy'), { code: 'EBUSY' });
      real(from, to);
      fs.writeFileSync(file, 'ruined'.repeat(1000));
    });
    await call('POST', '/api/auth/login', LOGIN);
    assert.equal((await call('POST', `/api/backups/${name}/restore`, PW)).status, 500, how);
    mock.mock.restore();
    assert.deepEqual(titles(it.core, b.id), ['Since then'], how);
    assert.equal((await call('POST', '/api/auth/login', LOGIN)).status, 200, how);
  }
  assert.ok((await kinds()).includes('restore'));
});

test('daily: one a day from 03:00, a missed one is caught up, seven are kept, the others stay', async (t) => {
  const { it, clock, call, kinds } = await ema(t);
  it.daily();
  assert.deepEqual(await kinds(), [], 'no boards, nothing to back up');
  it.core.createBoard('ui', { name: 'Tasks' });
  await call('POST', '/api/backups');
  clock.now = new Date('2026-12-22T14:10:00');
  it.daily(); it.daily();
  assert.deepEqual(await kinds(), ['daily', 'manual'], 'missed at 03:00, so made now, once');
  clock.now = new Date('2026-12-23T02:59:00');
  it.daily();
  assert.equal((await kinds()).length, 2);
  for (let d = 23; d <= 31; d++) { clock.now = new Date(`2026-12-${d}T03:05:00`); it.daily(); }
  const list = (await call('GET', '/api/backups')).body;
  assert.equal(list.keepDaily, 7);
  assert.deepEqual(list.backups.map((x) => x.kind), [...Array(7).fill('daily'), 'manual']);
  assert.equal(list.backups[0].madeAt, clock.now.toISOString());
});

test('a daily backup that fails is reported, tried again an hour later, and forgotten once one works', async (t) => {
  const { it, clock, call, dataDir } = await ema(t);
  it.core.createBoard('ui', { name: 'Tasks' });
  const dir = path.join(dataDir, 'backups');
  t.mock.method(console, 'error', () => {});
  const real = fs.renameSync;
  const broken = t.mock.method(fs, 'renameSync', () => { throw Object.assign(new Error('no space'), { code: 'ENOSPC' }); });
  it.daily();
  assert.equal((await call('GET', '/api/backups')).body.failed.message, 'the disk is full');
  assert.deepEqual(fs.readdirSync(dir), [], 'no half-made file');
  broken.mock.mockImplementation(real);
  clock.now = new Date(clock.now.getTime() + 30 * 60000);
  it.daily();
  assert.equal((await call('GET', '/api/backups')).body.backups.length, 0);
  clock.now = new Date(clock.now.getTime() + 31 * 60000);
  it.daily();
  const after = (await call('GET', '/api/backups')).body;
  assert.deepEqual([after.backups.length, after.failed], [1, null]);
});

// A 0.15.0 database: the baseline, without anything later.
function older(dataDir) {
  const db = openDb(path.join(dataDir, 'ema.db'), { migrations: loadMigrations().filter((m) => m.id === 13) });
  db.prepare("INSERT INTO board (name, created_at, updated_at) VALUES ('Tasks', 'then', 'then')").run();
  closeDb(db);
}

test('an upgrade that changes the database keeps a copy from before it, and that copy can be restored', async (t) => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ema-backups-'));
  older(dataDir);
  const { it, call } = await ema(t, { dataDir });
  const [b, ...more] = (await call('GET', '/api/backups')).body.backups;
  assert.deepEqual([b.kind, b.version, b.boards, more.length], ['upgrade', version, 1, 0]);
  const copy = new Database(path.join(dataDir, 'backups', b.name), { readonly: true });
  assert.equal(copy.prepare('SELECT max(id) FROM schema_migration').pluck().get(), 13, 'from before');
  copy.close();
  assert.equal(it.core.isAdmin(1), true, 'the user it had is the admin');
  assert.equal((await call('POST', `/api/backups/${b.name}/restore`, PW)).status, 200);
  assert.equal(it.core.listBoards('ui')[0].name, 'Tasks');
  assert.equal(it.core.isAdmin(1), true, 'brought up to date on the way in');
});

test('no upgrade if the copy before it can’t be made', (t) => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ema-backups-'));
  t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  older(dataDir);
  fs.writeFileSync(path.join(dataDir, 'backups'), 'in the way');
  assert.throws(() => openEma({ dataDir }), /no upgrade without a backup first/);
  const db = new Database(path.join(dataDir, 'ema.db'), { readonly: true });
  assert.equal(db.prepare('SELECT max(id) FROM schema_migration').pluck().get(), 13);
  db.close();
});

test('a plain copy of ema.db can be restored too', async (t) => {
  const from = fs.mkdtempSync(path.join(os.tmpdir(), 'ema-backups-'));
  t.after(() => fs.rmSync(from, { recursive: true, force: true }));
  const db = openDb(path.join(from, 'ema.db'));
  createCore({ db }).createBoard('ui', { name: 'Copied' });
  closeDb(db);
  const { it, call } = await ema(t);
  const up = (await call('POST', '/api/uploads', fs.readFileSync(path.join(from, 'ema.db')))).body;
  assert.deepEqual([up.madeAt, up.boards, typeof up.lastChange], [null, 1, 'string']);
  assert.equal((await call('POST', `/api/uploads/${up.id}/restore`, PW)).status, 200);
  assert.equal(it.core.listBoards('ui')[0].name, 'Copied');
  assert.deepEqual((await call('GET', '/api/auth')).body.setUp, false, 'it had no login, so it asks for a new one');
});

test('deleting a backup', async (t) => {
  const { it, call, kinds } = await ema(t);
  it.core.createBoard('ui', { name: 'Tasks' });
  const a = (await call('POST', '/api/backups')).body, b = (await call('POST', '/api/backups')).body;
  assert.notEqual(a.name, b.name, 'two in the same second');
  assert.equal((await call('DELETE', `/api/backups/${a.name}`)).status, 200);
  assert.equal((await call('DELETE', `/api/backups/${a.name}`)).status, 404);
  assert.deepEqual(await kinds(), ['manual']);
});
