// A board's stages and lanes.
import { CoreError, invalid } from './rules.js';
import { checkActor, text, stageColour } from './checks.js';

export function stagesLanesApi({ db, q, tx, boardRow, boardOut, configChanged, item, reorder, renumber }) {
  return {
    // ===== stages =====
    // The states a card moves through, left to right. At least one per board; "done" ones finish a card.
    addStage(actor, boardId, { name, position, done, colour } = {}) {
      checkActor(actor);
      const b = boardRow(boardId);
      const n = text(name, 'Stage name', { required: true, max: 60 });
      const c = stageColour(colour);
      const stages = q.stages.all(b.id);
      if (stages.some((x) => x.name.toLowerCase() === n.toLowerCase())) throw invalid(`there's already a stage called ${n}`);
      tx(() => {
        const newId = Number(db.prepare('INSERT INTO stage (board_id, name, position, done, colour) VALUES (?, ?, 0, ?, ?)').run(b.id, n, done ? 1 : 0, c).lastInsertRowid);
        reorder('stage', b.id, newId, position ?? stages.length);
        configChanged(actor, b.id, { change: 'stage.added', name: n });
      })();
      return boardOut(b.id);
    },

    updateStage(actor, boardId, stageId, { name, position, done, colour } = {}) {
      checkActor(actor);
      const b = boardRow(boardId);
      const stage = item('stage', b.id, stageId);
      tx(() => {
        const change = [];
        if (name !== undefined) {
          const n = text(name, 'Stage name', { required: true, max: 60 });
          if (q.stages.all(b.id).some((x) => x.id !== stage.id && x.name.toLowerCase() === n.toLowerCase())) throw invalid(`there's already a stage called ${n}`);
          if (n !== stage.name) { db.prepare('UPDATE stage SET name = ? WHERE id = ?').run(n, stage.id); change.push(`renamed ${stage.name} → ${n}`); }
        }
        if (position !== undefined) { reorder('stage', b.id, stage.id, position); change.push('moved'); }
        if (done !== undefined && (done ? 1 : 0) !== stage.done) {
          db.prepare('UPDATE stage SET done = ? WHERE id = ?').run(done ? 1 : 0, stage.id);
          change.push(done ? 'marked done' : 'not done');
        }
        if (colour !== undefined) {
          const c = stageColour(colour);
          if (c !== (stage.colour ?? null)) { db.prepare('UPDATE stage SET colour = ? WHERE id = ?').run(c, stage.id); change.push(c ? `colour ${c}` : 'no colour'); }
        }
        if (change.length) configChanged(actor, b.id, { change: 'stage.updated', name: stage.name, what: change });
      })();
      return boardOut(b.id);
    },

    removeStage(actor, boardId, stageId, { moveTo } = {}) {
      checkActor(actor);
      const b = boardRow(boardId);
      const stage = item('stage', b.id, stageId);
      if (q.stages.all(b.id).length === 1) throw invalid('a board needs at least one stage');
      const cards = db.prepare('SELECT COUNT(*) AS n FROM card WHERE stage_id = ?').get(stage.id).n;
      let target = null;
      if (cards) {
        if (moveTo == null) throw new CoreError('invalid', `stage ${stage.name} has ${cards} cards: say which stage they move to (moveTo)`, { cards });
        target = item('stage', b.id, moveTo);
        if (target.id === stage.id) throw invalid('moveTo must be another stage on this board');
      }
      tx(() => {
        if (target) db.prepare('UPDATE card SET stage_id = ? WHERE stage_id = ?').run(target.id, stage.id);
        db.prepare('DELETE FROM stage WHERE id = ?').run(stage.id);
        renumber('stage', b.id);
        configChanged(actor, b.id, { change: 'stage.removed', name: stage.name, cards, movedTo: target?.name ?? null });
      })();
      return boardOut(b.id);
    },

    // ===== lanes =====
    // Groups or kinds of card, across the board. Every board has at least one (a new board gets "Main"); while there's
    // only one, the UI shows no lane header, so the board is a plain kanban. A new lane starts empty.
    addLane(actor, boardId, { name, position } = {}) {
      checkActor(actor);
      const b = boardRow(boardId);
      const n = text(name, 'Lane name', { required: true, max: 60 });
      const lanes = q.lanes.all(b.id);
      if (lanes.some((x) => x.name.toLowerCase() === n.toLowerCase())) throw invalid(`there's already a lane called ${n}`);
      tx(() => {
        const newId = Number(db.prepare('INSERT INTO lane (board_id, name, position) VALUES (?, ?, 0)').run(b.id, n).lastInsertRowid);
        reorder('lane', b.id, newId, position ?? lanes.length);
        configChanged(actor, b.id, { change: 'lane.added', name: n });
      })();
      return boardOut(b.id);
    },

    updateLane(actor, boardId, laneId, { name, position } = {}) {
      checkActor(actor);
      const b = boardRow(boardId);
      const lane = item('lane', b.id, laneId);
      tx(() => {
        const change = [];
        if (name !== undefined) {
          const n = text(name, 'Lane name', { required: true, max: 60 });
          if (q.lanes.all(b.id).some((x) => x.id !== lane.id && x.name.toLowerCase() === n.toLowerCase())) throw invalid(`there's already a lane called ${n}`);
          if (n !== lane.name) { db.prepare('UPDATE lane SET name = ? WHERE id = ?').run(n, lane.id); change.push(`renamed ${lane.name} → ${n}`); }
        }
        if (position !== undefined) { reorder('lane', b.id, lane.id, position); change.push('moved'); }
        if (change.length) configChanged(actor, b.id, { change: 'lane.updated', name: lane.name, what: change });
      })();
      return boardOut(b.id);
    },

    removeLane(actor, boardId, laneId, { moveTo } = {}) {
      checkActor(actor);
      const b = boardRow(boardId);
      const lane = item('lane', b.id, laneId);
      const lanes = q.lanes.all(b.id);
      if (lanes.length === 1) throw invalid(`${lane.name} is this board's only lane: a board needs at least one (rename it instead)`);
      const cards = db.prepare('SELECT COUNT(*) AS n FROM card WHERE lane_id = ?').get(lane.id).n;
      let target = null;
      if (cards) {
        if (moveTo == null) throw new CoreError('invalid', `lane ${lane.name} has ${cards} cards: say which lane they move to (moveTo)`, { cards });
        target = item('lane', b.id, moveTo);
        if (target.id === lane.id) throw invalid('moveTo must be another lane on this board');
      }
      tx(() => {
        if (target) db.prepare('UPDATE card SET lane_id = ? WHERE lane_id = ?').run(target.id, lane.id);
        db.prepare('DELETE FROM lane WHERE id = ?').run(lane.id);
        renumber('lane', b.id);
        configChanged(actor, b.id, { change: 'lane.removed', name: lane.name, cards, movedTo: target?.name ?? null });
      })();
      return boardOut(b.id);
    },
  };
}
