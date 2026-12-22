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

test('a failing migration rolls back and is not recorded', () => {
  const file = path.join(tmp(), 'ema.db');
  const bad = loadMigrations(migrationsDir({ '001-a.sql': 'CREATE TABLE a (x); CREATE TABLE a (x);' }));
  assert.throws(() => openDb(file, { migrations: bad }), /already exists/);
  const db = openDb(file, { migrations: loadMigrations(migrationsDir({ '001-a.sql': 'CREATE TABLE a (x);' })) });
  assert.deepEqual(applied(db).map((m) => m.id), [1]);
  closeDb(db);
});

test('a migration file without a number is refused', () => {
  assert.throws(() => loadMigrations(migrationsDir({ '1-a.sql': '' })), /should look like/);
});

test('a fresh database has the default user', () => {
  const db = openDb(':memory:');
  assert.deepEqual(db.prepare('SELECT id, name, login FROM user').all(), [{ id: 1, name: 'Owner', login: null }]);
});

// A database that came up through the migrations the baseline replaced: ids 1 to upTo recorded, under other names.
const recordOld = (file, upTo) => {
  const db = openDb(file, { migrations: [{ id: 1, name: 'old-1.sql', sql: '' }] });
  for (let id = 2; id <= upTo; id++) db.prepare('INSERT INTO schema_migration VALUES (?, ?, ?)').run(id, `old-${id}.sql`, 'then');
  closeDb(db);
};

test('a database already at the baseline skips it and gets only the later migrations', () => {
  const file = path.join(tmp(), 'ema.db');
  recordOld(file, 13);
  const ms = loadMigrations(migrationsDir({ '013-baseline.sql': 'CREATE TABLE never_run (x);', '014-b.sql': 'CREATE TABLE b (y);' }));
  const db = openDb(file, { migrations: ms });
  assert.deepEqual(applied(db).slice(-2).map((m) => m.name), ['old-13.sql', '014-b.sql']);
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((t) => t.name);
  assert.ok(tables.includes('b') && !tables.includes('never_run'));
  closeDb(db);
});

test('a database from before the baseline is refused and left alone', () => {
  const file = path.join(tmp(), 'ema.db');
  recordOld(file, 12);
  assert.throws(() => openDb(file), /older than 0\.14\.0 \(migration 12\)\. Open it with Ema 0\.15\.0 first/);
  const db = new Database(file, { readonly: true });
  assert.equal(applied(db).length, 12);
  assert.ok(!db.prepare("SELECT name FROM sqlite_master WHERE name = 'board'").get());
  db.close();
});
