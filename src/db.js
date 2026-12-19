import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const MIGRATIONS_DIR = fileURLToPath(new URL('../migrations/', import.meta.url));

// Numbered migrations: migrations/001-name.sql, 002-name.sql, … applied in order at start-up, each in its own
// transaction, and recorded in schema_migration. A database that has a migration this code doesn't know is refused.
export function loadMigrations(dir = MIGRATIONS_DIR) {
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
  return files.map((name, i) => {
    const m = /^(\d{3})-[a-z0-9-]+\.sql$/.exec(name);
    if (!m) throw new Error(`migration file name "${name}" should look like 001-some-name.sql`);
    if (Number(m[1]) !== i + 1) throw new Error(`migrations must be numbered 001, 002, … without gaps (found ${name})`);
    return { id: i + 1, name, sql: fs.readFileSync(path.join(dir, name), 'utf8') };
  });
}

export function openDb(file, { migrations = loadMigrations() } = {}) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  try {
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
    migrate(db, migrations, file);
  } catch (e) {
    db.close();
    throw e;
  }
  return db;
}

function migrate(db, migrations, file) {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migration (
    id         INTEGER PRIMARY KEY,
    name       TEXT NOT NULL,
    applied_at TEXT NOT NULL
  )`);
  const applied = db.prepare('SELECT id, name FROM schema_migration ORDER BY id').all();
  const known = migrations.length;
  const newest = applied.at(-1)?.id ?? 0;
  if (newest > known) {
    throw new Error(`${file} was written by a newer version of Ema (migration ${newest}; this version knows ${known}). `
      + 'Run the newer version, or restore a backup from before the upgrade.');
  }
  for (const a of applied) {
    if (migrations[a.id - 1].name !== a.name) {
      throw new Error(`${file}: migration ${a.id} was applied as ${a.name} but this version has ${migrations[a.id - 1].name}`);
    }
  }
  const record = db.prepare('INSERT INTO schema_migration (id, name, applied_at) VALUES (?, ?, ?)');
  const pending = migrations.slice(newest);
  if (!pending.length) return;
  // Foreign keys off while migrating, so a migration can rebuild a table (the SQLite way: create, copy, drop,
  // rename) without the drop cascading. The pragma can't change inside a transaction, hence out here; each migration
  // must still leave every reference intact, checked before it commits.
  db.pragma('foreign_keys = OFF');
  try {
    for (const m of pending) {
      db.transaction(() => {
        db.exec(m.sql);
        const broken = db.pragma('foreign_key_check');
        if (broken.length) throw new Error(`migration ${m.name} left ${broken.length} broken references (first: ${broken[0].table} → ${broken[0].parent})`);
        record.run(m.id, m.name, new Date().toISOString());
      })();
    }
  } finally {
    db.pragma('foreign_keys = ON');
  }
}

// On stop: fold the WAL back into the main file, so a copy of a stopped container's data is complete.
export function closeDb(db) {
  if (!db.open) return;
  db.pragma('wal_checkpoint(TRUNCATE)');
  db.close();
}
