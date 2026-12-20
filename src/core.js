// The core: every rule lives here. The REST API (for the UI) and the MCP server are thin adapters over it.
// Every call takes the actor first: "ui", or the name of the MCP token making the call. Writes are logged with it.
import { createHash, randomBytes } from 'node:crypto';

export class CoreError extends Error {
  constructor(code, message, extra) {
    super(message);
    this.code = code; // invalid | not_found | conflict
    if (extra) Object.assign(this, extra);
  }
}

const ACTOR = /^(ui|[a-z0-9][a-z0-9-]{0,39})$/;
const DEFAULT_COLUMNS = ['To do', 'Doing', 'Done'];
export const FIELD_TYPES = ['text', 'longtext', 'number', 'date', 'select', 'multiselect', 'url', 'image', 'checkbox', 'checklist'];
export const CARD_SIZES = ['small', 'medium', 'large']; // board-wide: how big cards and their thumbnails are
export const CHECKLIST_MAX = 100;
export const EXPORT_FORMAT = 'ema-board';
export const EXPORT_VERSION = 1; // the export's own format version, independent of the database schema
export const PAGE = 25;
export const ACCESS = ['read', 'write', 'config']; // a token's access; each level includes the ones before
// An export with the app version that wrote it, next to the format version (for the reader; not checked on import).
export const withVersion = (out, emaVersion) => ({ format: out.format, formatVersion: out.formatVersion, emaVersion, ...out });
const hashSecret = (secret) => createHash('sha256').update(secret).digest('hex');

const invalid = (msg) => new CoreError('invalid', msg);
const notFound = (msg) => new CoreError('not_found', msg);

export function createCore({ db, now = () => new Date() }) {
  const ts = () => now().toISOString();

  // ---------- input checks ----------
  function checkActor(actor) {
    if (typeof actor !== 'string' || !ACTOR.test(actor)) {
      throw invalid('every core call needs an actor: "ui" or a token name (a-z, 0-9, -)');
    }
  }
  function checkUi(actor) {
    if (actor !== 'ui') throw invalid('tokens are managed in the web UI only');
  }
  function checkScope({ access, boards }) {
    if (!ACCESS.includes(access)) throw invalid(`access must be one of ${ACCESS.join(', ')}`);
    if (boards == null) return { access, boards: null };
    if (!Array.isArray(boards) || !boards.length) throw invalid('boards must be a list of board ids, or null for every board');
    const ids = [...new Set(boards.map(Number))];
    for (const b of ids) if (!Number.isInteger(b) || !q.board.get(b)) throw invalid(`no board ${b}`);
    return { access, boards: ids };
  }
  function tokenRow(tokenId) {
    const t = db.prepare('SELECT * FROM token WHERE id = ? AND revoked_at IS NULL').get(Number(tokenId));
    if (!t) throw notFound(`no token ${tokenId}`);
    return t;
  }
  function tokenOut(t) {
    return {
      id: t.id, name: t.name, hint: t.hint, access: t.access, boards: t.boards ? JSON.parse(t.boards) : null,
      createdAt: t.created_at, lastUsedAt: t.last_used_at,
    };
  }
  function text(value, what, { required = false, max = 200 } = {}) {
    if (value == null) value = '';
    if (typeof value !== 'string') throw invalid(`${what} must be text`);
    value = value.trim();
    if (required && !value) throw invalid(`${what} is required`);
    if (value.length > max) throw invalid(`${what} is longer than ${max} characters`);
    return value;
  }
  function cardSize(value) {
    if (!CARD_SIZES.includes(value)) throw invalid(`card size must be one of ${CARD_SIZES.join(', ')}`);
    return value;
  }
  function names(list, what, { min = 0 } = {}) {
    if (!Array.isArray(list)) throw invalid(`${what} must be a list of names`);
    const out = list.map((n, i) => text(n, `${what} ${i + 1}`, { required: true, max: 60 }));
    if (out.length < min) throw invalid(`a board needs at least ${min} ${what.toLowerCase().replace(/s$/, '')}`);
    if (new Set(out.map((n) => n.toLowerCase())).size !== out.length) throw invalid(`${what} names must be different`);
    return out;
  }

  // ---------- statements ----------
  const q = {
    activity: db.prepare(`INSERT INTO activity (at, actor, board_id, card_id, action, detail)
      VALUES (@at, @actor, @boardId, @cardId, @action, @detail)`),
    board: db.prepare('SELECT * FROM board WHERE id = ?'),
    columns: db.prepare('SELECT id, name, position, done FROM board_column WHERE board_id = ? ORDER BY position, id'),
    rows: db.prepare('SELECT id, name, position FROM board_row WHERE board_id = ? ORDER BY position, id'),
    fields: db.prepare('SELECT * FROM field WHERE board_id = ? ORDER BY position, id'),
    card: db.prepare('SELECT * FROM card WHERE id = ?'),
    cardByExt: db.prepare('SELECT * FROM card WHERE board_id = ? AND external_id = ?'),
    cell: db.prepare(`SELECT id, position FROM card WHERE board_id = @board AND column_id = @column AND row_id IS @row
      AND archived_at IS NULL AND id != @except ORDER BY position, id`),
    lastConfig: db.prepare('SELECT MAX(version) AS v FROM board_config WHERE board_id = ?'),
    insertConfig: db.prepare('INSERT INTO board_config (board_id, version, config, actor, at) VALUES (?, ?, ?, ?, ?)'),
    touchBoard: db.prepare('UPDATE board SET updated_at = ? WHERE id = ?'),
    commentCount: db.prepare('SELECT COUNT(*) AS n FROM comment WHERE card_id = ?'),
  };

  function log(actor, action, { boardId = null, cardId = null, detail = null } = {}) {
    q.activity.run({ at: ts(), actor, boardId, cardId, action, detail: detail && JSON.stringify(detail) });
  }

  // ---------- boards ----------
  function fieldOut(f) {
    return {
      id: f.id, name: f.name, type: f.type, required: !!f.required, options: f.options ? JSON.parse(f.options) : null,
      onFace: !!f.on_face, colour: !!f.colour, position: f.position, retired: !!f.retired_at,
    };
  }
  function boardRow(boardId) {
    const b = q.board.get(Number(boardId));
    if (!b) throw notFound(`no board ${boardId}`);
    return b;
  }
  function boardOut(boardId) {
    const b = boardRow(boardId);
    return {
      id: b.id, name: b.name, purpose: b.purpose, rules: b.rules, cardSize: b.card_size, archived: !!b.archived_at,
      createdAt: b.created_at, updatedAt: b.updated_at,
      configVersion: q.lastConfig.get(b.id).v ?? 0,
      columns: q.columns.all(b.id).map((c) => ({ ...c, done: !!c.done })), rows: q.rows.all(b.id), fields: q.fields.all(b.id).map(fieldOut),
    };
  }
  // A snapshot of the board's setup after every config change, for rollback.
  function configChanged(actor, boardId, change) {
    const { name, purpose, rules, cardSize, columns, rows, fields } = boardOut(boardId);
    const version = (q.lastConfig.get(boardId).v ?? 0) + 1;
    q.insertConfig.run(boardId, version, JSON.stringify({ name, purpose, rules, cardSize, columns, rows, fields }), actor, ts());
    q.touchBoard.run(ts(), boardId);
    log(actor, 'board.config', { boardId, detail: { version, ...change } });
    return version;
  }
  const tx = (fn) => db.transaction(fn);

  // ---------- fields: values ----------
  function checkFieldDef(input, existing) {
    const out = {};
    if (!existing || input.name !== undefined) out.name = text(input.name, 'Field name', { required: true, max: 60 });
    const type = existing ? existing.type : input.type;
    if (!existing && !FIELD_TYPES.includes(type)) throw invalid(`field type must be one of ${FIELD_TYPES.join(', ')}`);
    if (existing && input.type !== undefined && input.type !== existing.type) {
      throw invalid("a field's type can't change: retire it and add a new field");
    }
    if (!existing) out.type = type;
    if (input.required !== undefined) out.required = input.required ? 1 : 0;
    if (input.onFace !== undefined) out.on_face = input.onFace ? 1 : 0;
    if (type === 'select' || type === 'multiselect') {
      if (!existing || input.options !== undefined) {
        const opts = names(input.options ?? [], 'Options');
        if (!opts.length) throw invalid('a select field needs at least one option');
        out.options = JSON.stringify(opts);
      }
    } else if (input.options != null && input.options.length) {
      throw invalid('only select fields have options');
    }
    if (input.colour !== undefined) { // colours its options on the card face
      if (input.colour && type !== 'select' && type !== 'multiselect') throw invalid('only select fields can colour their options');
      out.colour = input.colour ? 1 : 0;
    }
    return out;
  }

  function fieldValue(f, v) {
    if (v == null || v === '' || (Array.isArray(v) && !v.length)) return null; // clears the value
    const bad = (why) => invalid(`${f.name}: ${why}`);
    switch (f.type) {
      case 'text': return text(v, f.name, { max: 1000 });
      case 'longtext': return text(v, f.name, { max: 20000 });
      case 'number': {
        const n = typeof v === 'string' ? Number(v.trim()) : v;
        if (typeof n !== 'number' || !Number.isFinite(n)) throw bad('must be a number');
        return n;
      }
      case 'date': {
        if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw bad('must be a date like 2026-12-18');
        const d = new Date(`${v}T00:00:00Z`);
        if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) throw bad('is not a real date');
        return v;
      }
      case 'select': {
        const opts = JSON.parse(f.options);
        if (!opts.includes(v)) throw bad(`must be one of ${opts.join(', ')}`);
        return v;
      }
      case 'multiselect': {
        const opts = JSON.parse(f.options);
        const list = Array.isArray(v) ? v : [v];
        for (const x of list) if (!opts.includes(x)) throw bad(`"${x}" is not one of ${opts.join(', ')}`);
        return [...new Set(list)];
      }
      case 'url':
      case 'image': { // an image is a picture's web address (e.g. a poster); Ema never stores the file
        let u;
        try { u = new URL(String(v).trim()); } catch { throw bad('must be a web address'); }
        if (!['http:', 'https:'].includes(u.protocol)) throw bad('must start with http:// or https://');
        return u.href;
      }
      case 'checkbox':
        if (typeof v !== 'boolean') throw bad('must be true or false');
        return v;
      case 'checklist': { // a list of items, each {text, done}; a plain string is an item not yet done
        if (!Array.isArray(v)) throw bad('must be a list of items, e.g. [{"text": "Buy hinges", "done": false}]');
        if (v.length > CHECKLIST_MAX) throw bad(`can have at most ${CHECKLIST_MAX} items`);
        return v.map((x, i) => {
          const item = typeof x === 'string' ? { text: x } : x;
          if (item == null || typeof item !== 'object' || Array.isArray(item)) throw bad(`item ${i + 1} must be text or {text, done}`);
          if (item.done !== undefined && typeof item.done !== 'boolean') throw bad(`item ${i + 1}: done must be true or false`);
          return { text: text(item.text, `${f.name} item ${i + 1}`, { required: true, max: 300 }), done: item.done === true };
        });
      }
      default: throw bad('unknown type');
    }
  }

  // Values may be keyed by field id or by field name (case-insensitive). Stored by id.
  function mergeFields(boardId, current, input, { creating }) {
    if (input == null) input = {};
    if (typeof input !== 'object' || Array.isArray(input)) throw invalid('fields must be an object of field → value');
    const defs = q.fields.all(boardId);
    const out = { ...current };
    const changed = [];
    for (const [key, raw] of Object.entries(input)) {
      const f = defs.find((d) => String(d.id) === key) ?? defs.find((d) => !d.retired_at && d.name.toLowerCase() === key.toLowerCase());
      if (!f) throw invalid(`this board has no field "${key}"`);
      if (f.retired_at) throw invalid(`field "${f.name}" is retired`);
      const v = fieldValue(f, raw);
      if (v === null && f.required) throw invalid(`${f.name} is required`);
      if (JSON.stringify(out[f.id] ?? null) !== JSON.stringify(v)) changed.push(f.name);
      if (v === null) delete out[f.id]; else out[f.id] = v;
    }
    if (creating) {
      for (const f of defs) if (f.required && !f.retired_at && out[f.id] == null) throw invalid(`${f.name} is required`);
    }
    return { fields: out, changed };
  }

  // ---------- fields: select options ----------
  // Select values are stored as the option text, so changing an option list has to carry the cards along.
  const withField = (boardId, f) => db.prepare(`SELECT id, title, fields FROM card WHERE board_id = ? AND json_extract(fields, ?) IS NOT NULL`)
    .all(boardId, `$."${f.id}"`);
  // How many cards (archived ones included) hold each value of a select field.
  function optionUse(boardId, f) {
    const use = new Map();
    for (const c of withField(boardId, f)) {
      const v = JSON.parse(c.fields)[f.id];
      for (const x of Array.isArray(v) ? v : [v]) use.set(x, (use.get(x) ?? 0) + 1);
    }
    return use;
  }
  // The new option list and what happens to card values. `rename` maps old options to new ones: alone it renames in
  // place; with a new list each new value must be in it (so two options can be merged). An option that goes and is
  // still on cards needs `confirm`, and is then cleared from them.
  function planOptions(boardId, f, def, { renameOptions, confirm }) {
    const old = JSON.parse(f.options);
    const use = optionUse(boardId, f);
    const rename = new Map();
    if (renameOptions != null) {
      if (typeof renameOptions !== 'object' || Array.isArray(renameOptions)) throw invalid('renameOptions must be an object of old option → new option');
      for (const [from, to] of Object.entries(renameOptions)) {
        if (!old.includes(from) && !use.has(from)) throw invalid(`${f.name} has no option "${from}"`);
        const t = text(to, 'New option', { required: true, max: 60 });
        if (t !== from) rename.set(from, t);
      }
    }
    const options = def.options ? JSON.parse(def.options)
      : names([...new Set(old.map((o) => rename.get(o) ?? o))], 'Options');
    for (const [from, to] of rename) {
      if (options.includes(from)) throw invalid(`"${from}" is renamed, so it can't stay in the options`);
      if (!options.includes(to)) throw invalid(`"${to}" must be one of the new options`);
    }
    const gone = old.filter((o) => !options.includes(o) && !rename.has(o) && use.get(o));
    if (gone.length && confirm !== true) {
      const n = (o) => `${use.get(o)} card${use.get(o) === 1 ? '' : 's'}`;
      throw new CoreError('invalid', `${gone.map((o) => `"${o}" is on ${n(o)}`).join(', ')}: rename it (renameOptions) or send confirm: true to clear it from those cards`,
        { inUse: Object.fromEntries(gone.map((o) => [o, use.get(o)])) });
    }
    const map = new Map(rename);
    for (const o of gone) map.set(o, null);
    return { options: JSON.stringify(options), map };
  }
  // Rewrites the cards' values for a rename (or clears removed ones). Returns how many cards changed.
  function applyOptionMap(actor, boardId, f, map) {
    if (!map.size) return 0;
    const set = db.prepare('UPDATE card SET fields = ?, version = version + 1, updated_at = ? WHERE id = ?');
    let n = 0;
    for (const c of withField(boardId, f)) {
      const fields = JSON.parse(c.fields);
      const v = fields[f.id];
      let next = Array.isArray(v) ? [...new Set(v.map((x) => (map.has(x) ? map.get(x) : x)).filter((x) => x != null))]
        : map.has(v) ? map.get(v) : v;
      if (Array.isArray(next) && !next.length) next = null;
      if (JSON.stringify(next) === JSON.stringify(v)) continue;
      if (next == null) delete fields[f.id]; else fields[f.id] = next;
      set.run(JSON.stringify(fields), ts(), c.id);
      log(actor, 'card.updated', { boardId, cardId: c.id, detail: { title: c.title, changed: [f.name], by: 'option change' } });
      n++;
    }
    return n;
  }

  // ---------- cards: helpers ----------
  function cardOut(c, extra = {}) {
    return {
      id: c.id, boardId: c.board_id, columnId: c.column_id, rowId: c.row_id, position: c.position,
      title: c.title, description: c.description, fields: JSON.parse(c.fields), externalId: c.external_id,
      version: c.version, archived: !!c.archived_at, createdAt: c.created_at, updatedAt: c.updated_at,
      comments: c.n_comments ?? q.commentCount.get(c.id).n, ...extra,
    };
  }
  function cardRow(cardId) {
    const c = q.card.get(Number(cardId));
    if (!c) throw notFound(`no card ${cardId}`);
    return c;
  }
  function checkVersion(c, version, { required }) {
    if (version === undefined || version === null) {
      if (required) throw invalid('version is required: send the version you last read');
      return;
    }
    if (Number(version) !== c.version) {
      throw new CoreError('conflict', 'this card changed since you opened it: reload it and try again', { current: c.version });
    }
  }
  // Where a card lands: the column (default: the first) and the row (default: the first, if the board has rows).
  function place(boardId, columnId, rowId) {
    const cols = q.columns.all(boardId);
    const rows = q.rows.all(boardId);
    const pick = (list, key) => (typeof key === 'string' && !/^\d+$/.test(key)
      ? list.find((x) => x.name.toLowerCase() === key.trim().toLowerCase())
      : list.find((x) => x.id === Number(key)));
    const col = columnId == null ? cols[0] : pick(cols, columnId);
    if (!col) throw invalid(`column ${columnId} is not on this board`);
    let row = null;
    if (rows.length) {
      row = rowId == null ? rows[0] : pick(rows, rowId);
      if (!row) throw invalid(`row ${rowId} is not on this board`);
    } else if (rowId != null) {
      throw invalid('this board has no rows');
    }
    return { col, row };
  }
  // A position for slot `index` (0 = top) in a cell, not counting the card itself.
  function positionAt(boardId, colId, rowId, index, except = 0) {
    let cell = q.cell.all({ board: boardId, column: colId, row: rowId, except });
    const tight = cell.some((c, i) => i && c.position - cell[i - 1].position < 1e-6);
    if (tight) { // renumber the cell so there's room again
      const set = db.prepare('UPDATE card SET position = ? WHERE id = ?');
      cell.forEach((c, i) => set.run(i, c.id));
      cell = q.cell.all({ board: boardId, column: colId, row: rowId, except });
    }
    const i = Math.max(0, Math.min(index ?? 0, cell.length));
    if (!cell.length) return 0;
    if (i === 0) return cell[0].position - 1;
    if (i === cell.length) return cell.at(-1).position + 1;
    return (cell[i - 1].position + cell[i].position) / 2;
  }
  // A column, row or field named by id or by name (case-insensitive). Field names match live fields first.
  function item(kind, boardId, key) {
    const list = kind === 'column' ? q.columns.all(boardId) : kind === 'row' ? q.rows.all(boardId) : q.fields.all(boardId);
    let found;
    if (typeof key === 'number' || (typeof key === 'string' && /^\d+$/.test(key.trim()))) {
      found = list.find((x) => x.id === Number(key));
    } else if (typeof key === 'string' && key.trim()) {
      const named = list.filter((x) => x.name.toLowerCase() === key.trim().toLowerCase());
      found = named.find((x) => !x.retired_at) ?? named[0];
    } else {
      throw invalid(`${kind} must be an id or a name`);
    }
    if (!found) throw notFound(`${kind} ${key} is not on this board`);
    return found;
  }
  const where = (boardId, colId, rowId) => ({
    column: q.columns.all(boardId).find((c) => c.id === colId)?.name,
    row: rowId == null ? null : q.rows.all(boardId).find((r) => r.id === rowId)?.name,
  });

  // ---------- the API ----------
  const core = {
    // ===== boards =====
    listBoards(actor, { archived = false } = {}) {
      checkActor(actor);
      return db.prepare(`SELECT b.id, b.name, b.purpose, b.archived_at IS NOT NULL AS archived,
          (SELECT COUNT(*) FROM card c WHERE c.board_id = b.id AND c.archived_at IS NULL) AS cards
        FROM board b WHERE (b.archived_at IS NOT NULL) = ? ORDER BY b.position, b.id`).all(archived ? 1 : 0)
        .map((b) => ({ ...b, archived: !!b.archived }));
    },

    getBoard(actor, boardId) {
      checkActor(actor);
      return boardOut(boardId);
    },

    createBoard(actor, input = {}) {
      checkActor(actor);
      const name = text(input.name, 'Name', { required: true, max: 80 });
      const purpose = text(input.purpose, 'Purpose', { max: 500 });
      const rules = text(input.rules, 'Rules', { max: 10000 });
      const size = input.cardSize === undefined ? 'small' : cardSize(input.cardSize);
      const colInput = input.columns ?? DEFAULT_COLUMNS;
      if (!Array.isArray(colInput)) throw invalid('Columns must be a list of names');
      const columns = names(colInput.map((c) => (c && typeof c === 'object' ? c.name : c)), 'Columns', { min: 1 });
      const doneCols = colInput.map((c) => (c && typeof c === 'object' && c.done ? 1 : 0));
      const rows = names(input.rows ?? [], 'Rows');
      const fields = (input.fields ?? []).map((f) => checkFieldDef(f ?? {}));
      if (new Set(fields.map((f) => f.name.toLowerCase())).size !== fields.length) throw invalid('field names must be different');
      const newId = tx(() => {
        const at = ts();
        const position = db.prepare('SELECT COALESCE(MAX(position), 0) + 1 AS p FROM board').get().p;
        const boardId = Number(db.prepare(`INSERT INTO board (name, purpose, rules, position, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?)`).run(name, purpose, rules, position, at, at).lastInsertRowid);
        // Small is the column default; set only otherwise, so this insert also works on a pre-006 schema (migration tests).
        if (size !== 'small') db.prepare('UPDATE board SET card_size = ? WHERE id = ?').run(size, boardId);
        const col = db.prepare('INSERT INTO board_column (board_id, name, position, done) VALUES (?, ?, ?, ?)');
        columns.forEach((n, i) => col.run(boardId, n, i + 1, doneCols[i]));
        const row = db.prepare('INSERT INTO board_row (board_id, name, position) VALUES (?, ?, ?)');
        rows.forEach((n, i) => row.run(boardId, n, i + 1));
        const fld = db.prepare(`INSERT INTO field (board_id, name, type, required, options, on_face, position)
          VALUES (@board, @name, @type, @required, @options, @on_face, @position)`);
        // colour is set only when on, so this insert also works on a pre-008 schema (migration tests).
        fields.forEach(({ colour, ...f }, i) => {
          const id = fld.run({ board: boardId, required: 0, options: null, on_face: 0, ...f, position: i + 1 }).lastInsertRowid;
          if (colour) db.prepare('UPDATE field SET colour = 1 WHERE id = ?').run(id);
        });
        log(actor, 'board.created', { boardId, detail: { name, columns, rows } });
        configChanged(actor, boardId, { change: 'created' });
        return boardId;
      })();
      return boardOut(newId);
    },

    updateBoard(actor, boardId, input = {}) {
      checkActor(actor);
      const b = boardRow(boardId);
      const set = {};
      if (input.name !== undefined) set.name = text(input.name, 'Name', { required: true, max: 80 });
      if (input.purpose !== undefined) set.purpose = text(input.purpose, 'Purpose', { max: 500 });
      if (input.rules !== undefined) set.rules = text(input.rules, 'Rules', { max: 10000 });
      if (input.cardSize !== undefined) set.card_size = cardSize(input.cardSize);
      const changed = Object.keys(set).filter((k) => set[k] !== b[k]);
      if (!changed.length) return boardOut(b.id);
      tx(() => {
        for (const k of changed) db.prepare(`UPDATE board SET ${k} = ? WHERE id = ?`).run(set[k], b.id);
        configChanged(actor, b.id, { change: 'board.updated', changed: changed.map((k) => k.replace('_', ' ')) });
      })();
      return boardOut(b.id);
    },

    archiveBoard(actor, boardId) {
      checkActor(actor);
      const b = boardRow(boardId);
      if (b.archived_at) return boardOut(b.id);
      tx(() => {
        db.prepare('UPDATE board SET archived_at = ?, updated_at = ? WHERE id = ?').run(ts(), ts(), b.id);
        log(actor, 'board.archived', { boardId: b.id, detail: { name: b.name } });
      })();
      return boardOut(b.id);
    },

    restoreBoard(actor, boardId) {
      checkActor(actor);
      const b = boardRow(boardId);
      if (!b.archived_at) return boardOut(b.id);
      tx(() => {
        db.prepare('UPDATE board SET archived_at = NULL, updated_at = ? WHERE id = ?').run(ts(), b.id);
        log(actor, 'board.restored', { boardId: b.id, detail: { name: b.name } });
      })();
      return boardOut(b.id);
    },

    deleteBoard(actor, boardId, { confirm } = {}) {
      checkActor(actor);
      const b = boardRow(boardId);
      if (confirm !== true) throw invalid('deleting a board removes all its cards: send confirm: true');
      tx(() => {
        const cards = db.prepare('SELECT COUNT(*) AS n FROM card WHERE board_id = ?').get(b.id).n;
        db.prepare('DELETE FROM card WHERE board_id = ?').run(b.id); // cards first: they reference columns and rows
        db.prepare('DELETE FROM board WHERE id = ?').run(b.id);
        log(actor, 'board.deleted', { boardId: b.id, detail: { name: b.name, cards } });
      })();
      return { deleted: true };
    },

    // ===== columns =====
    addColumn(actor, boardId, { name, position, done } = {}) {
      checkActor(actor);
      const b = boardRow(boardId);
      const n = text(name, 'Column name', { required: true, max: 60 });
      const cols = q.columns.all(b.id);
      if (cols.some((c) => c.name.toLowerCase() === n.toLowerCase())) throw invalid(`there's already a column called ${n}`);
      tx(() => {
        const newId = Number(db.prepare('INSERT INTO board_column (board_id, name, position, done) VALUES (?, ?, 0, ?)').run(b.id, n, done ? 1 : 0).lastInsertRowid);
        reorder('board_column', b.id, newId, position ?? cols.length);
        configChanged(actor, b.id, { change: 'column.added', name: n });
      })();
      return boardOut(b.id);
    },

    updateColumn(actor, boardId, columnId, { name, position, done } = {}) {
      checkActor(actor);
      const b = boardRow(boardId);
      const col = item('column', b.id, columnId);
      tx(() => {
        const change = [];
        if (name !== undefined) {
          const n = text(name, 'Column name', { required: true, max: 60 });
          if (q.columns.all(b.id).some((c) => c.id !== col.id && c.name.toLowerCase() === n.toLowerCase())) throw invalid(`there's already a column called ${n}`);
          if (n !== col.name) { db.prepare('UPDATE board_column SET name = ? WHERE id = ?').run(n, col.id); change.push(`renamed ${col.name} → ${n}`); }
        }
        if (position !== undefined) { reorder('board_column', b.id, col.id, position); change.push('moved'); }
        if (done !== undefined && (done ? 1 : 0) !== col.done) {
          db.prepare('UPDATE board_column SET done = ? WHERE id = ?').run(done ? 1 : 0, col.id);
          change.push(done ? 'marked done' : 'not done');
        }
        if (change.length) configChanged(actor, b.id, { change: 'column.updated', name: col.name, what: change });
      })();
      return boardOut(b.id);
    },

    removeColumn(actor, boardId, columnId, { moveTo } = {}) {
      checkActor(actor);
      const b = boardRow(boardId);
      const col = item('column', b.id, columnId);
      const cols = q.columns.all(b.id);
      if (cols.length === 1) throw invalid('a board needs at least one column');
      const cards = db.prepare('SELECT COUNT(*) AS n FROM card WHERE column_id = ?').get(col.id).n;
      let target = null;
      if (cards) {
        if (moveTo == null) throw new CoreError('invalid', `column ${col.name} has ${cards} cards: say which column they move to (moveTo)`, { cards });
        target = item('column', b.id, moveTo);
        if (target.id === col.id) throw invalid('moveTo must be another column on this board');
      }
      tx(() => {
        if (target) db.prepare('UPDATE card SET column_id = ? WHERE column_id = ?').run(target.id, col.id);
        db.prepare('DELETE FROM board_column WHERE id = ?').run(col.id);
        renumber('board_column', b.id);
        configChanged(actor, b.id, { change: 'column.removed', name: col.name, cards, movedTo: target?.name ?? null });
      })();
      return boardOut(b.id);
    },

    // ===== rows =====
    // A board without rows is a plain kanban. Adding the first row puts every card in it; removing the last takes
    // every card out of rows again.
    addRow(actor, boardId, { name, position } = {}) {
      checkActor(actor);
      const b = boardRow(boardId);
      const n = text(name, 'Row name', { required: true, max: 60 });
      const rows = q.rows.all(b.id);
      if (rows.some((r) => r.name.toLowerCase() === n.toLowerCase())) throw invalid(`there's already a row called ${n}`);
      tx(() => {
        const newId = Number(db.prepare('INSERT INTO board_row (board_id, name, position) VALUES (?, ?, 0)').run(b.id, n).lastInsertRowid);
        reorder('board_row', b.id, newId, position ?? rows.length);
        if (!rows.length) db.prepare('UPDATE card SET row_id = ? WHERE board_id = ?').run(newId, b.id);
        configChanged(actor, b.id, { change: 'row.added', name: n });
      })();
      return boardOut(b.id);
    },

    updateRow(actor, boardId, rowId, { name, position } = {}) {
      checkActor(actor);
      const b = boardRow(boardId);
      const row = item('row', b.id, rowId);
      tx(() => {
        const change = [];
        if (name !== undefined) {
          const n = text(name, 'Row name', { required: true, max: 60 });
          if (q.rows.all(b.id).some((r) => r.id !== row.id && r.name.toLowerCase() === n.toLowerCase())) throw invalid(`there's already a row called ${n}`);
          if (n !== row.name) { db.prepare('UPDATE board_row SET name = ? WHERE id = ?').run(n, row.id); change.push(`renamed ${row.name} → ${n}`); }
        }
        if (position !== undefined) { reorder('board_row', b.id, row.id, position); change.push('moved'); }
        if (change.length) configChanged(actor, b.id, { change: 'row.updated', name: row.name, what: change });
      })();
      return boardOut(b.id);
    },

    removeRow(actor, boardId, rowId, { moveTo } = {}) {
      checkActor(actor);
      const b = boardRow(boardId);
      const row = item('row', b.id, rowId);
      const rows = q.rows.all(b.id);
      const cards = db.prepare('SELECT COUNT(*) AS n FROM card WHERE row_id = ?').get(row.id).n;
      let target = null;
      if (cards && rows.length > 1) {
        if (moveTo == null) throw new CoreError('invalid', `row ${row.name} has ${cards} cards: say which row they move to (moveTo)`, { cards });
        target = item('row', b.id, moveTo);
        if (target.id === row.id) throw invalid('moveTo must be another row on this board');
      }
      tx(() => {
        db.prepare('UPDATE card SET row_id = ? WHERE row_id = ?').run(target?.id ?? null, row.id);
        db.prepare('DELETE FROM board_row WHERE id = ?').run(row.id);
        renumber('board_row', b.id);
        configChanged(actor, b.id, { change: 'row.removed', name: row.name, cards, movedTo: target?.name ?? null });
      })();
      return boardOut(b.id);
    },

    // ===== fields =====
    addField(actor, boardId, input = {}) {
      checkActor(actor);
      const b = boardRow(boardId);
      const def = checkFieldDef(input);
      const defs = q.fields.all(b.id);
      if (defs.some((f) => !f.retired_at && f.name.toLowerCase() === def.name.toLowerCase())) throw invalid(`there's already a field called ${def.name}`);
      tx(() => {
        const newId = Number(db.prepare(`INSERT INTO field (board_id, name, type, required, options, on_face, colour, position)
          VALUES (@board, @name, @type, @required, @options, @on_face, @colour, 0)`)
          .run({ board: b.id, required: 0, options: null, on_face: 0, colour: 0, ...def }).lastInsertRowid);
        reorder('field', b.id, newId, input.position ?? defs.length);
        configChanged(actor, b.id, { change: 'field.added', name: def.name, type: def.type });
      })();
      return boardOut(b.id);
    },

    updateField(actor, boardId, fieldId, input = {}) {
      checkActor(actor);
      const b = boardRow(boardId);
      const f = item('field', b.id, fieldId);
      const def = checkFieldDef(input, f);
      let optionMap = null;
      if (f.type === 'select' || f.type === 'multiselect') {
        if (def.options !== undefined || input.renameOptions != null) {
          const plan = planOptions(b.id, f, def, input);
          def.options = plan.options;
          optionMap = plan.map;
        }
      } else if (input.renameOptions != null) {
        throw invalid('only select fields have options');
      }
      const name = def.name ?? f.name;
      const active = (input.retired === undefined ? !f.retired_at : !input.retired);
      if (active && q.fields.all(b.id).some((x) => x.id !== f.id && !x.retired_at && x.name.toLowerCase() === name.toLowerCase())) {
        throw invalid(`there's already a field called ${name}`);
      }
      tx(() => {
        const what = [];
        for (const [k, v] of Object.entries(def)) {
          if (v !== f[k]) { db.prepare(`UPDATE field SET ${k} = ? WHERE id = ?`).run(v, f.id); what.push(k === 'on_face' ? 'on face' : k); }
        }
        if (input.position !== undefined) { reorder('field', b.id, f.id, input.position); what.push('moved'); }
        if (input.retired !== undefined && !!input.retired !== !!f.retired_at) {
          db.prepare('UPDATE field SET retired_at = ? WHERE id = ?').run(input.retired ? ts() : null, f.id);
          what.push(input.retired ? 'retired' : 'brought back');
        }
        const cards = optionMap ? applyOptionMap(actor, b.id, f, optionMap) : 0;
        if (cards && !what.includes('options')) what.push('options');
        const renamed = optionMap && [...optionMap].filter(([, to]) => to != null);
        const cleared = optionMap && [...optionMap].filter(([, to]) => to == null).map(([o]) => o);
        if (what.length) {
          configChanged(actor, b.id, {
            change: 'field.updated', name: f.name, what,
            ...(renamed?.length ? { renamed: Object.fromEntries(renamed) } : {}),
            ...(cleared?.length ? { cleared } : {}),
            ...(cards ? { cards } : {}),
          });
        }
      })();
      return boardOut(b.id);
    },

    // Only a retired field can be deleted, and only with confirm: its values go with it.
    deleteField(actor, boardId, fieldId, { confirm } = {}) {
      checkActor(actor);
      const b = boardRow(boardId);
      const f = item('field', b.id, fieldId);
      if (!f.retired_at) throw invalid('retire the field first; a retired field can be brought back, a deleted one cannot');
      if (confirm !== true) throw invalid(`deleting ${f.name} removes its value from every card: send confirm: true`);
      tx(() => {
        db.prepare(`UPDATE card SET fields = json_remove(fields, ?) WHERE board_id = ?`).run(`$."${f.id}"`, b.id);
        db.prepare('DELETE FROM field WHERE id = ?').run(f.id);
        renumber('field', b.id);
        configChanged(actor, b.id, { change: 'field.deleted', name: f.name });
      })();
      return boardOut(b.id);
    },

    // ===== config history =====
    listConfigVersions(actor, boardId) {
      checkActor(actor);
      const b = boardRow(boardId);
      const entries = db.prepare(`SELECT json_extract(detail, '$.version') AS version, at, actor, detail FROM activity
        WHERE board_id = ? AND action = 'board.config' ORDER BY id DESC`).all(b.id);
      return entries.map((a) => ({ version: a.version, at: a.at, actor: a.actor, change: JSON.parse(a.detail) }));
    },

    // Puts back the board's name, purpose, rules, columns, rows and fields as they were at `version`.
    // Columns and rows added since are removed if they hold no cards, otherwise kept. Fields added since are retired
    // (values kept); fields deleted since come back empty.
    rollbackConfig(actor, boardId, version) {
      checkActor(actor);
      const b = boardRow(boardId);
      const snap = db.prepare('SELECT config FROM board_config WHERE board_id = ? AND version = ?').get(b.id, Number(version));
      if (!snap) throw notFound(`board ${b.id} has no config version ${version}`);
      const cfg = JSON.parse(snap.config);
      const kept = [];
      tx(() => {
        db.prepare('UPDATE board SET name = ?, purpose = ?, rules = ?, card_size = ? WHERE id = ?').run(cfg.name, cfg.purpose, cfg.rules, cfg.cardSize ?? 'small', b.id);
        for (const [table, list, what] of [['board_column', cfg.columns, 'column'], ['board_row', cfg.rows, 'row']]) {
          const current = db.prepare(`SELECT id, name FROM ${table} WHERE board_id = ?`).all(b.id);
          const ids = new Set(list.map((x) => x.id));
          const ref = table === 'board_column' ? 'column_id' : 'row_id';
          let extra = 1000;
          for (const x of current.filter((c) => !ids.has(c.id))) {
            const used = db.prepare(`SELECT COUNT(*) AS n FROM card WHERE ${ref} = ?`).get(x.id).n;
            if (used) { kept.push(`${what} ${x.name}`); db.prepare(`UPDATE ${table} SET position = ? WHERE id = ?`).run(extra++, x.id); }
            else db.prepare(`DELETE FROM ${table} WHERE id = ?`).run(x.id);
          }
          for (const x of list) {
            if (current.some((c) => c.id === x.id)) db.prepare(`UPDATE ${table} SET name = ?, position = ? WHERE id = ?`).run(x.name, x.position, x.id);
            else x.id = Number(db.prepare(`INSERT INTO ${table} (board_id, name, position) VALUES (?, ?, ?)`).run(b.id, x.name, x.position).lastInsertRowid);
            if (table === 'board_column') db.prepare('UPDATE board_column SET done = ? WHERE id = ?').run(x.done ? 1 : 0, x.id);
          }
          renumber(table, b.id);
        }
        const rows = q.rows.all(b.id);
        if (rows.length) db.prepare('UPDATE card SET row_id = ? WHERE board_id = ? AND row_id IS NULL').run(rows[0].id, b.id);
        const current = q.fields.all(b.id);
        const ids = new Set(cfg.fields.map((f) => f.id));
        for (const f of current.filter((c) => !ids.has(c.id) && !c.retired_at)) {
          db.prepare('UPDATE field SET retired_at = ?, position = ? WHERE id = ?').run(ts(), 1000 + f.position, f.id);
        }
        for (const f of cfg.fields) {
          // An option renamed or added since stays while cards still hold it, as columns and rows with cards do.
          let options = f.options;
          if (options) {
            const extra = [...optionUse(b.id, f).keys()].filter((o) => !options.includes(o));
            if (extra.length) { options = [...options, ...extra]; kept.push(...extra.map((o) => `option ${o} of ${f.name}`)); }
          }
          const row = { name: f.name, required: f.required ? 1 : 0, options: options ? JSON.stringify(options) : null,
            on_face: f.onFace ? 1 : 0, colour: f.colour ? 1 : 0, position: f.position, retired_at: f.retired ? ts() : null };
          if (current.some((c) => c.id === f.id)) {
            db.prepare(`UPDATE field SET name = @name, required = @required, options = @options, on_face = @on_face, colour = @colour,
              position = @position, retired_at = CASE WHEN @retired_at IS NULL THEN NULL ELSE COALESCE(retired_at, @retired_at) END
              WHERE id = @id`).run({ ...row, id: f.id });
          } else {
            db.prepare(`INSERT INTO field (board_id, name, type, required, options, on_face, colour, position, retired_at)
              VALUES (@board, @name, @type, @required, @options, @on_face, @colour, @position, @retired_at)`).run({ ...row, board: b.id, type: f.type });
          }
        }
        renumber('field', b.id);
        configChanged(actor, b.id, { change: 'rollback', to: Number(version), kept });
      })();
      return { ...boardOut(b.id), kept };
    },

    // ===== cards =====
    // The board as the UI shows it: each cell (column × row) with its first `perCell` cards and its total.
    boardView(actor, boardId, { perCell = PAGE } = {}) {
      checkActor(actor);
      const board = boardOut(boardId);
      const cards = db.prepare(`SELECT c.*, (SELECT COUNT(*) FROM comment m WHERE m.card_id = c.id) AS n_comments
        FROM card c WHERE board_id = ? AND archived_at IS NULL ORDER BY position, id`).all(board.id);
      const cells = new Map();
      for (const c of cards) {
        const key = `${c.column_id}:${c.row_id ?? ''}`;
        if (!cells.has(key)) cells.set(key, { columnId: c.column_id, rowId: c.row_id, total: 0, cards: [] });
        const cell = cells.get(key);
        cell.total++;
        if (cell.cards.length < perCell) cell.cards.push(c);
      }
      return {
        board,
        cells: [...cells.values()].map((cell) => ({ ...cell, cards: cell.cards.map((c) => cardOut(c)) })),
        archivedCards: db.prepare('SELECT COUNT(*) AS n FROM card WHERE board_id = ? AND archived_at IS NOT NULL').get(board.id).n,
      };
    },

    listCards(actor, boardId, { column, row, archived = false, text: search, updatedSince, limit = PAGE, offset = 0 } = {}) {
      checkActor(actor);
      const b = boardRow(boardId);
      const where = ['board_id = @board', archived ? 'archived_at IS NOT NULL' : 'archived_at IS NULL'];
      const p = { board: b.id };
      if (column != null) { where.push('column_id = @column'); p.column = item('column', b.id, column).id; }
      if (row != null) { where.push('row_id IS @row'); p.row = row === 'none' ? null : item('row', b.id, row).id; }
      if (search) { where.push("(title LIKE @s ESCAPE '\\' OR description LIKE @s ESCAPE '\\' OR external_id LIKE @s ESCAPE '\\')"); p.s = `%${String(search).replace(/[\\%_]/g, '\\$&')}%`; }
      if (updatedSince) { where.push('updated_at > @since'); p.since = String(updatedSince); }
      const w = where.join(' AND ');
      limit = Math.min(Math.max(Number(limit) || PAGE, 1), 200);
      offset = Math.max(Number(offset) || 0, 0);
      const order = archived ? 'archived_at DESC, id DESC' : 'position, id';
      return {
        total: db.prepare(`SELECT COUNT(*) AS n FROM card WHERE ${w}`).get(p).n,
        cards: db.prepare(`SELECT * FROM card WHERE ${w} ORDER BY ${order} LIMIT ${limit} OFFSET ${offset}`).all(p).map((c) => cardOut(c)),
      };
    },

    getCard(actor, cardId) {
      checkActor(actor);
      const c = cardRow(cardId);
      return cardOut(c, {
        commentList: db.prepare('SELECT id, actor, body, created_at AS at FROM comment WHERE card_id = ? ORDER BY id').all(c.id),
        activity: db.prepare(`SELECT id, at, actor, action, detail FROM activity WHERE card_id = ? ORDER BY id DESC LIMIT 50`)
          .all(c.id).map((a) => ({ ...a, detail: a.detail ? JSON.parse(a.detail) : null })),
      });
    },

    // With an external id that's already on the board, this updates that card instead (no version needed), so
    // clients can re-send without making duplicates.
    createCard(actor, boardId, input = {}) {
      checkActor(actor);
      const b = boardRow(boardId);
      if (b.archived_at) throw invalid('this board is archived');
      const externalId = input.externalId == null || input.externalId === '' ? null : text(String(input.externalId), 'External id', { max: 200 });
      if (externalId) {
        const existing = q.cardByExt.get(b.id, externalId);
        if (existing) {
          const updated = core.updateCard(actor, existing.id, { ...input, externalId: undefined, version: existing.version, _upsert: true });
          const placed = input.column != null || input.row != null ? core.moveCard(actor, existing.id, { column: input.column, row: input.row }) : updated;
          return { ...placed, upserted: true };
        }
      }
      const title = text(input.title, 'Title', { required: true, max: 300 });
      const description = text(input.description, 'Description', { max: 50000 });
      const { fields } = mergeFields(b.id, {}, input.fields, { creating: true });
      const { col, row } = place(b.id, input.column, input.row);
      const newId = tx(() => {
        const at = ts();
        const position = positionAt(b.id, col.id, row?.id ?? null, input.index ?? 0);
        const cardId = Number(db.prepare(`INSERT INTO card (board_id, column_id, row_id, position, title, description, fields,
            external_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .run(b.id, col.id, row?.id ?? null, position, title, description, JSON.stringify(fields), externalId, at, at).lastInsertRowid);
        log(actor, 'card.created', { boardId: b.id, cardId, detail: { title, column: col.name, row: row?.name ?? null } });
        return cardId;
      })();
      return cardOut(q.card.get(newId));
    },

    updateCard(actor, cardId, input = {}) {
      checkActor(actor);
      const c = cardRow(cardId);
      checkVersion(c, input.version, { required: true });
      const set = {};
      const changed = [];
      if (input.title !== undefined) set.title = text(input.title, 'Title', { required: true, max: 300 });
      if (input.description !== undefined) set.description = text(input.description, 'Description', { max: 50000 });
      if (input.externalId !== undefined) {
        set.external_id = input.externalId == null || input.externalId === '' ? null : text(String(input.externalId), 'External id', { max: 200 });
        if (set.external_id) {
          const other = q.cardByExt.get(c.board_id, set.external_id);
          if (other && other.id !== c.id) throw new CoreError('conflict', `card ${other.id} already has external id ${set.external_id}`);
        }
      }
      for (const k of Object.keys(set)) if (set[k] !== c[k]) changed.push(k === 'external_id' ? 'external id' : k);
      const merged = mergeFields(c.board_id, JSON.parse(c.fields), input.fields, { creating: false });
      changed.push(...merged.changed);
      if (!changed.length) return cardOut(c);
      tx(() => {
        db.prepare(`UPDATE card SET title = @title, description = @description, external_id = @external_id, fields = @fields,
          version = version + 1, updated_at = @at WHERE id = @id`).run({
          title: c.title, description: c.description, external_id: c.external_id, ...set,
          fields: JSON.stringify(merged.fields), at: ts(), id: c.id,
        });
        log(actor, 'card.updated', { boardId: c.board_id, cardId: c.id, detail: { title: set.title ?? c.title, changed, ...(input._upsert ? { by: 'external id' } : {}) } });
      })();
      return cardOut(q.card.get(c.id));
    },

    // Column and row default to where the card is now; index is the slot in the target cell (0 = top).
    moveCard(actor, cardId, { column, row, index, version } = {}) {
      checkActor(actor);
      const c = cardRow(cardId);
      checkVersion(c, version, { required: false });
      if (c.archived_at) throw invalid('this card is archived: restore it first');
      const { col, row: r } = place(c.board_id, column ?? c.column_id, row === undefined ? c.row_id : row);
      const rowId = r?.id ?? null;
      const sameCell = col.id === c.column_id && rowId === c.row_id;
      if (sameCell && index == null) return cardOut(c);
      tx(() => {
        const position = positionAt(c.board_id, col.id, rowId, index ?? 0, c.id);
        db.prepare('UPDATE card SET column_id = ?, row_id = ?, position = ?, version = version + 1, updated_at = ? WHERE id = ?')
          .run(col.id, rowId, position, ts(), c.id);
        if (!sameCell) {
          log(actor, 'card.moved', { boardId: c.board_id, cardId: c.id, detail: { title: c.title, from: where(c.board_id, c.column_id, c.row_id), to: where(c.board_id, col.id, rowId) } });
        }
      })();
      return cardOut(q.card.get(c.id));
    },

    archiveCard(actor, cardId, { version } = {}) {
      checkActor(actor);
      const c = cardRow(cardId);
      checkVersion(c, version, { required: false });
      if (c.archived_at) return cardOut(c);
      tx(() => {
        db.prepare('UPDATE card SET archived_at = ?, version = version + 1, updated_at = ? WHERE id = ?').run(ts(), ts(), c.id);
        log(actor, 'card.archived', { boardId: c.board_id, cardId: c.id, detail: { title: c.title } });
      })();
      return cardOut(q.card.get(c.id));
    },

    // Back to the top of the cell it was in.
    restoreCard(actor, cardId) {
      checkActor(actor);
      const c = cardRow(cardId);
      if (!c.archived_at) return cardOut(c);
      tx(() => {
        const position = positionAt(c.board_id, c.column_id, c.row_id, 0, c.id);
        db.prepare('UPDATE card SET archived_at = NULL, position = ?, version = version + 1, updated_at = ? WHERE id = ?').run(position, ts(), c.id);
        log(actor, 'card.restored', { boardId: c.board_id, cardId: c.id, detail: { title: c.title } });
      })();
      return cardOut(q.card.get(c.id));
    },

    deleteCard(actor, cardId, { confirm } = {}) {
      checkActor(actor);
      const c = cardRow(cardId);
      if (confirm !== true) throw invalid('deleting a card cannot be undone: send confirm: true (or archive it instead)');
      tx(() => {
        db.prepare('DELETE FROM card WHERE id = ?').run(c.id);
        log(actor, 'card.deleted', { boardId: c.board_id, cardId: c.id, detail: { title: c.title } });
      })();
      return { deleted: true };
    },

    // The "archive cards in this column older than N days" button: by last change.
    archiveOlderThan(actor, boardId, columnId, days) {
      checkActor(actor);
      const b = boardRow(boardId);
      const col = item('column', b.id, columnId);
      const d = Number(days);
      if (!Number.isInteger(d) || d < 0) throw invalid('days must be a whole number');
      const before = new Date(now().getTime() - d * 86400000).toISOString();
      const cards = db.prepare('SELECT id, title FROM card WHERE column_id = ? AND archived_at IS NULL AND updated_at < ?').all(col.id, before);
      tx(() => {
        const set = db.prepare('UPDATE card SET archived_at = ?, version = version + 1, updated_at = ? WHERE id = ?');
        for (const c of cards) {
          set.run(ts(), ts(), c.id);
          log(actor, 'card.archived', { boardId: b.id, cardId: c.id, detail: { title: c.title, olderThanDays: d } });
        }
      })();
      return { archived: cards.length };
    },

    commentCard(actor, cardId, body) {
      checkActor(actor);
      const c = cardRow(cardId);
      const t = text(body, 'Comment', { required: true, max: 10000 });
      tx(() => {
        db.prepare('INSERT INTO comment (card_id, actor, body, created_at) VALUES (?, ?, ?, ?)').run(c.id, actor, t, ts());
        db.prepare('UPDATE card SET updated_at = ? WHERE id = ?').run(ts(), c.id);
        log(actor, 'card.commented', { boardId: c.board_id, cardId: c.id, detail: { title: c.title } });
      })();
      return core.getCard(actor, c.id);
    },

    // ===== export =====
    // A board as a JSON document that stands on its own, apart from the database: its setup and, unless cards is
    // false, every card (archived ones too, flagged) with its comments, in board order. Columns, rows and fields are
    // named, not given by id. formatVersion changes only when this shape does, not with the database schema. Not
    // included: the activity log, the setup history, card versions, MCP tokens.
    exportBoard(actor, boardId, { cards = true } = {}) {
      checkActor(actor);
      const b = boardOut(boardId);
      // Live field names are unique; a retired field can share one, so it gets a suffix to keep card values apart.
      const taken = new Set(b.fields.filter((f) => !f.retired).map((f) => f.name.toLowerCase()));
      const fieldName = new Map();
      for (const f of b.fields) {
        let n = f.name;
        if (f.retired) {
          let i = 1;
          while (taken.has(n.toLowerCase())) n = `${f.name} (retired${++i > 2 ? ` ${i - 1}` : ''})`;
          taken.add(n.toLowerCase());
        }
        fieldName.set(String(f.id), n);
      }
      const out = {
        format: EXPORT_FORMAT, formatVersion: EXPORT_VERSION, exportedAt: ts(),
        board: {
          name: b.name, purpose: b.purpose, rules: b.rules, cardSize: b.cardSize, archived: b.archived || undefined,
          columns: b.columns.map((c) => ({ name: c.name, ...(c.done ? { done: true } : {}) })),
          rows: b.rows.map((r) => r.name),
          fields: b.fields.map((f) => ({
            name: fieldName.get(String(f.id)), type: f.type, ...(f.options ? { options: f.options } : {}),
            ...(f.required ? { required: true } : {}), ...(f.onFace ? { onFace: true } : {}), ...(f.colour ? { colour: true } : {}),
            ...(f.retired ? { retired: true } : {}),
          })),
        },
      };
      if (!cards) return out;
      const colName = new Map(b.columns.map((c) => [c.id, c.name]));
      const rowName = new Map(b.rows.map((r) => [r.id, r.name]));
      const comments = new Map();
      for (const m of db.prepare(`SELECT m.card_id, m.actor, m.body, m.created_at FROM comment m JOIN card c ON c.id = m.card_id
          WHERE c.board_id = ? ORDER BY m.id`).all(b.id)) {
        if (!comments.has(m.card_id)) comments.set(m.card_id, []);
        comments.get(m.card_id).push({ actor: m.actor, body: m.body, at: m.created_at });
      }
      const rows = db.prepare(`SELECT c.* FROM card c JOIN board_column bc ON bc.id = c.column_id LEFT JOIN board_row br ON br.id = c.row_id
        WHERE c.board_id = ? ORDER BY c.archived_at IS NOT NULL, bc.position, br.position, c.position, c.id`).all(b.id);
      out.cards = rows.map((c) => {
        const fields = {};
        for (const [fid, v] of Object.entries(JSON.parse(c.fields))) if (fieldName.has(fid)) fields[fieldName.get(fid)] = v;
        return {
          id: c.id, title: c.title, column: colName.get(c.column_id), ...(b.rows.length ? { row: rowName.get(c.row_id) ?? null } : {}),
          ...(c.description ? { description: c.description } : {}), fields,
          ...(c.external_id ? { externalId: c.external_id } : {}),
          ...(c.archived_at ? { archived: true, archivedAt: c.archived_at } : {}),
          createdAt: c.created_at, updatedAt: c.updated_at,
          ...(comments.has(c.id) ? { comments: comments.get(c.id) } : {}),
        };
      });
      out.counts = { cards: rows.filter((c) => !c.archived_at).length, archived: rows.filter((c) => c.archived_at).length };
      return out;
    },

    // Which board a card is on (for token scope checks), without the rest of the card.
    boardOfCard(cardId) {
      return cardRow(cardId).board_id;
    },

    // ===== MCP tokens =====
    // Named, scoped tokens, one per client. Managed from the UI only; the token's name is its actor.
    listTokens(actor) {
      checkUi(actor);
      return db.prepare('SELECT * FROM token WHERE revoked_at IS NULL ORDER BY name').all().map(tokenOut);
    },

    // Returns the token with its secret: the only time the secret is ever shown.
    createToken(actor, input = {}) {
      checkUi(actor);
      const name = text(input.name, 'Token name', { required: true, max: 40 }).toLowerCase();
      if (!ACTOR.test(name) || name === 'ui') throw invalid('a token name is lower-case letters, digits and dashes (not "ui"), e.g. films');
      if (db.prepare('SELECT 1 FROM token WHERE name = ? AND revoked_at IS NULL').get(name)) throw invalid(`there's already a token called ${name}`);
      const { access, boards } = checkScope(input);
      const secret = `ema_${randomBytes(32).toString('base64url')}`;
      const newId = tx(() => {
        const tokenId = Number(db.prepare(`INSERT INTO token (name, hash, hint, access, boards, created_at)
          VALUES (?, ?, ?, ?, ?, ?)`).run(name, hashSecret(secret), secret.slice(-4), access, boards && JSON.stringify(boards), ts()).lastInsertRowid);
        log(actor, 'token.created', { detail: { name, access, boards } });
        return tokenId;
      })();
      return { ...tokenOut(tokenRow(newId)), secret };
    },

    updateToken(actor, tokenId, input = {}) {
      checkUi(actor);
      const t = tokenRow(tokenId);
      const { access, boards } = checkScope({ access: input.access ?? t.access, boards: input.boards !== undefined ? input.boards : (t.boards && JSON.parse(t.boards)) });
      tx(() => {
        db.prepare('UPDATE token SET access = ?, boards = ? WHERE id = ?').run(access, boards && JSON.stringify(boards), t.id);
        log(actor, 'token.updated', { detail: { name: t.name, access, boards } });
      })();
      return tokenOut(tokenRow(t.id));
    },

    revokeToken(actor, tokenId) {
      checkUi(actor);
      const t = tokenRow(tokenId);
      tx(() => {
        db.prepare('UPDATE token SET revoked_at = ? WHERE id = ?').run(ts(), t.id);
        log(actor, 'token.revoked', { detail: { name: t.name } });
      })();
      return { revoked: true };
    },

    // The live token for a secret, or null. Notes when it was last used (at most once a minute, to spare writes).
    authenticate(secret) {
      if (typeof secret !== 'string' || !secret.startsWith('ema_')) return null;
      const t = db.prepare('SELECT * FROM token WHERE hash = ? AND revoked_at IS NULL').get(hashSecret(secret));
      if (!t) return null;
      const at = ts();
      if (!t.last_used_at || Date.parse(at) - Date.parse(t.last_used_at) > 60000) {
        db.prepare('UPDATE token SET last_used_at = ? WHERE id = ?').run(at, t.id);
        t.last_used_at = at;
      }
      return tokenOut(t);
    },

    // A board created with a token scoped to a list of boards joins that list, so the client can use what it made.
    grantBoard(tokenId, boardId) {
      const t = tokenRow(tokenId);
      if (!t.boards) return;
      const list = JSON.parse(t.boards);
      if (!list.includes(Number(boardId))) {
        db.prepare('UPDATE token SET boards = ? WHERE id = ?').run(JSON.stringify([...list, Number(boardId)]), t.id);
      }
    },

    // ===== activity =====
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

  // Put item `itemId` at slot `index` among its board's columns/rows/fields, then number them 1..n.
  function reorder(table, boardId, itemId, index) {
    const list = db.prepare(`SELECT id FROM ${table} WHERE board_id = ? AND id != ? ORDER BY position, id`).all(boardId, itemId).map((x) => x.id);
    const i = Math.max(0, Math.min(Number(index), list.length));
    list.splice(Number.isFinite(i) ? i : list.length, 0, itemId);
    const set = db.prepare(`UPDATE ${table} SET position = ? WHERE id = ?`);
    list.forEach((x, n) => set.run(n + 1, x));
  }
  function renumber(table, boardId) {
    const list = db.prepare(`SELECT id FROM ${table} WHERE board_id = ? ORDER BY position, id`).all(boardId);
    const set = db.prepare(`UPDATE ${table} SET position = ? WHERE id = ?`);
    list.forEach((x, n) => set.run(n + 1, x.id));
  }

  return core;
}
