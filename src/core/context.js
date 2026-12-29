// What every part of the core shares: the database and clock, the common statements, transactions, the history,
// and reading a board and its stages, lanes and fields.
import { invalid, notFound } from './rules.js';
import { who } from './checks.js';
import { createLive } from './live.js';

export function createContext({ db, now }) {
  const ts = () => now().toISOString();
  const live = createLive({ now });

  // ---------- statements ----------
  const q = {
    history: db.prepare(`INSERT INTO history (at, actor, user_id, board_id, card_id, action, detail)
      VALUES (@at, @actor, @userId, @boardId, @cardId, @action, @detail)`),
    board: db.prepare('SELECT * FROM board WHERE id = ?'),
    stages: db.prepare('SELECT id, name, position, finished, colour, card_size AS cardSize, cards_per_row AS cardsPerRow FROM stage WHERE board_id = ? ORDER BY position, id'),
    lanes: db.prepare('SELECT id, name, position FROM lane WHERE board_id = ? ORDER BY position, id'),
    fields: db.prepare('SELECT * FROM field WHERE board_id = ? ORDER BY position, id'),
    card: db.prepare('SELECT * FROM card WHERE id = ?'),
    cardByClientId: db.prepare('SELECT * FROM card WHERE board_id = ? AND client_card_id = ?'),
    cell: db.prepare(`SELECT id, position FROM card WHERE board_id = @board AND stage_id = @stage AND lane_id = @lane
      AND archived_at IS NULL AND id != @except ORDER BY position, id`),
    touchBoard: db.prepare('UPDATE board SET updated_at = ? WHERE id = ?'),
    commentCount: db.prepare('SELECT COUNT(*) AS n FROM comment WHERE card_id = ?'),
  };

  // Notes a change in the history, and tells whoever has the board open.
  function log(actor, action, { boardId = null, cardId = null, detail = null } = {}) {
    const { client, userId } = who(actor);
    q.history.run({ at: ts(), actor: client, userId, boardId, cardId, action, detail: detail && JSON.stringify(detail) });
    if (boardId != null) live.changed(boardId);
  }

  // ---------- boards and their settings ----------
  function fieldOut(f) {
    return {
      id: f.id, name: f.name, type: f.type, required: !!f.required, options: f.options ? JSON.parse(f.options) : null,
      showOn: JSON.parse(f.show_on), pictureSize: f.picture_size ?? null, colourMode: f.colour_mode, fieldColour: f.field_colour ?? null, position: f.position, retired: !!f.retired_at,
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
      id: b.id, name: b.name, purpose: b.purpose, rules: b.rules, cardSize: b.card_size,
      locked: b.password_hash != null, archived: !!b.archived_at,
      createdAt: b.created_at, updatedAt: b.updated_at,
      stages: q.stages.all(b.id).map((x) => ({ ...x, finished: !!x.finished, colour: x.colour ?? null })), lanes: q.lanes.all(b.id), fields: q.fields.all(b.id).map(fieldOut),
    };
  }
  // Every change to a board's settings goes in the history.
  function settingsChanged(actor, boardId, change) {
    q.touchBoard.run(ts(), boardId);
    log(actor, 'board.settings', { boardId, detail: change });
  }
  const tx = (fn) => db.transaction(fn);

  // A stage, lane or field named by id or by name (case-insensitive). Field names match live fields first.
  function item(kind, boardId, key) {
    const list = kind === 'stage' ? q.stages.all(boardId) : kind === 'lane' ? q.lanes.all(boardId) : q.fields.all(boardId);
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

  // Put item `itemId` at slot `index` among its board's stages/lanes/fields, then number them 1..n.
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

  return { db, now, ts, live, q, tx, log, boardRow, boardOut, settingsChanged, item, reorder, renumber };
}
