// Export: a board as a JSON document.
import { EXPORT_FORMAT, EXPORT_VERSION } from './rules.js';
import { checkActor } from './checks.js';

// An export with the app version that wrote it, next to the format version (for the reader; not checked on import).
export const withVersion = (out, emaVersion) => ({ format: out.format, formatVersion: out.formatVersion, emaVersion, ...out });

export function exportApi({ db, ts, boardOut }) {
  return {
    // A board as a JSON document that stands on its own, apart from the database: its setup and, unless cards is
    // false, every card (archived ones too, flagged) with its comments, in board order. Stages, lanes and fields are
    // named, not given by id. formatVersion changes only when this shape does, not with the database schema. Not
    // included: the activity log, the setup history, card versions, MCP tokens, the board password.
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
          stages: b.stages.map((x) => ({ name: x.name, ...(x.done ? { done: true } : {}), ...(x.colour ? { colour: x.colour } : {}) })),
          lanes: b.lanes.map((x) => x.name),
          fields: b.fields.map((f) => ({
            name: fieldName.get(String(f.id)), type: f.type, ...(f.options ? { options: f.options } : {}),
            ...(f.required ? { required: true } : {}), ...(f.onFace ? { onFace: true } : {}),
            ...(f.colourMode !== 'none' ? { colourMode: f.colourMode } : {}), ...(f.fieldColour != null ? { fieldColour: f.fieldColour } : {}),
            ...(f.retired ? { retired: true } : {}),
          })),
        },
      };
      if (!cards) return out;
      const stageName = new Map(b.stages.map((x) => [x.id, x.name]));
      const laneName = new Map(b.lanes.map((x) => [x.id, x.name]));
      const comments = new Map();
      for (const m of db.prepare(`SELECT m.card_id, m.actor, m.body, m.created_at FROM comment m JOIN card c ON c.id = m.card_id
          WHERE c.board_id = ? ORDER BY m.id`).all(b.id)) {
        if (!comments.has(m.card_id)) comments.set(m.card_id, []);
        comments.get(m.card_id).push({ actor: m.actor, body: m.body, at: m.created_at });
      }
      const rows = db.prepare(`SELECT c.* FROM card c JOIN stage s ON s.id = c.stage_id LEFT JOIN lane l ON l.id = c.lane_id
        WHERE c.board_id = ? ORDER BY c.archived_at IS NOT NULL, s.position, l.position, c.position, c.id`).all(b.id);
      out.cards = rows.map((c) => {
        const fields = {};
        for (const [fid, v] of Object.entries(JSON.parse(c.fields))) if (fieldName.has(fid)) fields[fieldName.get(fid)] = v;
        return {
          id: c.id, title: c.title, stage: stageName.get(c.stage_id), lane: laneName.get(c.lane_id),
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
  };
}
