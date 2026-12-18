// The core: every rule lives here. The REST API (for the UI) and, later, the MCP server are thin adapters over it.
// Every call takes the actor first: "ui", or the name of the MCP token making the call. Writes are logged with it.

export class CoreError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code; // invalid | not_found | conflict
  }
}

const ACTOR = /^(ui|[a-z0-9][a-z0-9-]{0,39})$/;
const DEFAULT_COLUMNS = ['To do', 'Doing', 'Done'];

export function createCore({ db, now = () => new Date() }) {
  const ts = () => now().toISOString();

  function checkActor(actor) {
    if (typeof actor !== 'string' || !ACTOR.test(actor)) {
      throw new CoreError('invalid', 'every core call needs an actor: "ui" or a token name (a-z, 0-9, -)');
    }
  }

  function text(value, what, { required = false, max = 200 } = {}) {
    if (value == null) value = '';
    if (typeof value !== 'string') throw new CoreError('invalid', `${what} must be text`);
    value = value.trim();
    if (required && !value) throw new CoreError('invalid', `${what} is required`);
    if (value.length > max) throw new CoreError('invalid', `${what} is longer than ${max} characters`);
    return value;
  }

  function names(list, what, { min = 0 } = {}) {
    if (!Array.isArray(list)) throw new CoreError('invalid', `${what} must be a list of names`);
    const out = list.map((n, i) => text(n, `${what} ${i + 1}`, { required: true, max: 60 }));
    if (out.length < min) throw new CoreError('invalid', `a board needs at least ${min} ${what.toLowerCase()}`);
    if (new Set(out.map((n) => n.toLowerCase())).size !== out.length) throw new CoreError('invalid', `${what} names must be different`);
    return out;
  }

  const q = {
    insertActivity: db.prepare(`INSERT INTO activity (at, actor, board_id, card_id, action, detail)
      VALUES (@at, @actor, @boardId, @cardId, @action, @detail)`),
    board: db.prepare('SELECT * FROM board WHERE id = ?'),
    columns: db.prepare('SELECT id, name, position FROM board_column WHERE board_id = ? ORDER BY position'),
    rows: db.prepare('SELECT id, name, position FROM board_row WHERE board_id = ? ORDER BY position'),
    fields: db.prepare('SELECT * FROM field WHERE board_id = ? ORDER BY position'),
    lastConfig: db.prepare('SELECT MAX(version) AS v FROM board_config WHERE board_id = ?'),
    insertConfig: db.prepare('INSERT INTO board_config (board_id, version, config, actor, at) VALUES (?, ?, ?, ?, ?)'),
  };

  function log(actor, action, { boardId = null, cardId = null, detail = null } = {}) {
    q.insertActivity.run({ at: ts(), actor, boardId, cardId, action, detail: detail && JSON.stringify(detail) });
  }

  function fieldOut(f) {
    return {
      id: f.id, name: f.name, type: f.type, required: !!f.required, options: f.options ? JSON.parse(f.options) : null,
      onFace: !!f.on_face, position: f.position, retired: !!f.retired_at,
    };
  }

  function boardOut(id) {
    const b = q.board.get(id);
    if (!b) return null;
    return {
      id: b.id, name: b.name, purpose: b.purpose, rules: b.rules, archived: !!b.archived_at,
      createdAt: b.created_at, updatedAt: b.updated_at,
      columns: q.columns.all(id), rows: q.rows.all(id), fields: q.fields.all(id).map(fieldOut),
    };
  }

  // A snapshot of the board's setup after every config change, for rollback.
  function snapshot(actor, boardId) {
    const { name, purpose, rules, columns, rows, fields } = boardOut(boardId);
    const version = (q.lastConfig.get(boardId).v ?? 0) + 1;
    q.insertConfig.run(boardId, version, JSON.stringify({ name, purpose, rules, columns, rows, fields }), actor, ts());
    return version;
  }

  return {
    listBoards(actor, { archived = false } = {}) {
      checkActor(actor);
      return db.prepare(`SELECT b.id, b.name, b.purpose, b.archived_at IS NOT NULL AS archived,
          (SELECT COUNT(*) FROM card c WHERE c.board_id = b.id AND c.archived_at IS NULL) AS cards
        FROM board b WHERE (b.archived_at IS NULL OR ?) ORDER BY b.position, b.id`).all(archived ? 1 : 0)
        .map((b) => ({ ...b, archived: !!b.archived }));
    },

    getBoard(actor, id) {
      checkActor(actor);
      const b = boardOut(Number(id));
      if (!b) throw new CoreError('not_found', `no board ${id}`);
      return b;
    },

    createBoard(actor, input = {}) {
      checkActor(actor);
      const name = text(input.name, 'Name', { required: true, max: 80 });
      const purpose = text(input.purpose, 'Purpose', { max: 500 });
      const rules = text(input.rules, 'Rules', { max: 10000 });
      const columns = names(input.columns ?? DEFAULT_COLUMNS, 'Columns', { min: 1 });
      const rows = names(input.rows ?? [], 'Rows');
      const id = db.transaction(() => {
        const at = ts();
        const position = db.prepare('SELECT COALESCE(MAX(position), 0) + 1 AS p FROM board').get().p;
        const boardId = db.prepare(`INSERT INTO board (name, purpose, rules, position, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?)`).run(name, purpose, rules, position, at, at).lastInsertRowid;
        const col = db.prepare('INSERT INTO board_column (board_id, name, position) VALUES (?, ?, ?)');
        columns.forEach((n, i) => col.run(boardId, n, i + 1));
        const row = db.prepare('INSERT INTO board_row (board_id, name, position) VALUES (?, ?, ?)');
        rows.forEach((n, i) => row.run(boardId, n, i + 1));
        snapshot(actor, boardId);
        log(actor, 'board.created', { boardId, detail: { name, columns, rows } });
        return Number(boardId);
      })();
      return boardOut(id);
    },

    // What changed since a time, per board or overall, newest first.
    getActivity(actor, { boardId = null, since = null, limit = 100 } = {}) {
      checkActor(actor);
      limit = Math.min(Math.max(Number(limit) || 100, 1), 500);
      return db.prepare(`SELECT id, at, actor, board_id AS boardId, card_id AS cardId, action, detail FROM activity
        WHERE (@boardId IS NULL OR board_id = @boardId) AND (@since IS NULL OR at > @since)
        ORDER BY id DESC LIMIT @limit`).all({ boardId, since, limit })
        .map((a) => ({ ...a, detail: a.detail ? JSON.parse(a.detail) : null }));
    },
  };
}
