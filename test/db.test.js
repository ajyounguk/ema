import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { openDb, closeDb, loadMigrations } from '../src/db.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ema-test-'));
const applied = (db) => db.prepare('SELECT id, name FROM schema_migration ORDER BY id').all();

function migrationsDir(files) {
  const dir = tmp();
  for (const [name, sql] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), sql);
  return dir;
}

test('a fresh database gets every migration, recorded in order', () => {
  const db = openDb(':memory:');
  assert.deepEqual(applied(db).map((m) => m.name), loadMigrations().map((m) => m.name));
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((t) => t.name);
  for (const t of ['board', 'stage', 'lane', 'field', 'card', 'comment', 'board_config', 'history', 'user', 'session', 'token']) {
    assert.ok(tables.includes(t), `table ${t}`);
  }
});

test('reopening applies only the new migrations', () => {
  const file = path.join(tmp(), 'ema.db');
  const v1 = loadMigrations(migrationsDir({ '001-a.sql': 'CREATE TABLE a (x);' }));
  closeDb(openDb(file, { migrations: v1 }));
  const v2 = loadMigrations(migrationsDir({ '001-a.sql': 'CREATE TABLE a (x);', '002-b.sql': 'CREATE TABLE b (y);' }));
  const db = openDb(file, { migrations: v2 });
  assert.deepEqual(applied(db).map((m) => m.id), [1, 2]);
  closeDb(db);
});

test('a database from a newer version is refused and left alone', () => {
  const file = path.join(tmp(), 'ema.db');
  const v2 = loadMigrations(migrationsDir({ '001-a.sql': 'CREATE TABLE a (x);', '002-b.sql': 'CREATE TABLE b (y);' }));
  closeDb(openDb(file, { migrations: v2 }));
  const v1 = loadMigrations(migrationsDir({ '001-a.sql': 'CREATE TABLE a (x);' }));
  assert.throws(() => openDb(file, { migrations: v1 }), /newer version of Ema \(migration 2; this version knows 1\)/);
});

test('a renamed migration is refused', () => {
  const file = path.join(tmp(), 'ema.db');
  // (After the first file: the first is the baseline, whose name is not checked.)
  closeDb(openDb(file, { migrations: loadMigrations(migrationsDir({ '001-a.sql': 'CREATE TABLE a (x);', '002-b.sql': 'CREATE TABLE b (y);' })) }));
  const renamed = loadMigrations(migrationsDir({ '001-a.sql': 'CREATE TABLE a (x);', '002-other.sql': 'CREATE TABLE b (y);' }));
  assert.throws(() => openDb(file, { migrations: renamed }), /applied as 002-b\.sql/);
});

test('a failing migration rolls back and is not recorded', () => {
  const file = path.join(tmp(), 'ema.db');
  const bad = loadMigrations(migrationsDir({ '001-a.sql': 'CREATE TABLE a (x); CREATE TABLE a (x);' }));
  assert.throws(() => openDb(file, { migrations: bad }), /already exists/);
  const db = openDb(file, { migrations: loadMigrations(migrationsDir({ '001-a.sql': 'CREATE TABLE a (x);' })) });
  assert.deepEqual(applied(db).map((m) => m.id), [1]);
  closeDb(db);
});

test('migration files must be numbered without gaps', () => {
  assert.throws(() => loadMigrations(migrationsDir({ '001-a.sql': '', '003-c.sql': '' })), /without gaps/);
  assert.throws(() => loadMigrations(migrationsDir({ '1-a.sql': '' })), /should look like/);
  assert.throws(() => loadMigrations(migrationsDir({ '009-a.sql': '', '011-c.sql': '' })), /numbered on from 009 without gaps/);
});

// The baseline: the first file's number is where the chain starts (012, the 0.13.0 squash).
const recordOld = (file, upTo) => {
  // A database that came up through the squashed migrations: their names recorded, ids 1 to upTo.
  const db = openDb(file, { migrations: loadMigrations(migrationsDir({ '001-old.sql': 'CREATE TABLE a (x);' })) });
  db.prepare('DELETE FROM schema_migration').run();
  for (let id = 1; id <= upTo; id++) db.prepare('INSERT INTO schema_migration VALUES (?, ?, ?)').run(id, `${String(id).padStart(3, '0')}-old-${id}.sql`, 'then');
  closeDb(db);
};

test('the shipped migrations start at the 012 baseline, and a fresh database records it', () => {
  const ms = loadMigrations();
  assert.equal(ms[0].name, '012-baseline.sql');
  const db = openDb(':memory:');
  assert.deepEqual(applied(db).map((m) => m.id), ms.map((m) => m.id));
  assert.deepEqual(db.prepare('SELECT id, name, login FROM user').all(), [{ id: 1, name: 'Owner', login: null }]);
});

test('a database that came up through the squashed migrations is at the baseline: only later ones run', () => {
  const file = path.join(tmp(), 'ema.db');
  recordOld(file, 9);
  const ms = loadMigrations(migrationsDir({ '009-baseline.sql': 'CREATE TABLE never_run (x);', '010-b.sql': 'CREATE TABLE b (y);' }));
  const db = openDb(file, { migrations: ms });
  assert.deepEqual(applied(db).map((m) => m.id), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((t) => t.name);
  assert.ok(tables.includes('b') && !tables.includes('never_run'));
  closeDb(db);
  // After the baseline, names are checked again.
  const renamed = loadMigrations(migrationsDir({ '009-baseline.sql': '', '010-other.sql': '' }));
  assert.throws(() => openDb(file, { migrations: renamed }), /applied as 010-b\.sql/);
});

test('a database from before the baseline is refused and left alone', () => {
  const file = path.join(tmp(), 'ema.db');
  recordOld(file, 6);
  const ms = loadMigrations(migrationsDir({ '009-baseline.sql': 'CREATE TABLE z (x);' }));
  assert.throws(() => openDb(file, { migrations: ms }), /older than 0\.13\.0 \(migration 6\)\. Open it with Ema 0\.13\.0 first/);
  const db = new Database(file, { readonly: true });
  assert.deepEqual(applied(db).map((m) => m.id), [1, 2, 3, 4, 5, 6]);
  assert.ok(!db.prepare("SELECT name FROM sqlite_master WHERE name = 'z'").get());
  db.close();
});
