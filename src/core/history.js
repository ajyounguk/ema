// Reading the history: everything, or just the changes to a board's settings.
import { checkActor } from './checks.js';

export function historyApi({ db, boardRow }) {
  return {
    // What changed since a time, per board or overall, newest first.
    getHistory(actor, { boardId = null, since = null, limit = 100 } = {}) {
      checkActor(actor);
      limit = Math.min(Math.max(Number(limit) || 100, 1), 500);
      return db.prepare(`SELECT id, at, actor, user_id AS userId, board_id AS boardId, card_id AS cardId, action, detail FROM history
        WHERE (@boardId IS NULL OR board_id = @boardId) AND (@since IS NULL OR at > @since)
        ORDER BY id DESC LIMIT @limit`).all({ boardId, since, limit })
        .map((a) => ({ ...a, detail: a.detail ? JSON.parse(a.detail) : null }));
    },

    // The latest changes to a board's settings, newest first.
    listSettingsChanges(actor, boardId, { limit = 30 } = {}) {
      checkActor(actor);
      const b = boardRow(boardId);
      return db.prepare(`SELECT at, actor, detail FROM history WHERE board_id = ? AND action = 'board.settings' ORDER BY id DESC LIMIT ?`).all(b.id, limit)
        .map((a) => ({ at: a.at, actor: a.actor, change: JSON.parse(a.detail) }));
    },
  };
}
