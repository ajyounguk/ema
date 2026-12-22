// The backup files: each is a whole copy of the database, in the backups folder next to it. Making, listing, checking and
// deleting them, and taking in one that's uploaded. Restoring one is ema.js's job, as it swaps the running database.
import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { CoreError } from './core.js';
import { loadMigrations } from './db.js';

export const KEEP_DAILY = 7; // the others (made by hand, before an upgrade or a restore) stay until they're deleted
export const DAILY_HOUR = 3; // local time (TZ)
const MAX_UPLOAD = 1024 ** 3;
const UPLOAD_KEPT_MS = 60 * 60 * 1000; // an upload nobody went on to restore
const NAME = /^ema-(\d{4}-\d{2}-\d{2})T(\d{2})(\d{2})(\d{2})Z-(daily|manual|upgrade|restore)\.db$/;
const UPLOAD = /^upload-([0-9a-f]{24})\.part$/;

const refuse = (msg) => new CoreError('invalid', msg);
const remove = (file) => { for (const end of ['', '-journal', '-wal', '-shm']) fs.rmSync(file + end, { force: true }); };
// What went wrong, for a person: SQLite and Node name these differently.
function plain(e) {
  if (e instanceof CoreError) return e;
  if (['SQLITE_FULL', 'ENOSPC'].includes(e.code)) return refuse('the disk is full');
  if (/^(SQLITE_(CANTOPEN|READONLY|IOERR|PERM)|EACCES|EPERM|EROFS)/.test(e.code ?? '')) return refuse(`Ema can’t write to its backups folder (${e.code})`);
  return e;
}

export function createBackups({ dir, version, now = () => new Date(), migrations = loadMigrations(), maxUpload = MAX_UPLOAD }) {
  const files = () => (fs.existsSync(dir) ? fs.readdirSync(dir) : []);
  const names = () => files().filter((f) => NAME.test(f)).sort().reverse(); // newest first
  const madeAt = (name) => { const [, d, h, m, s] = NAME.exec(name); return new Date(`${d}T${h}:${m}:${s}Z`); };

  // What's in a file, or why it can't be restored. Only reads it.
  function inspect(file) {
    const head = Buffer.alloc(16);
    const fd = fs.openSync(file, 'r');
    try { fs.readSync(fd, head, 0, 16, 0); } finally { fs.closeSync(fd); }
    if (head.toString('latin1') !== 'SQLite format 3\0') {
      throw refuse(/^\s*\{/.test(head.toString('latin1')) ? 'that’s a JSON export, not a backup: only a backup can be restored' : 'that file isn’t an Ema backup');
    }
    let db;
    try {
      db = new Database(file, { readonly: true });
      const things = db.prepare('SELECT type, name FROM sqlite_master').all();
      const has = (name) => things.some((t) => t.type === 'table' && t.name === name);
      if (!['schema_migration', 'user', 'board', 'card', 'history'].every(has)) throw refuse('that file isn’t an Ema backup');
      // Ema has none of these, and they'd run by themselves in the restored database.
      if (things.some((t) => t.type === 'trigger' || t.type === 'view')) throw refuse('that file isn’t an Ema backup: it has been changed');
      const newest = db.prepare('SELECT max(id) FROM schema_migration').pluck().get() ?? 0;
      if (newest > migrations.at(-1).id) throw refuse('that backup is from a newer version of Ema: upgrade this one first, then restore it');
      if (newest < migrations[0].id) throw refuse('that backup is from an Ema older than 0.14.0: open it with Ema 0.15.0 first');
      if (db.pragma('quick_check', { simple: true }) !== 'ok') throw refuse('that backup is damaged');
      const count = (table) => db.prepare(`SELECT COUNT(*) FROM ${table}`).pluck().get();
      const info = has('backup_info') ? db.prepare('SELECT made_at, version FROM backup_info').get() : null;
      return {
        madeAt: info?.made_at ?? null, version: info?.version ?? null, boards: count('board'), cards: count('card'),
        lastChange: db.prepare('SELECT max(at) FROM history').pluck().get(), // a plain copy of ema.db has no backup_info
      };
    } catch (e) {
      if (/^SQLITE_(CORRUPT|NOTADB|ERROR)/.test(e.code ?? '')) throw refuse('that backup is damaged');
      throw e;
    } finally { db?.close(); }
  }

  const seen = new Map(); // a backup never changes, so each is read once
  function entry(name) {
    const file = path.join(dir, name);
    if (!seen.has(name)) {
      let about;
      try { about = inspect(file); } catch (e) { about = { problem: plain(e).message }; }
      seen.set(name, { name, kind: NAME.exec(name)[5], size: fs.statSync(file).size, ...about, madeAt: madeAt(name).toISOString() });
    }
    return seen.get(name);
  }
  function existing(name) {
    if (!NAME.test(name) || !fs.existsSync(path.join(dir, name))) throw new CoreError('not_found', 'that backup is gone');
    return path.join(dir, name);
  }

  const api = {
    inspect,
    list: () => names().map(entry),
    path: existing,
    remove(name) { remove(existing(name)); seen.delete(name); },

    // Copies the open database `db` as it is now. The copy gets its name only once it's complete and checked.
    make(db, kind) {
      let name;
      for (let at = now().getTime(); ; at += 1000) { // two in the same second: the later one is named a second on
        name = `ema-${new Date(at).toISOString().slice(0, 19).replace(/:/g, '')}Z-${kind}.db`;
        if (!fs.existsSync(path.join(dir, name))) break;
      }
      const part = path.join(dir, `${name}.part`);
      try {
        fs.mkdirSync(dir, { recursive: true });
        remove(part);
        db.prepare('VACUUM INTO ?').run(part);
        const copy = new Database(part);
        try {
          copy.pragma('journal_mode = DELETE'); // one file, with nothing beside it
          copy.exec('DROP TABLE IF EXISTS backup_info; CREATE TABLE backup_info (made_at TEXT NOT NULL, version TEXT NOT NULL)');
          copy.prepare('INSERT INTO backup_info VALUES (?, ?)').run(now().toISOString(), version);
          if (copy.pragma('quick_check', { simple: true }) !== 'ok') throw refuse('the copy came out damaged');
        } finally { copy.close(); }
        fs.renameSync(part, path.join(dir, name));
      } catch (e) {
        try { remove(part); } catch { /* the first error is the one to tell */ }
        throw plain(e);
      }
      return entry(name);
    },

    // Whether there's no daily backup yet since 03:00 last came round (so one missed while Ema was off is caught up).
    dailyDue() {
      const t = now();
      const last = new Date(t.getFullYear(), t.getMonth(), t.getDate(), DAILY_HOUR);
      if (last > t) last.setDate(last.getDate() - 1);
      const newest = names().find((n) => n.endsWith('-daily.db'));
      return !newest || madeAt(newest) < last;
    },
    prune() { names().filter((n) => n.endsWith('-daily.db')).slice(KEEP_DAILY).forEach(api.remove); },

    // Takes in an uploaded file, one at a time, and says what's in it. It's restored, or replaced, or swept away.
    async receive(req) {
      if (!/^application\/octet-stream\b/.test(req.get('content-type') || '')) throw refuse('send the file as application/octet-stream');
      const tooBig = () => refuse('that file is too big to be a backup');
      if (Number(req.get('content-length')) > maxUpload) throw tooBig();
      const id = randomBytes(12).toString('hex');
      const file = path.join(dir, `upload-${id}.part`);
      let size = 0;
      const limit = new Transform({ transform(chunk, enc, done) { size += chunk.length; done(size > maxUpload ? tooBig() : null, chunk); } });
      try {
        fs.mkdirSync(dir, { recursive: true });
        api.sweepUploads(0);
        await pipeline(req, limit, fs.createWriteStream(file, { flags: 'wx' }));
        return { id, size, ...inspect(file) };
      } catch (e) {
        try { remove(file); } catch { /* swept later */ }
        throw plain(e);
      }
    },
    uploaded(id) {
      const file = path.join(dir, `upload-${id}.part`);
      if (!UPLOAD.test(path.basename(file)) || !fs.existsSync(file)) throw new CoreError('not_found', 'that upload is gone: choose the file again');
      return file;
    },
    sweepUploads(olderThan = UPLOAD_KEPT_MS) {
      for (const f of files().filter((x) => UPLOAD.test(x))) {
        const file = path.join(dir, f);
        try { if (Date.now() - fs.statSync(file).mtimeMs >= olderThan) remove(file); } catch { /* in use, or gone already */ }
      }
    },
  };
  return api;
}
