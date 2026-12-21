// The MCP server: the only interface for anything outside Ema. A thin adapter over the core, like the REST API.
// Streamable HTTP at /mcp, stateless (a fresh server per request), token in `Authorization: Bearer …`.
// The token decides what the client sees: only its boards (others are "not found"), and only the tools its access
// allows (read < write < config). The token's name is the actor on every call, acting for the token's user.
// The app login and board passwords don't apply here: a token is scoped by board instead.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import { CoreError, ACCESS, FIELD_TYPES, CARD_SIZES, COLOUR_MODES, PALETTE, withVersion } from './core.js';

const INSTRUCTIONS = `Ema holds kanban boards. A card sits in one stage (its state: moving it to another stage is a
transition, e.g. Backlog → Done) and, on a board with lanes, in one lane (a group or kind of card, e.g. Expedite / Normal).
A board may name its stages and lanes (stageLabel, laneLabel, e.g. "Status", "Trip"). Each board has its own
fields. Before adding or changing cards on a board, call get_board and follow its purpose and rules: they say how the
board is meant to be used. Stages, lanes and fields can be given by name or id; card fields are read and written by
name. To avoid duplicates, give cards an external_id (your own key, one you can work out again, e.g. an issue key):
create_card with an external_id that is already on the board updates that card instead. If that card is archived it
stays archived (the reply says archived: true): call restore_card if it should come back. update_card needs the card's
version as you last read it; if someone changed it since, the call is refused: read the card again and retry. Stages
marked done finish a card. Archive rather than delete. Ema stores and shows; judgement (what to add, when to close
something, whether a card should come back) is yours.`;

const ref = z.union([z.number().int().positive(), z.string().min(1)]);
const boardArg = ref.describe('Board id or name');
const cardArg = z.number().int().positive().describe('Card id');
const fieldsArg = z.record(z.string(), z.any()).describe('Field values by field name, e.g. {"Priority": "High"}; null clears one. A checklist is the whole list, e.g. {"Steps": [{"text": "Buy hinges", "done": true}, "Hang door"]} (a plain string is an item not done): to tick one, send the list back with it changed');

export function createMcpHandler({ core, version }) {
  return async (req, res) => {
    const auth = /^Bearer\s+(\S+)$/i.exec(req.get('authorization') || '');
    const token = auth && core.authenticate(auth[1]);
    if (!token) {
      res.set('WWW-Authenticate', 'Bearer realm="ema"');
      return res.status(401).json({ jsonrpc: '2.0', error: { code: -32001, message: 'a valid Ema token is required (Authorization: Bearer …)' }, id: null });
    }
    const server = buildServer({ core, token, version });
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => { transport.close(); server.close(); });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (e) {
      console.error('mcp:', e);
      if (!res.headersSent) res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: 'internal error' }, id: null });
    }
  };
}

export function buildServer({ core, token, version }) {
  const actor = { client: token.name, userId: token.userId };
  const level = ACCESS.indexOf(token.access);
  const sees = (boardId) => !token.boards || token.boards.includes(Number(boardId));
  const scope = token.boards ? `boards ${token.boards.join(', ')}` : 'every board';
  const server = new McpServer({ name: 'ema', version }, {
    instructions: `${INSTRUCTIONS}\n\nThis token: "${token.name}", ${token.access} access, ${scope}.`,
  });

  // ---------- scope ----------
  const visibleBoards = (archived = false) => core.listBoards(actor, { archived }).filter((b) => sees(b.id));
  function boardId(key) {
    let id;
    if (typeof key === 'number' || /^\d+$/.test(String(key).trim())) id = Number(key);
    else {
      const name = String(key).trim().toLowerCase();
      const hits = [...visibleBoards(), ...visibleBoards(true)].filter((b) => b.name.toLowerCase() === name);
      if (hits.length > 1) throw new CoreError('invalid', `more than one board is called ${key}: use its id`);
      id = hits[0]?.id;
    }
    if (!id || !sees(id)) throw new CoreError('not_found', `no board ${key}`);
    return id;
  }
  function cardBoard(cardId) {
    let b;
    try { b = core.boardOfCard(cardId); } catch { b = null; }
    if (!b || !sees(b)) throw new CoreError('not_found', `no card ${cardId}`);
    return b;
  }

  // ---------- output: names instead of internal ids ----------
  const boards = new Map(); // per request: board id → setup
  const setup = (id) => { if (!boards.has(id)) boards.set(id, core.getBoard(actor, id)); return boards.get(id); };
  function cardView(c) {
    const b = setup(c.boardId);
    const fields = {};
    for (const [fid, v] of Object.entries(c.fields)) {
      const f = b.fields.find((x) => String(x.id) === fid);
      if (f) fields[f.retired ? `${f.name} (retired)` : f.name] = v;
    }
    const out = {
      id: c.id, title: c.title, stage: b.stages.find((x) => x.id === c.stageId)?.name ?? null,
      ...(b.lanes.length ? { lane: b.lanes.find((x) => x.id === c.laneId)?.name ?? null } : {}),
      fields, description: c.description || undefined, externalId: c.externalId ?? undefined, version: c.version,
      archived: c.archived || undefined, comments: c.comments || undefined, createdAt: c.createdAt, updatedAt: c.updatedAt,
    };
    if (c.commentList) out.commentList = c.commentList;
    if (c.activity) out.activity = c.activity.map(({ id, ...a }) => a);
    if (c.upserted) out.upserted = true;
    return out;
  }
  function boardView(b, { counts = false } = {}) {
    const out = {
      id: b.id, name: b.name, purpose: b.purpose, rules: b.rules, cardSize: b.cardSize, archived: b.archived || undefined,
      stageLabel: b.stageLabel || undefined, laneLabel: b.laneLabel || undefined,
      stages: b.stages.map((x) => ({ name: x.name, ...(x.done ? { done: true } : {}), ...(x.colour ? { colour: x.colour } : {}) })),
      lanes: b.lanes.length ? b.lanes.map((x) => x.name) : undefined,
      fields: b.fields.filter((f) => !f.retired).map((f) => ({
        name: f.name, type: f.type, ...(f.options ? { options: f.options } : {}),
        ...(f.required ? { required: true } : {}), ...(f.onFace ? { onFace: true } : {}),
        ...(f.colourMode && f.colourMode !== 'none' ? { colourMode: f.colourMode } : {}), ...(f.fieldColour != null ? { fieldColour: f.fieldColour } : {}),
      })),
      retiredFields: b.fields.some((f) => f.retired) ? b.fields.filter((f) => f.retired).map((f) => f.name) : undefined,
      configVersion: b.configVersion,
    };
    if (counts) {
      const view = core.boardView(actor, b.id, { perCell: 0 });
      const n = (stageId, laneId) => view.cells.filter((c) => c.stageId === stageId && (laneId === undefined || c.laneId === laneId)).reduce((s, c) => s + c.total, 0);
      out.stages = b.stages.map((x, i) => ({ ...out.stages[i], cards: n(x.id) }));
      if (b.lanes.length) out.cards = Object.fromEntries(b.lanes.map((l) => [l.name, Object.fromEntries(b.stages.map((x) => [x.name, n(x.id, l.id)]))]));
      out.archivedCards = view.archivedCards;
    }
    return out;
  }

  // ---------- tools ----------
  const ok = (value) => ({ content: [{ type: 'text', text: JSON.stringify(value) }] });
  function tool(name, need, description, inputSchema, fn, annotations = {}) {
    if (level < ACCESS.indexOf(need)) return; // a read-only token never sees write tools
    server.registerTool(name, { description, inputSchema, annotations: { readOnlyHint: need === 'read', ...annotations } }, async (args) => {
      try {
        return ok(await fn(args));
      } catch (e) {
        if (e instanceof CoreError) {
          const { code, message, ...extra } = e;
          return { isError: true, content: [{ type: 'text', text: `${code}: ${message}${Object.keys(extra).length ? ` ${JSON.stringify(extra)}` : ''}` }] };
        }
        console.error(`mcp ${name}:`, e);
        return { isError: true, content: [{ type: 'text', text: 'internal error' }] };
      }
    });
  }
  const changed = (b) => boardView(core.getBoard(actor, b));

  // read
  tool('list_boards', 'read', 'The boards this token can see, with purpose and card counts. Call get_board before writing to one.',
    { archived: z.boolean().optional().describe('List archived boards instead') },
    ({ archived }) => visibleBoards(!!archived));
  tool('get_board', 'read', "A board's purpose and rules (read and follow them before adding or changing cards), its stages (done ones finish a card), lanes, their labels, fields and card counts.",
    { board: boardArg },
    ({ board }) => boardView(core.getBoard(actor, boardId(board)), { counts: true }));
  tool('list_cards', 'read', "Cards on a board, in board order, filtered by stage, lane, text (title, description, external id) or last change; paged.",
    {
      board: boardArg, stage: ref.optional(), lane: ref.optional().describe('Lane name or id; "none" for cards without a lane'),
      text: z.string().optional(), updated_since: z.string().optional().describe('ISO time; only cards changed after it'),
      archived: z.boolean().optional().describe('Archived cards instead'), limit: z.number().int().min(1).max(200).optional(), offset: z.number().int().min(0).optional(),
    },
    ({ board, stage, lane, text, updated_since, archived, limit, offset }) => {
      const r = core.listCards(actor, boardId(board), { stage, lane, text, updatedSince: updated_since, archived: !!archived, limit, offset });
      return { total: r.total, cards: r.cards.map(cardView) };
    });
  tool('get_card', 'read', 'One card with its comments and recent activity.', { card: cardArg },
    ({ card }) => { cardBoard(card); return cardView(core.getCard(actor, card)); });
  tool('export_board', 'read', "A board as one JSON document: its setup (purpose, rules, stages, lanes, fields) and, unless cards is false, every card (archived ones flagged) with its comments, in board order. Names, not ids; formatVersion is the export's own version. Use it as a snapshot or baseline.",
    { board: boardArg, cards: z.boolean().optional().describe('Include the cards (default true); false gives the setup only, as a template') },
    ({ board, cards }) => withVersion(core.exportBoard(actor, boardId(board), { cards: cards !== false }), version));
  tool('get_activity', 'read', 'What changed, newest first: per board or across every board this token can see; optionally only since a time.',
    { board: boardArg.optional(), since: z.string().optional().describe('ISO time'), limit: z.number().int().min(1).max(500).optional() },
    ({ board, since, limit = 100 }) => {
      const ids = board != null ? [boardId(board)] : token.boards ? token.boards : [null];
      return ids.flatMap((id) => core.getActivity(actor, { boardId: id, since, limit }))
        .filter((a) => a.boardId != null && sees(a.boardId))
        .sort((a, b) => b.id - a.id).slice(0, limit).map(({ id, ...a }) => a);
    });

  // write
  tool('create_card', 'write', 'Add a card (to the top of the first stage and lane unless told otherwise). With an external_id already on the board, updates that card instead (and moves it if stage or lane is given, unless it is archived: then it stays archived and the reply says so; restore_card brings it back).',
    {
      board: boardArg, title: z.string().min(1), stage: ref.optional(), lane: ref.optional(), description: z.string().optional().describe('Markdown'),
      fields: fieldsArg.optional(), external_id: z.string().optional().describe('Your own key for this card, unique per board'),
      index: z.number().int().min(0).optional().describe('Slot in the cell, 0 = top'),
    },
    ({ board, external_id, ...input }) => cardView(core.createCard(actor, boardId(board), { ...input, externalId: external_id })),
    { idempotentHint: false });
  tool('update_card', 'write', "Change a card's title, description, fields or external id. Needs the version you last read.",
    { card: cardArg, version: z.number().int().positive(), title: z.string().min(1).optional(), description: z.string().optional(), fields: fieldsArg.optional(), external_id: z.string().nullable().optional() },
    ({ card, external_id, ...input }) => { cardBoard(card); return cardView(core.updateCard(actor, card, { ...input, externalId: external_id })); });
  tool('move_card', 'write', 'Move a card to another stage and/or lane, or to another slot in its cell. Version optional.',
    { card: cardArg, stage: ref.optional(), lane: ref.optional(), index: z.number().int().min(0).optional(), version: z.number().int().positive().optional() },
    ({ card, ...input }) => { cardBoard(card); return cardView(core.moveCard(actor, card, input)); });
  tool('comment_card', 'write', 'Add a comment to a card (signed with this token\'s name).', { card: cardArg, body: z.string().min(1) },
    ({ card, body }) => { cardBoard(card); return cardView(core.commentCard(actor, card, body)); });
  tool('archive_card', 'write', 'Put a card away: it leaves the board and stays in the archive (restore_card brings it back).',
    { card: cardArg, version: z.number().int().positive().optional() },
    ({ card, version: v }) => { cardBoard(card); return cardView(core.archiveCard(actor, card, { version: v })); });
  tool('restore_card', 'write', 'Bring an archived card back, to the top of the cell it was in.', { card: cardArg },
    ({ card }) => { cardBoard(card); return cardView(core.restoreCard(actor, card)); });
  tool('delete_card', 'write', 'Delete a card for good. Prefer archive_card. Needs confirm: true.',
    { card: cardArg, confirm: z.literal(true) },
    ({ card, confirm }) => { cardBoard(card); return core.deleteCard(actor, card, { confirm }); },
    { destructiveHint: true });

  // config
  const stageColourArg = z.union([z.number().int().min(1).max(PALETTE), z.literal('none'), z.null()])
    .describe(`The stage's colour on the board (its title and a bar across the top): a palette colour 1-${PALETTE}, or "none" (the default)`);
  const stageInput = z.union([z.string(), z.object({ name: z.string(), done: z.boolean().optional(), colour: stageColourArg.optional() })]);
  const labelArg = (what) => z.string().max(40).optional().describe(`What this board calls its ${what}, e.g. ${what === 'stages' ? '"Status"' : '"Trip"'}; empty for the plain word`);
  const colourArgs = {
    colour_mode: z.enum(COLOUR_MODES).optional().describe("select and multiselect only: how the field's chips are coloured on the card face. none: grey (the default); option: each option its own palette colour, by its place in the option list; field: every chip of this field in the field's one colour (field_colour), so you can tell the fields apart at a glance"),
    field_colour: z.number().int().min(1).max(PALETTE).optional().describe(`select and multiselect only: the field's palette colour, 1-${PALETTE}, used when colour_mode is field. A new select field gets the first colour no other field on the board has`),
    colour: z.boolean().optional().describe('Deprecated: use colour_mode (true = option, false = none)'),
  };
  const fieldDef = {
    name: z.string().min(1), type: z.enum(FIELD_TYPES).describe('url: a link; image: a picture\'s web address (e.g. a photo), shown as a thumbnail on the card when on_face; checklist: a list of items to tick, shown as done/total on the card when on_face'), options: z.array(z.string()).optional().describe('select and multiselect only'),
    required: z.boolean().optional(), on_face: z.boolean().optional().describe('Show on the card face'),
    ...colourArgs,
  };
  const fieldIn = ({ on_face, colour_mode, field_colour, ...f }) => ({
    ...f, ...(on_face !== undefined ? { onFace: on_face } : {}),
    ...(colour_mode !== undefined ? { colourMode: colour_mode } : {}), ...(field_colour !== undefined ? { fieldColour: field_colour } : {}),
  });
  const sizeArg = z.enum(CARD_SIZES).describe('How big cards are for everyone: small (compact, a small thumbnail beside the title), medium (a bigger thumbnail, wider stages) or large (the image across the top of the card, e.g. a photo wall)');
  tool('create_board', 'config', 'Make a board. Write a purpose (what it is for) and rules (how clients should use it).',
    {
      name: z.string().min(1), purpose: z.string().optional(), rules: z.string().optional(), card_size: sizeArg.optional(),
      stages: z.array(stageInput).min(1).optional().describe('The states a card moves through. Default: To do, Doing, Done. {name, done: true} marks a finishing stage; colour (1-6) colours it'),
      lanes: z.array(z.string()).optional().describe('Optional groups or kinds of card, across the board'),
      stage_label: labelArg('stages'), lane_label: labelArg('lanes'), fields: z.array(z.object(fieldDef)).optional(),
    },
    ({ fields, card_size, stage_label, lane_label, ...input }) => {
      const b = core.createBoard(actor, { ...input, cardSize: card_size, stageLabel: stage_label, laneLabel: lane_label, fields: fields?.map(fieldIn) });
      core.grantBoard(token.id, b.id);
      token.boards?.push(b.id);
      return boardView(b);
    });
  tool('update_board', 'config', "Change a board's name, purpose, rules, card size, or what it calls its stages and lanes.",
    { board: boardArg, name: z.string().min(1).optional(), purpose: z.string().optional(), rules: z.string().optional(), card_size: sizeArg.optional(), stage_label: labelArg('stages'), lane_label: labelArg('lanes') },
    ({ board, card_size, stage_label, lane_label, ...input }) => boardView(core.updateBoard(actor, boardId(board), { ...input, cardSize: card_size, stageLabel: stage_label, laneLabel: lane_label })));
  tool('archive_board', 'config', 'Hide a board (kept, can be restored).', { board: boardArg },
    ({ board }) => boardView(core.archiveBoard(actor, boardId(board))));
  tool('restore_board', 'config', 'Bring an archived board back.', { board: boardArg },
    ({ board }) => boardView(core.restoreBoard(actor, boardId(board))));
  for (const [kind, Kind] of [['stage', 'Stage'], ['lane', 'Lane']]) {
    const extra = kind === 'stage' ? { done: z.boolean().optional().describe('A finishing stage'), colour: stageColourArg.optional() } : {};
    tool(`add_${kind}`, 'config', `Add a ${kind} to a board${kind === 'lane' ? ' (the first lane added takes every card)' : ''}.`,
      { board: boardArg, name: z.string().min(1), position: z.number().int().min(0).optional().describe('0 = first'), ...extra },
      ({ board, ...input }) => { const b = boardId(board); core[`add${Kind}`](actor, b, input); return changed(b); });
    tool(`update_${kind}`, 'config', `Rename or move a ${kind}${kind === 'stage' ? ', mark it done or set its colour' : ''}.`,
      { board: boardArg, [kind]: ref, name: z.string().min(1).optional(), position: z.number().int().min(0).optional(), ...extra },
      ({ board, [kind]: key, ...input }) => { const b = boardId(board); core[`update${Kind}`](actor, b, key, input); return changed(b); });
    tool(`remove_${kind}`, 'config', `Remove a ${kind}. If it holds cards, say where they go with move_to${kind === 'lane' ? ' (not needed for the last lane)' : ''}.`,
      { board: boardArg, [kind]: ref, move_to: ref.optional() },
      ({ board, [kind]: key, move_to }) => { const b = boardId(board); core[`remove${Kind}`](actor, b, key, { moveTo: move_to }); return changed(b); },
      { destructiveHint: true });
  }
  tool('add_field', 'config', 'Add a field to a board. Its type is fixed once created.',
    { board: boardArg, ...fieldDef, position: z.number().int().min(0).optional() },
    ({ board, ...input }) => { const b = boardId(board); core.addField(actor, b, fieldIn(input)); return changed(b); });
  tool('update_field', 'config', 'Rename a field, change its options, required or on-face flags, colour or position, or retire it (hidden, values kept) and bring it back. The type cannot change. To rename a select option, use rename_options: cards holding the old value get the new one. Leaving out an option that cards still hold needs confirm: true, and clears it from those cards.',
    {
      board: boardArg, field: ref, name: z.string().min(1).optional(), options: z.array(z.string()).optional(),
      rename_options: z.record(z.string(), z.string()).optional()
        .describe('Old option → new option, e.g. {"Disney+": "Disney Plus"}. Alone it renames in place; with options, each new value must be in that list (so options can be merged)'),
      confirm: z.boolean().optional().describe('Needed to drop options that cards still hold (their values are cleared)'),
      required: z.boolean().optional(), on_face: z.boolean().optional(), ...colourArgs, position: z.number().int().min(0).optional(), retired: z.boolean().optional(),
    },
    ({ board, field, rename_options, ...input }) => {
      const b = boardId(board);
      core.updateField(actor, b, field, { ...fieldIn(input), ...(rename_options ? { renameOptions: rename_options } : {}) });
      return changed(b);
    });
  tool('delete_field', 'config', 'Delete a retired field and its values on every card. Needs confirm: true.',
    { board: boardArg, field: ref, confirm: z.literal(true) },
    ({ board, field, confirm }) => { const b = boardId(board); core.deleteField(actor, b, field, { confirm }); return changed(b); },
    { destructiveHint: true });
  tool('get_board_history', 'config', "A board's setup versions, newest first (for rollback_board).", { board: boardArg },
    ({ board }) => core.listConfigVersions(actor, boardId(board)));
  tool('rollback_board', 'config', "Put a board's setup back as it was at a version. Stages and lanes added since are removed if empty, kept if they hold cards; fields added since are retired; cards stay put.",
    { board: boardArg, version: z.number().int().positive() },
    ({ board, version: v }) => { const r = core.rollbackConfig(actor, boardId(board), v); return { ...boardView(r), kept: r.kept }; },
    { destructiveHint: true });

  return server;
}
