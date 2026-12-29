// A board's stages and lanes: two ordered lists of names that share one implementation. What differs is in KINDS.
import { CoreError, invalid } from './rules.js';
import { checkActor, text, stageColour, stageCardSize, cardsPerRow } from './checks.js';

export function stagesLanesApi({ db, q, tx, boardRow, boardOut, settingsChanged, item, reorder, renumber }) {
  // Per kind (also its table's name): `rows` lists a board's, `columns` are its own columns for a new one, `edits` its
  // own changes as [column, value, what the log says], and `only` says why a board's last one can't go.
  const KINDS = {
    // The states a card moves through, left to right. At least one per board; "finished" ones are where work ends.
    stage: {
      rows: q.stages,
      columns: ({ finished, colour, cardSize, cardsPerRow: n }) => ({ finished: finished ? 1 : 0, colour: stageColour(colour), card_size: stageCardSize(cardSize), cards_per_row: cardsPerRow(n) }),
      edits(stage, { finished, colour, cardSize, cardsPerRow: n }) {
        const out = [];
        if (finished !== undefined && (finished ? 1 : 0) !== stage.finished) out.push(['finished', finished ? 1 : 0, finished ? 'marked finished' : 'not finished']);
        if (colour !== undefined) {
          const c = stageColour(colour);
          if (c !== (stage.colour ?? null)) out.push(['colour', c, c ? `colour ${c}` : 'no colour']);
        }
        if (cardSize !== undefined) {
          const s = stageCardSize(cardSize);
          if (s !== (stage.cardSize ?? null)) out.push(['card_size', s, s ? `${s} cards` : 'the board’s card size']);
        }
        if (n !== undefined && cardsPerRow(n) !== stage.cardsPerRow) out.push(['cards_per_row', n, n === 1 ? '1 card per row' : `${n} cards per row`]);
        return out;
      },
      only: () => 'a board needs at least one stage',
    },
    // Groups or kinds of card, across the board. Every board has at least one (a new board gets "Main"); while there's
    // only one, the UI shows no lane header, so the board is a plain kanban. A new lane starts empty.
    lane: {
      rows: q.lanes,
      columns: () => ({}),
      edits: () => [],
      only: (lane) => `${lane.name} is this board's only lane: a board needs at least one (rename it instead)`,
    },
  };

  const checkName = (kind, name) => text(name, `${kind === 'stage' ? 'Stage' : 'Lane'} name`, { required: true, max: 60 });
  function checkFree(kind, boardId, name, exceptId) {
    if (KINDS[kind].rows.all(boardId).some((x) => x.id !== exceptId && x.name.toLowerCase() === name.toLowerCase())) {
      throw invalid(`there's already a ${kind} called ${name}`);
    }
  }

  function add(kind, actor, boardId, input = {}) {
    checkActor(actor);
    const b = boardRow(boardId);
    const name = checkName(kind, input.name);
    const row = { board_id: b.id, name, position: 0, ...KINDS[kind].columns(input) };
    checkFree(kind, b.id, name);
    tx(() => {
      const cols = Object.keys(row);
      const newId = Number(db.prepare(`INSERT INTO ${kind} (${cols.join(', ')}) VALUES (${cols.map((c) => `@${c}`).join(', ')})`).run(row).lastInsertRowid);
      reorder(kind, b.id, newId, input.position ?? KINDS[kind].rows.all(b.id).length);
      settingsChanged(actor, b.id, { change: `${kind}.added`, name });
    })();
    return boardOut(b.id);
  }

  function update(kind, actor, boardId, key, input = {}) {
    checkActor(actor);
    const b = boardRow(boardId);
    const it = item(kind, b.id, key);
    tx(() => {
      const what = [];
      const set = (col, value) => db.prepare(`UPDATE ${kind} SET ${col} = ? WHERE id = ?`).run(value, it.id);
      if (input.name !== undefined) {
        const name = checkName(kind, input.name);
        checkFree(kind, b.id, name, it.id);
        if (name !== it.name) { set('name', name); what.push(`renamed ${it.name} → ${name}`); }
      }
      if (input.position !== undefined) { reorder(kind, b.id, it.id, input.position); what.push('moved'); }
      for (const [col, value, label] of KINDS[kind].edits(it, input)) { set(col, value); what.push(label); }
      if (what.length) settingsChanged(actor, b.id, { change: `${kind}.updated`, name: it.name, what });
    })();
    return boardOut(b.id);
  }

  // One that holds cards (archived ones included) needs `moveTo`: where they go.
  function remove(kind, actor, boardId, key, { moveTo } = {}) {
    checkActor(actor);
    const b = boardRow(boardId);
    const it = item(kind, b.id, key);
    if (KINDS[kind].rows.all(b.id).length === 1) throw invalid(KINDS[kind].only(it));
    const cards = db.prepare(`SELECT COUNT(*) AS n FROM card WHERE ${kind}_id = ?`).get(it.id).n;
    let target = null;
    if (cards) {
      if (moveTo == null) throw new CoreError('invalid', `${kind} ${it.name} has ${cards} cards: say which ${kind} they move to (moveTo)`, { cards });
      target = item(kind, b.id, moveTo);
      if (target.id === it.id) throw invalid(`moveTo must be another ${kind} on this board`);
    }
    tx(() => {
      if (target) db.prepare(`UPDATE card SET ${kind}_id = ? WHERE ${kind}_id = ?`).run(target.id, it.id);
      db.prepare(`DELETE FROM ${kind} WHERE id = ?`).run(it.id);
      renumber(kind, b.id);
      settingsChanged(actor, b.id, { change: `${kind}.removed`, name: it.name, cards, movedTo: target?.name ?? null });
    })();
    return boardOut(b.id);
  }

  return {
    addStage: (actor, boardId, input) => add('stage', actor, boardId, input),
    updateStage: (actor, boardId, stage, input) => update('stage', actor, boardId, stage, input),
    removeStage: (actor, boardId, stage, options) => remove('stage', actor, boardId, stage, options),
    addLane: (actor, boardId, input) => add('lane', actor, boardId, input),
    updateLane: (actor, boardId, lane, input) => update('lane', actor, boardId, lane, input),
    removeLane: (actor, boardId, lane, options) => remove('lane', actor, boardId, lane, options),
  };
}
