// Cards and their comments, and the board view made of them.
import { CoreError, invalid, notFound, PAGE, BOARD_PAGE } from './rules.js';
import { who, checkActor, text, fieldValue } from './checks.js';
import { contains, fieldFilter } from './filter.js';

const SORTABLE = ['text', 'number', 'date', 'select']; // the field types cards can be sorted by (public/js/sort.js has them too)
const COLLATOR = new Intl.Collator('en', { numeric: true, sensitivity: 'base' }); // a = A = á, and 9 before 10

export function cardsApi({ db, now, ts, live, q, tx, log, boardRow, boardOut, item }) {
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

  // ---------- helpers ----------
  function cardOut(c, extra = {}) {
    return {
      id: c.id, boardId: c.board_id, stageId: c.stage_id, laneId: c.lane_id, position: c.position,
      title: c.title, description: c.description, fields: JSON.parse(c.fields), clientCardId: c.client_card_id,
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
  // Where a card lands: the stage and the lane (default: the first of each).
  function place(boardId, stageKey, laneKey) {
    const stages = q.stages.all(boardId);
    const lanes = q.lanes.all(boardId);
    const pick = (list, key) => (typeof key === 'string' && !/^\d+$/.test(key)
      ? list.find((x) => x.name.toLowerCase() === key.trim().toLowerCase())
      : list.find((x) => x.id === Number(key)));
    const stage = stageKey == null ? stages[0] : pick(stages, stageKey);
    if (!stage) throw invalid(`stage ${stageKey} is not on this board`);
    const lane = laneKey == null ? lanes[0] : pick(lanes, laneKey);
    if (!lane) throw invalid(`lane ${laneKey} is not on this board`);
    return { stage, lane };
  }
  // A position for slot `index` (0 = top) in a cell, not counting the card itself.
  function positionAt(boardId, stageId, laneId, index, except = 0) {
    let cell = q.cell.all({ board: boardId, stage: stageId, lane: laneId, except });
    const tight = cell.some((c, i) => i && c.position - cell[i - 1].position < 1e-6);
    if (tight) { // renumber the cell so there's room again
      const set = db.prepare('UPDATE card SET position = ? WHERE id = ?');
      cell.forEach((c, i) => set.run(i, c.id));
      cell = q.cell.all({ board: boardId, stage: stageId, lane: laneId, except });
    }
    const i = Math.max(0, Math.min(index ?? 0, cell.length));
    if (!cell.length) return 0;
    if (i === 0) return cell[0].position - 1;
    if (i === cell.length) return cell.at(-1).position + 1;
    return (cell[i - 1].position + cell[i].position) / 2;
  }

  // The cards in one stage and lane, in order; and puts them in a new one. The cards themselves don't change, so neither do
  // their versions, and nothing goes in the history (as when a card is dragged within its stage).
  const inCell = (stage, lane) => db.prepare(`SELECT id, title, fields, created_at FROM card WHERE stage_id = ? AND lane_id = ?
    AND archived_at IS NULL ORDER BY position, id`).all(stage.id, lane.id);
  function setOrder(boardId, before, after) {
    const changed = after.some((id, i) => id !== before[i]);
    if (changed) {
      const set = db.prepare('UPDATE card SET position = ? WHERE id = ?');
      after.forEach((id, i) => set.run(i, id));
      live.changed(boardId);
    }
    return { changed, before };
  }
  // What to compare when sorting by `by`: 'title', 'added' (when the card was made) or a field. Null: the card has no value.
  function sortKey(boardId, by) {
    if (by === 'title') return (c) => c.title;
    if (by === 'added') return (c) => c.created_at;
    const f = item('field', boardId, by);
    if (f.retired_at || !SORTABLE.includes(f.type)) throw invalid(`cards can't be sorted by ${f.name}`);
    const options = f.type === 'select' ? JSON.parse(f.options) : null;
    return (c) => {
      const v = JSON.parse(c.fields)[f.id] ?? null;
      return v !== null && options ? options.indexOf(v) : v; // a select sorts in the order of its options
    };
  }

  const where = (boardId, stageId, laneId) => ({
    stage: q.stages.all(boardId).find((x) => x.id === stageId)?.name,
    lane: q.lanes.all(boardId).find((x) => x.id === laneId)?.name,
  });

  const api = {
    // The board as the UI shows it: each cell (stage × lane) with its first `perCell` cards and its total. `shown` asks for
    // more in some cells: { "stageId:laneId": how many }. `rev` is the board's revision (live.js).
    boardView(actor, boardId, { perCell = BOARD_PAGE, shown = {} } = {}) {
      checkActor(actor);
      const board = boardOut(boardId);
      const cards = db.prepare(`SELECT c.*, (SELECT COUNT(*) FROM comment m WHERE m.card_id = c.id) AS n_comments
        FROM card c WHERE board_id = ? AND archived_at IS NULL ORDER BY position, id`).all(board.id);
      const cells = new Map();
      for (const c of cards) {
        const key = `${c.stage_id}:${c.lane_id ?? ''}`;
        if (!cells.has(key)) cells.set(key, { stageId: c.stage_id, laneId: c.lane_id, total: 0, cards: [] });
        const cell = cells.get(key);
        cell.total++;
        if (cell.cards.length < Math.max(perCell, shown[key] ?? 0)) cell.cards.push(c);
      }
      return {
        rev: live.rev(board.id),
        board,
        cells: [...cells.values()].map((cell) => ({ ...cell, cards: cell.cards.map((c) => cardOut(c)) })),
        archivedCards: db.prepare('SELECT COUNT(*) AS n FROM card WHERE board_id = ? AND archived_at IS NOT NULL').get(board.id).n,
      };
    },

    // `fields` narrows by field values, { field id or name: condition } (filter.js); a card has to meet them all.
    listCards(actor, boardId, { stage, lane, archived = false, text: search, fields, updatedSince, limit = PAGE, offset = 0 } = {}) {
      checkActor(actor);
      const b = boardRow(boardId);
      const where = ['board_id = @board', archived ? 'archived_at IS NOT NULL' : 'archived_at IS NULL'];
      const p = { board: b.id };
      if (stage != null) { where.push('stage_id = @stage'); p.stage = item('stage', b.id, stage).id; }
      if (lane != null) { where.push('lane_id = @lane'); p.lane = item('lane', b.id, lane).id; }
      if (search) { where.push("(title LIKE @s ESCAPE '\\' OR description LIKE @s ESCAPE '\\' OR client_card_id LIKE @s ESCAPE '\\')"); p.s = contains(search); }
      Object.entries(fields ?? {}).forEach(([key, want], i) => {
        const { sql, params } = fieldFilter(item('field', b.id, key), want, `f${i}`);
        where.push(sql);
        Object.assign(p, params);
      });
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
        commentList: db.prepare('SELECT id, actor, user_id AS userId, body, created_at AS at FROM comment WHERE card_id = ? ORDER BY id').all(c.id),
        history: db.prepare(`SELECT id, at, actor, user_id AS userId, action, detail FROM history WHERE card_id = ? ORDER BY id DESC LIMIT 50`)
          .all(c.id).map((a) => ({ ...a, detail: a.detail ? JSON.parse(a.detail) : null })),
      });
    },

    // With a client's card id that's already on the board, this updates that card instead (no version needed), so
    // clients can re-send without making duplicates. An archived card stays archived (the reply says so): restoring
    // it is the client's call.
    createCard(actor, boardId, input = {}) {
      checkActor(actor);
      const b = boardRow(boardId);
      if (b.archived_at) throw invalid('this board is archived');
      const clientCardId = input.clientCardId == null || input.clientCardId === '' ? null : text(String(input.clientCardId), "MCP client's id", { max: 200 });
      if (clientCardId) {
        const existing = q.cardByClientId.get(b.id, clientCardId);
        if (existing) {
          const updated = api.updateCard(actor, existing.id, { ...input, clientCardId: undefined, version: existing.version, _upsert: true });
          const placed = (input.stage != null || input.lane != null) && !existing.archived_at
            ? api.moveCard(actor, existing.id, { stage: input.stage, lane: input.lane }) : updated;
          return { ...placed, upserted: true };
        }
      }
      const title = text(input.title, 'Title', { required: true, max: 300 });
      const description = text(input.description, 'Description', { max: 50000 });
      const { fields } = mergeFields(b.id, {}, input.fields, { creating: true });
      const { stage, lane } = place(b.id, input.stage, input.lane);
      const newId = tx(() => {
        const at = ts();
        const position = positionAt(b.id, stage.id, lane.id, input.index ?? 0);
        const cardId = Number(db.prepare(`INSERT INTO card (board_id, stage_id, lane_id, position, title, description, fields,
            client_card_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .run(b.id, stage.id, lane.id, position, title, description, JSON.stringify(fields), clientCardId, at, at).lastInsertRowid);
        log(actor, 'card.created', { boardId: b.id, cardId, detail: { title, stage: stage.name, lane: lane.name } });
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
      if (input.clientCardId !== undefined) {
        set.client_card_id = input.clientCardId == null || input.clientCardId === '' ? null : text(String(input.clientCardId), "MCP client's id", { max: 200 });
        if (set.client_card_id) {
          const other = q.cardByClientId.get(c.board_id, set.client_card_id);
          if (other && other.id !== c.id) throw new CoreError('conflict', `card ${other.id} already has the client card id ${set.client_card_id}`);
        }
      }
      for (const k of Object.keys(set)) if (set[k] !== c[k]) changed.push(k === 'client_card_id' ? "MCP client's id" : k);
      const merged = mergeFields(c.board_id, JSON.parse(c.fields), input.fields, { creating: false });
      changed.push(...merged.changed);
      if (!changed.length) return cardOut(c);
      tx(() => {
        db.prepare(`UPDATE card SET title = @title, description = @description, client_card_id = @client_card_id, fields = @fields,
          version = version + 1, updated_at = @at WHERE id = @id`).run({
          title: c.title, description: c.description, client_card_id: c.client_card_id, ...set,
          fields: JSON.stringify(merged.fields), at: ts(), id: c.id,
        });
        log(actor, 'card.updated', { boardId: c.board_id, cardId: c.id, detail: { title: set.title ?? c.title, changed, ...(input._upsert ? { by: 're-sent' } : {}) } });
      })();
      return cardOut(q.card.get(c.id));
    },

    // Stage and lane default to where the card is now; index is the slot in the target cell (0 = top).
    moveCard(actor, cardId, { stage, lane, index, version } = {}) {
      checkActor(actor);
      const c = cardRow(cardId);
      checkVersion(c, version, { required: false });
      if (c.archived_at) throw invalid('this card is archived: restore it first');
      const to = place(c.board_id, stage ?? c.stage_id, lane === undefined ? c.lane_id : lane);
      const laneId = to.lane.id;
      const sameCell = to.stage.id === c.stage_id && laneId === c.lane_id;
      if (sameCell && index == null) return cardOut(c);
      tx(() => {
        const position = positionAt(c.board_id, to.stage.id, laneId, index ?? 0, c.id);
        db.prepare('UPDATE card SET stage_id = ?, lane_id = ?, position = ?, version = version + 1, updated_at = ? WHERE id = ?')
          .run(to.stage.id, laneId, position, ts(), c.id);
        if (!sameCell) {
          log(actor, 'card.moved', { boardId: c.board_id, cardId: c.id, detail: { title: c.title, from: where(c.board_id, c.stage_id, c.lane_id), to: where(c.board_id, to.stage.id, laneId) } });
        } else live.changed(c.board_id); // a new order isn't worth a line in the history, but open boards show it
      })();
      return cardOut(q.card.get(c.id));
    },

    // Puts the cards of a stage, in one lane, in order once. Cards without a value go last either way, and equal ones stay as
    // they were. `before` is the order until now, for orderCards to put back.
    sortCards(actor, boardId, { stage, lane, by, desc = false } = {}) {
      checkActor(actor);
      const b = boardRow(boardId);
      const key = sortKey(b.id, by);
      const at = place(b.id, stage, lane);
      return tx(() => {
        const cards = inCell(at.stage, at.lane);
        const keys = new Map(cards.map((c) => [c.id, key(c)]));
        const before = cards.map((c) => c.id);
        return setOrder(b.id, before, [...before].sort((a, z) => {
          const x = keys.get(a), y = keys.get(z);
          if (x === null || y === null) return (x === null) - (y === null);
          return (desc ? -1 : 1) * (typeof x === 'string' ? COLLATOR.compare(x, y) : x - y);
        }));
      })();
    },

    // Puts the cards of a stage, in one lane, in the order given (ids). Cards that have left since are skipped, and ones
    // that have come in since stay at the top, where new cards go.
    orderCards(actor, boardId, { stage, lane, cards } = {}) {
      checkActor(actor);
      const b = boardRow(boardId);
      if (!Array.isArray(cards)) throw invalid('cards must be a list of card ids');
      const at = place(b.id, stage, lane);
      return tx(() => {
        const before = inCell(at.stage, at.lane).map((c) => c.id);
        const wanted = [...new Set(cards)].filter((id) => before.includes(id));
        return setOrder(b.id, before, [...before.filter((id) => !wanted.includes(id)), ...wanted]);
      })();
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
        const position = positionAt(c.board_id, c.stage_id, c.lane_id, 0, c.id);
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

    // The "archive cards in this stage older than N days" button: by last change.
    archiveOlderThan(actor, boardId, stageId, days) {
      checkActor(actor);
      const b = boardRow(boardId);
      const stage = item('stage', b.id, stageId);
      const d = Number(days);
      if (!Number.isInteger(d) || d < 0) throw invalid('days must be a whole number');
      const before = new Date(now().getTime() - d * 86400000).toISOString();
      const cards = db.prepare('SELECT id, title FROM card WHERE stage_id = ? AND archived_at IS NULL AND updated_at < ?').all(stage.id, before);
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
        const { client, userId } = who(actor);
        db.prepare('INSERT INTO comment (card_id, actor, user_id, body, created_at) VALUES (?, ?, ?, ?, ?)').run(c.id, client, userId, t, ts());
        db.prepare('UPDATE card SET updated_at = ? WHERE id = ?').run(ts(), c.id);
        log(actor, 'card.commented', { boardId: c.board_id, cardId: c.id, detail: { title: c.title } });
      })();
      return api.getCard(actor, c.id);
    },

    // The cards a client could mean, with the board each is on: a number is Ema's id, text is a client's own id, which is
    // only unique per board.
    findCard(key) {
      const [column, value] = typeof key === 'number' ? ['id', key] : ['client_card_id', String(key).trim()];
      return db.prepare(`SELECT c.id, c.board_id AS boardId, b.name AS boardName, b.archived_at IS NOT NULL AS boardArchived
        FROM card c JOIN board b ON b.id = c.board_id WHERE c.${column} = ? ORDER BY c.id`).all(value);
    },

    // Which board a card is on (for board lock checks), without the rest of the card.
    boardOfCard(cardId) {
      return cardRow(cardId).board_id;
    },
  };
  return api;
}
