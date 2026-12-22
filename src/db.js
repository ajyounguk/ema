import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const MIGRATIONS_DIR = fileURLToPath(new URL('../migrations/', import.meta.url));

// Numbered migrations: 013-baseline.sql (the whole schema), then 014-some-name.sql and on. The ones a database doesn't
// have yet are applied in order at start-up, each in its own transaction, and recorded in schema_migration.
export function loadMigrations(dir = MIGRATIONS_DIR) {
  return fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort().map((name) => {
    const m = /^(\d{3})-/.exec(name);
    if (!m) throw new Error(`migration file name "${name}" should look like 014-some-name.sql`);
    return { id: Number(m[1]), name, sql: fs.readFileSync(path.join(dir, name), 'utf8') };
  });
}

// `beforeUpgrade(db)` runs before the migrations of a database that already has data; if it throws, nothing is changed.
export function openDb(file, { migrations = loadMigrations(), beforeUpgrade } = {}) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  try {
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
    migrate(db, migrations, file, beforeUpgrade);
  } catch (e) {
    db.close();
    throw e;
  }
  return db;
}

function migrate(db, migrations, file, beforeUpgrade) {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migration (
    id         INTEGER PRIMARY KEY,
    name       TEXT NOT NULL,
    applied_at TEXT NOT NULL
  )`);
  const newest = db.prepare('SELECT max(id) FROM schema_migration').pluck().get() ?? 0;
  const baseline = migrations[0].id;
  const known = migrations.at(-1).id;
  if (newest > known) {
    throw new Error(`${file} was written by a newer version of Ema (migration ${newest}; this version knows ${known}). `
      + 'Run the newer version, or restore a backup from before the upgrade.');
  }
  if (newest && newest < baseline) {
    throw new Error(`${file} is from an Ema older than 0.14.0 (migration ${newest}). Open it with Ema 0.15.0 first.`);
  }
  const record = db.prepare('INSERT INTO schema_migration (id, name, applied_at) VALUES (?, ?, ?)');
  const pending = migrations.filter((m) => m.id > newest);
  if (!pending.length) return;
  if (newest) beforeUpgrade?.(db);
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
