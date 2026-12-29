// Boards: list, create, change, archive, delete.
import { invalid, DEFAULT_STAGES, DEFAULT_LANE, DEFAULT_CARD_SIZE } from './rules.js';
import { who, checkActor, text, cardSize, names, stageColour, stageCardSize, cardsPerRow, checkFieldDef, defaultShowOn, isSelect, nextColour } from './checks.js';

export function boardsApi({ db, ts, tx, log, boardRow, boardOut, settingsChanged }) {
  return {
    listBoards(actor, { archived = false } = {}) {
      checkActor(actor);
      return db.prepare(`SELECT b.id, b.name, b.purpose, b.archived_at IS NOT NULL AS archived, b.password_hash IS NOT NULL AS locked,
          (SELECT COUNT(*) FROM card c WHERE c.board_id = b.id AND c.archived_at IS NULL) AS cards
        FROM board b WHERE (b.archived_at IS NOT NULL) = ? ORDER BY b.position, b.id`).all(archived ? 1 : 0)
        .map((b) => ({ ...b, archived: !!b.archived, locked: !!b.locked }));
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
      const size = input.cardSize === undefined ? DEFAULT_CARD_SIZE : cardSize(input.cardSize);
      const stageInput = input.stages ?? DEFAULT_STAGES;
      if (!Array.isArray(stageInput)) throw invalid('Stages must be a list of names');
      const stages = names(stageInput.map((x) => (x && typeof x === 'object' ? x.name : x)), 'Stages', { min: 1 });
      const finishedStages = stageInput.map((x) => (x && typeof x === 'object' && x.finished ? 1 : 0));
      const stageColours = stageInput.map((x) => (x && typeof x === 'object' ? stageColour(x.colour) : null));
      const stageSizes = stageInput.map((x) => (x && typeof x === 'object' ? stageCardSize(x.cardSize) : null));
      const stagePerRow = stageInput.map((x) => cardsPerRow(x?.cardsPerRow));
      const given = names(input.lanes ?? [], 'Lanes');
      const lanes = given.length ? given : [DEFAULT_LANE]; // every board has a lane
      const fields = (input.fields ?? []).map((f) => checkFieldDef(f ?? {}));
      if (new Set(fields.map((f) => f.name.toLowerCase())).size !== fields.length) throw invalid('field names must be different');
      const newId = tx(() => {
        const at = ts();
        const position = db.prepare('SELECT COALESCE(MAX(position), 0) + 1 AS p FROM board').get().p;
        const boardId = Number(db.prepare(`INSERT INTO board (name, purpose, rules, card_size, owner_id, position, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(name, purpose, rules, size, who(actor).userId, position, at, at).lastInsertRowid);
        const st = db.prepare('INSERT INTO stage (board_id, name, position, finished, colour, card_size, cards_per_row) VALUES (?, ?, ?, ?, ?, ?, ?)');
        stages.forEach((n, i) => st.run(boardId, n, i + 1, finishedStages[i], stageColours[i], stageSizes[i], stagePerRow[i]));
        const ln = db.prepare('INSERT INTO lane (board_id, name, position) VALUES (?, ?, ?)');
        lanes.forEach((n, i) => ln.run(boardId, n, i + 1));
        const fld = db.prepare(`INSERT INTO field (board_id, name, type, required, options, show_on, picture_size, colour_mode, field_colour, position)
          VALUES (@board, @name, @type, @required, @options, @show_on, @picture_size, @colour_mode, @field_colour, @position)`);
        const used = fields.filter((f) => f.field_colour != null).map((f) => f.field_colour);
        fields.forEach((f, i) => {
          const fc = f.field_colour ?? (isSelect(f) ? nextColour(used) : null);
          if (f.field_colour == null && fc != null) used.push(fc);
          fld.run({ board: boardId, required: 0, options: null, show_on: defaultShowOn(f, fields.slice(0, i)), picture_size: null, colour_mode: 'none', ...f, field_colour: fc, position: i + 1 });
        });
        log(actor, 'board.created', { boardId, detail: { name, stages, lanes } });
        settingsChanged(actor, boardId, { change: 'created' });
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
        // The old purpose and rules are kept in the log: long text that's hard to write again.
        const was = Object.fromEntries(changed.filter((k) => ['purpose', 'rules'].includes(k) && b[k]).map((k) => [k, b[k]]));
        settingsChanged(actor, b.id, { change: 'board.updated', changed: changed.map((k) => k.replace('_', ' ')), ...(Object.keys(was).length ? { was } : {}) });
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
        db.prepare('DELETE FROM card WHERE board_id = ?').run(b.id); // cards first: they reference stages and lanes
        db.prepare('DELETE FROM board WHERE id = ?').run(b.id);
        log(actor, 'board.deleted', { boardId: b.id, detail: { name: b.name, cards } });
      })();
      return { deleted: true };
    },
  };
}
