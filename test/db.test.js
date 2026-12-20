import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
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
  for (const t of ['board', 'stage', 'lane', 'field', 'card', 'comment', 'board_config', 'activity', 'user', 'session', 'token']) {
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
  closeDb(openDb(file, { migrations: loadMigrations(migrationsDir({ '001-a.sql': 'CREATE TABLE a (x);' })) }));
  const renamed = loadMigrations(migrationsDir({ '001-other.sql': 'CREATE TABLE a (x);' }));
  assert.throws(() => openDb(file, { migrations: renamed }), /applied as 001-a\.sql/);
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
});
