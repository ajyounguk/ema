import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const MIGRATIONS_DIR = fileURLToPath(new URL('../migrations/', import.meta.url));

// Numbered migrations: migrations/012-baseline.sql, 013-name.sql, … applied in order at start-up, each in its own
// transaction, and recorded in schema_migration. The first file is the baseline: the whole schema at the time older
// migrations were squashed into it (012, Ema 0.13.0). A new database runs everything from the baseline on; one that came
// up through the squashed migrations is at the baseline already. A database from before the baseline, or with a
// migration this code doesn't know, is refused.
export function loadMigrations(dir = MIGRATIONS_DIR) {
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
  if (!files.length) throw new Error(`no migrations in ${dir}`);
  let first;
  return files.map((name, i) => {
    const m = /^(\d{3})-[a-z0-9-]+\.sql$/.exec(name);
    if (!m) throw new Error(`migration file name "${name}" should look like 013-some-name.sql`);
    const id = Number(m[1]);
    first ??= id;
    if (id !== first + i) throw new Error(`migrations must be numbered on from ${String(first).padStart(3, '0')} without gaps (found ${name})`);
    return { id, name, sql: fs.readFileSync(path.join(dir, name), 'utf8') };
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
  const baseline = migrations[0].id;
  const known = migrations.at(-1).id;
  const newest = applied.at(-1)?.id ?? 0;
  if (newest > known) {
    throw new Error(`${file} was written by a newer version of Ema (migration ${newest}; this version knows ${known}). `
      + 'Run the newer version, or restore a backup from before the upgrade.');
  }
  if (newest && newest < baseline) {
    throw new Error(`${file} is from an Ema older than 0.13.0 (migration ${newest}). Open it with Ema 0.13.0 first, which `
      + `brings it to migration ${baseline}; this version starts there.`);
  }
  // Names are checked after the baseline only: a database that came up through the squashed migrations recorded
  // their names, up to and including the baseline's number.
  for (const a of applied) {
    if (a.id <= baseline) continue;
    const m = migrations.find((x) => x.id === a.id);
    if (m.name !== a.name) throw new Error(`${file}: migration ${a.id} was applied as ${a.name} but this version has ${m.name}`);
  }
  const record = db.prepare('INSERT INTO schema_migration (id, name, applied_at) VALUES (?, ?, ?)');
  const pending = migrations.filter((m) => m.id > newest);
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
