// Seeds a database from before migration 009 with raw SQL, in the old shape (board_column, board_row, column_id,
// row_id), the way the core of that time wrote it. The tests of migrations 002–008 use it: the core only speaks the
// current schema, so it can't make an old database. Only 001's columns are written; later ones take their defaults.
import { createHash, randomBytes } from 'node:crypto';

export function legacy(db, { at = '2026-12-18T10:00:00.000Z' } = {}) {
  const run = (sql, ...args) => Number(db.prepare(sql).run(...args).lastInsertRowid);
  const log = (action, boardId, cardId, detail) =>
    run('INSERT INTO activity (at, actor, board_id, card_id, action, detail) VALUES (?, ?, ?, ?, ?, ?)', at, 'ui', boardId, cardId, action, detail && JSON.stringify(detail));
  const boards = new Map();
  const snapshot = (boardId) => {
    const b = db.prepare('SELECT * FROM board WHERE id = ?').get(boardId);
    const columns = db.prepare('SELECT id, name, position, done FROM board_column WHERE board_id = ? ORDER BY position').all(boardId)
      .map((c) => ({ ...c, done: !!c.done }));
    const rows = db.prepare('SELECT id, name, position FROM board_row WHERE board_id = ? ORDER BY position').all(boardId);
    const fields = db.prepare('SELECT * FROM field WHERE board_id = ? ORDER BY position').all(boardId).map((f) => ({
      id: f.id, name: f.name, type: f.type, required: !!f.required, options: f.options ? JSON.parse(f.options) : null,
      onFace: !!f.on_face, position: f.position, retired: !!f.retired_at,
    }));
    return { name: b.name, purpose: b.purpose, rules: b.rules, columns, rows, fields };
  };
  const seed = {
    // A board with its columns, rows and fields, setup version 1, and its log entries. Returns the ids by name.
    board({ name, columns = ['To do', 'Doing', 'Done'], rows = [], fields = [] }) {
      const id = run('INSERT INTO board (name, position, created_at, updated_at) VALUES (?, ?, ?, ?)', name, boards.size + 1, at, at);
      const col = {}; const row = {}; const field = {};
      columns.forEach((c, i) => {
        const [n, done] = typeof c === 'string' ? [c, 0] : [c.name, c.done ? 1 : 0];
        col[n] = run('INSERT INTO board_column (board_id, name, position, done) VALUES (?, ?, ?, ?)', id, n, i + 1, done);
      });
      rows.forEach((n, i) => { row[n] = run('INSERT INTO board_row (board_id, name, position) VALUES (?, ?, ?)', id, n, i + 1); });
      fields.forEach((f, i) => {
        field[f.name] = run('INSERT INTO field (board_id, name, type, required, options, on_face, position) VALUES (?, ?, ?, ?, ?, ?, ?)',
          id, f.name, f.type, f.required ? 1 : 0, f.options ? JSON.stringify(f.options) : null, f.onFace ? 1 : 0, i + 1);
      });
      run('INSERT INTO board_config (board_id, version, config, actor, at) VALUES (?, 1, ?, ?, ?)', id, JSON.stringify(snapshot(id)), 'ui', at);
      log('board.created', id, null, { name, columns: Object.keys(col), rows: Object.keys(row) });
      log('board.config', id, null, { version: 1, change: 'created' });
      const b = { id, col, row, field };
      boards.set(id, b);
      return b;
    },
    // A card; fields by field name. Column and row default to the first.
    card(b, { title, column, row, fields = {}, externalId = null }) {
      const colId = column ? b.col[column] : Object.values(b.col)[0];
      const rowId = row ? b.row[row] : (Object.values(b.row)[0] ?? null);
      const values = Object.fromEntries(Object.entries(fields).map(([n, v]) => [b.field[n], v]));
      const id = run(`INSERT INTO card (board_id, column_id, row_id, position, title, fields, external_id, created_at, updated_at)
        VALUES (?, ?, ?, 0, ?, ?, ?, ?, ?)`, b.id, colId, rowId, title, JSON.stringify(values), externalId, at, at);
      const name = (map, v) => Object.keys(map).find((k) => map[k] === v) ?? null;
      log('card.created', b.id, id, { title, column: name(b.col, colId), row: name(b.row, rowId) });
      return id;
    },
    // A move, as the log of that time recorded it.
    move(b, cardId, { column, row = null }) {
      const c = db.prepare('SELECT * FROM card WHERE id = ?').get(cardId);
      const name = (map, v) => Object.keys(map).find((k) => map[k] === v) ?? null;
      db.prepare('UPDATE card SET column_id = ?, row_id = ? WHERE id = ?').run(b.col[column], row ? b.row[row] : c.row_id, cardId);
      log('card.moved', b.id, cardId, { title: c.title, from: { column: name(b.col, c.column_id), row: name(b.row, c.row_id) }, to: { column, row: row ?? name(b.row, c.row_id) } });
    },
    // A setup change after creation: a new config version, logged.
    config(b, change) {
      const version = db.prepare('SELECT MAX(version) AS v FROM board_config WHERE board_id = ?').get(b.id).v + 1;
      run('INSERT INTO board_config (board_id, version, config, actor, at) VALUES (?, ?, ?, ?, ?)', b.id, version, JSON.stringify(snapshot(b.id)), 'ui', at);
      log('board.config', b.id, null, { version, ...change });
      return version;
    },
    comment(cardId, body) {
      return run('INSERT INTO comment (card_id, actor, body, created_at) VALUES (?, ?, ?, ?)', cardId, 'ui', body, at);
    },
    retireField(b, name) {
      db.prepare('UPDATE field SET retired_at = ? WHERE id = ?').run(at, b.field[name]);
    },
    deleteField(b, name) {
      db.prepare('UPDATE card SET fields = json_remove(fields, ?) WHERE board_id = ?').run(`$."${b.field[name]}"`, b.id);
      db.prepare('DELETE FROM field WHERE id = ?').run(b.field[name]);
    },
    deleteCard(b, cardId) {
      db.prepare('DELETE FROM card WHERE id = ?').run(cardId);
      log('card.deleted', b.id, cardId, { title: 'deleted' });
    },
    deleteBoard(b) {
      db.prepare('DELETE FROM card WHERE board_id = ?').run(b.id);
      db.prepare('DELETE FROM board WHERE id = ?').run(b.id);
      log('board.deleted', b.id, null, { name: 'deleted' });
    },
    // An MCP token (migration 003 on). Returns its id and secret.
    token(name, access, boardIds = null) {
      const secret = `ema_${randomBytes(32).toString('base64url')}`;
      const id = run('INSERT INTO token (name, hash, hint, access, boards, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        name, createHash('sha256').update(secret).digest('hex'), secret.slice(-4), access, boardIds && JSON.stringify(boardIds), at);
      return { id, secret };
    },
  };
  return seed;
}
