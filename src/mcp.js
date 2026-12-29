// The MCP server: the only interface for anything outside Ema. A thin adapter over the core, like the REST API.
// Streamable HTTP at /mcp, stateless (a fresh server per request), token in `Authorization: Bearer …`.
// The token decides what the client sees: only its boards (others are "not found"), and only the tools its access
// allows (read < write < settings). The token's name is the actor on every call, acting for the token's user.
// The app login and board passwords don't apply here: a token is scoped by board instead.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import { CoreError, ACCESS, FIELD_TYPES, CARD_SIZES, CARDS_PER_ROW, PICTURE_SIZES, COLOUR_MODES, PALETTE, withVersion } from './core.js';

const INSTRUCTIONS = `Ema holds kanban boards. A card sits in one stage (its state: moving it to another stage is a
transition, e.g. Backlog → Done) and in one lane (a group or kind of card, e.g. Expedite / Normal). Every board has at
least one lane; a board with one ("Main" unless renamed) is a plain kanban, and its lane can be left out.
Each board has its own fields. Before adding or changing cards on a board, call get_board and follow its purpose and rules: they say how the
board is meant to be used. Stages, lanes and fields can be given by name or id; card fields are read and written by
name. To avoid duplicates, give cards a client_card_id (your own key, one you can work out again, e.g. an issue key):
create_card with a client_card_id that is already on the board updates that card instead, and every tool that takes a
card takes that id too. If that card is archived it
stays archived (the reply says archived: true): call restore_card if it should come back. update_card needs the card's
version as you last read it; if someone changed it since, the call is refused: read the card again and retry. Stages
marked finished are where work ends. Archive rather than delete. There is
no undo. Save a backup first (export_board with cards, written to a file; if you can't write files, ask the user
to press Back up now in Ema's settings, Backup & restore) before a change that loses data (deleting a field or cards, dropping or merging
select options, removing a stage or lane that holds cards) and before reworking a board (several settings changes in one
go). Small changes, such as a rename, a colour or a new field, don't need one. Ema stores and shows; judgement (what to add, when to close
something, whether a card should come back) is yours.`;

const ref = z.union([z.number().int().positive(), z.string().min(1)]);
const boardArg = ref.describe('Board id or name');
const cardArg = z.union([z.number().int().positive(), z.string().min(1)]).describe("The card: Ema's id (a number), or your own client_card_id (text)");
const cardOn = { card: cardArg, board: boardArg.optional().describe('Only needed with a client_card_id that is on more than one active board, or only on an archived one') };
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
  // Ema's id of the card meant: a number is that id, text is a client's own id. Only among the boards this token sees, and
  // for a client's own id without a board, only the active ones: a copy on an archived board isn't the one meant.
  function cardId({ card, board }) {
    const on = board == null ? null : boardId(board);
    const found = core.findCard(card).filter((c) => sees(c.boardId) && (on == null || c.boardId === on));
    if (!found.length) throw new CoreError('not_found', `no card ${card}`);
    const hits = on == null && typeof card === 'string' ? found.filter((c) => !c.boardArchived) : found;
    if (!hits.length) {
      const names = found.map((c) => `"${c.boardName}" (id ${c.boardId})`).join(', ');
      throw new CoreError('not_found', `no card ${card} on an active board, only on an archived one: ${names}. To use that card, say which board with board`);
    }
    if (hits.length > 1) throw new CoreError('invalid', `client_card_id ${card} is on more than one board: say which with board`);
    return hits[0].id;
  }

  // ---------- output: names instead of internal ids ----------
  const boards = new Map(); // per request: board id → the board
  const boardOf = (id) => { if (!boards.has(id)) boards.set(id, core.getBoard(actor, id)); return boards.get(id); };
  function cardView(c) {
    const b = boardOf(c.boardId);
    const fields = {};
    for (const [fid, v] of Object.entries(c.fields)) {
      const f = b.fields.find((x) => String(x.id) === fid);
      if (f) fields[f.retired ? `${f.name} (retired)` : f.name] = v;
    }
    const out = {
      id: c.id, title: c.title, stage: b.stages.find((x) => x.id === c.stageId)?.name ?? null,
      lane: b.lanes.find((x) => x.id === c.laneId)?.name,
      fields, description: c.description || undefined, clientCardId: c.clientCardId ?? undefined, version: c.version,
      archived: c.archived || undefined, comments: c.comments || undefined, createdAt: c.createdAt, updatedAt: c.updatedAt,
    };
    if (c.commentList) out.commentList = c.commentList;
    if (c.history) out.history = c.history.map(({ id, ...a }) => a);
    if (c.upserted) out.upserted = true;
    return out;
  }
  function boardView(b, { counts = false } = {}) {
    const out = {
      id: b.id, name: b.name, purpose: b.purpose, rules: b.rules, cardSize: b.cardSize, archived: b.archived || undefined,
      stages: b.stages.map((x) => ({ name: x.name, ...(x.finished ? { finished: true } : {}), ...(x.colour ? { colour: x.colour } : {}), ...(x.cardSize ? { cardSize: x.cardSize } : {}), ...(x.cardsPerRow > 1 ? { cardsPerRow: x.cardsPerRow } : {}) })),
      lanes: b.lanes.map((x) => x.name),
      fields: b.fields.filter((f) => !f.retired).map((f) => ({
        name: f.name, type: f.type, ...(f.options ? { options: f.options } : {}),
        ...(f.required ? { required: true } : {}), showOn: f.showOn, ...(f.pictureSize ? { pictureSize: f.pictureSize } : {}),
        ...(f.colourMode && f.colourMode !== 'none' ? { colourMode: f.colourMode } : {}), ...(f.fieldColour != null ? { fieldColour: f.fieldColour } : {}),
      })),
      retiredFields: b.fields.some((f) => f.retired) ? b.fields.filter((f) => f.retired).map((f) => f.name) : undefined,
    };
    if (counts) {
      const view = core.boardView(actor, b.id, { perCell: 0 });
      const n = (stageId, laneId) => view.cells.filter((c) => c.stageId === stageId && (laneId === undefined || c.laneId === laneId)).reduce((s, c) => s + c.total, 0);
      out.stages = b.stages.map((x, i) => ({ ...out.stages[i], cards: n(x.id) }));
      if (b.lanes.length > 1) out.cards = Object.fromEntries(b.lanes.map((l) => [l.name, Object.fromEntries(b.stages.map((x) => [x.name, n(x.id, l.id)]))]));
      out.archivedCards = view.archivedCards;
    }
    return out;
  }

  // ---------- tools ----------
  const ok = (value) => ({ content: [{ type: 'text', text: JSON.stringify(value) }] });
  function tool(name, need, description, inputSchema, fn, annotations = {}) {
    if (level < ACCESS.indexOf(need)) return; // a read-only token never sees write tools
    // Strict: a parameter this tool doesn't have (say, an old name) is refused, not quietly dropped.
    server.registerTool(name, { description, inputSchema: z.strictObject(inputSchema), annotations: { readOnlyHint: need === 'read', ...annotations } }, async (args) => {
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
  tool('get_board', 'read', "A board's purpose and rules (read and follow them before adding or changing cards), its stages (finished ones are where work ends), lanes, fields and card counts.",
    { board: boardArg },
    ({ board }) => boardView(core.getBoard(actor, boardId(board)), { counts: true }));
  tool('list_cards', 'read', "Cards on a board, in board order, filtered by stage, lane, field values, text (title, description, client card id) or last change; paged.",
    {
      board: boardArg, stage: ref.optional(), lane: ref.optional().describe('Lane name or id'),
      fields: z.record(z.string(), z.any()).optional().describe('Only cards whose fields match, all of them, by field name. select or multiselect: an option or a list (any of them), e.g. {"Priority": ["P1", "P2"]}. number or date: a value or a range, ends included, e.g. {"Due": {"to": "2026-12-31"}}. text, longtext, link, image: part of the text. checkbox: true or false. null: the field is empty, any type'),
      text: z.string().optional(), updated_since: z.string().optional().describe('ISO time; only cards changed after it'),
      archived: z.boolean().optional().describe('Archived cards instead'), limit: z.number().int().min(1).max(200).optional(), offset: z.number().int().min(0).optional(),
    },
    ({ board, stage, lane, fields, text, updated_since, archived, limit, offset }) => {
      const r = core.listCards(actor, boardId(board), { stage, lane, fields, text, updatedSince: updated_since, archived: !!archived, limit, offset });
      return { total: r.total, cards: r.cards.map(cardView) };
    });
  tool('get_card', 'read', 'One card with its comments and recent history.', cardOn,
    (args) => cardView(core.getCard(actor, cardId(args))));
  tool('export_board', 'read', "A board as one JSON document: its settings (purpose, rules, stages, lanes, fields) and, unless cards is false, every card (archived ones flagged) with its comments, in board order. Names, not ids; formatVersion is the export's own version. It is also the backup to save before a change that loses data or a rework of the board.",
    { board: boardArg, cards: z.boolean().optional().describe('Include the cards (default true); false gives the settings only, as a template') },
    ({ board, cards }) => withVersion(core.exportBoard(actor, boardId(board), { cards: cards !== false }), version));
  tool('get_history', 'read', 'What changed, newest first: per board or across every board this token can see; optionally only since a time.',
    { board: boardArg.optional(), since: z.string().optional().describe('ISO time'), limit: z.number().int().min(1).max(500).optional() },
    ({ board, since, limit = 100 }) => {
      const ids = board != null ? [boardId(board)] : token.boards ? token.boards : [null];
      return ids.flatMap((id) => core.getHistory(actor, { boardId: id, since, limit }))
        .filter((a) => a.boardId != null && sees(a.boardId))
        .sort((a, b) => b.id - a.id).slice(0, limit).map(({ id, ...a }) => a);
    });

  // write
  tool('create_card', 'write', 'Add a card (to the top of the first stage and lane unless told otherwise). With a client_card_id already on the board, updates that card instead (and moves it if stage or lane is given, unless it is archived: then it stays archived and the reply says so; restore_card brings it back).',
    {
      board: boardArg, title: z.string().min(1), stage: ref.optional(), lane: ref.optional(), description: z.string().optional().describe('Markdown'),
      fields: fieldsArg.optional(), client_card_id: z.string().optional().describe('Your own key for this card, unique per board'),
      index: z.number().int().min(0).optional().describe('Slot in the cell, 0 = top'),
    },
    ({ board, client_card_id, ...input }) => cardView(core.createCard(actor, boardId(board), { ...input, clientCardId: client_card_id })),
    { idempotentHint: false });
  tool('update_card', 'write', "Change a card's title, description, fields or client_card_id. Needs the version you last read.",
    { ...cardOn, version: z.number().int().positive(), title: z.string().min(1).optional(), description: z.string().optional(), fields: fieldsArg.optional(), client_card_id: z.string().nullable().optional().describe('A new client_card_id for the card; null takes it off') },
    ({ card, board, client_card_id, ...input }) => cardView(core.updateCard(actor, cardId({ card, board }), { ...input, clientCardId: client_card_id })));
  tool('move_card', 'write', 'Move a card to another stage and/or lane, or to another slot in its cell. Version optional.',
    { ...cardOn, stage: ref.optional(), lane: ref.optional(), index: z.number().int().min(0).optional(), version: z.number().int().positive().optional() },
    ({ card, board, ...input }) => cardView(core.moveCard(actor, cardId({ card, board }), input)));
  tool('comment_card', 'write', 'Add a comment to a card (signed with this token\'s name).', { ...cardOn, body: z.string().min(1) },
    ({ body, ...args }) => cardView(core.commentCard(actor, cardId(args), body)));
  tool('archive_card', 'write', 'Put a card away: it leaves the board and stays in the archive (restore_card brings it back).',
    { ...cardOn, version: z.number().int().positive().optional() },
    ({ version: v, ...args }) => cardView(core.archiveCard(actor, cardId(args), { version: v })));
  tool('restore_card', 'write', 'Bring an archived card back, to the top of the cell it was in.', cardOn,
    (args) => cardView(core.restoreCard(actor, cardId(args))));
  tool('delete_card', 'write', 'Delete a card for good. Prefer archive_card. Needs confirm: true.',
    { ...cardOn, confirm: z.literal(true) },
    ({ confirm, ...args }) => core.deleteCard(actor, cardId(args), { confirm }),
    { destructiveHint: true });

  // settings
  const stageColourArg = z.union([z.number().int().min(1).max(PALETTE), z.literal('none'), z.null()])
    .describe(`The stage's colour on the board (its title and a bar across the top): a palette colour 1-${PALETTE}, or "none" (the default)`);
  const stageSizeArg = z.union([z.enum(CARD_SIZES), z.literal('board'), z.null()])
    .describe('This stage\'s own card size, e.g. small for a long Done stage; "board" follows the board\'s card_size (the default)');
  const perRowArg = z.number().int().min(1).max(CARDS_PER_ROW)
    .describe(`How many cards this stage shows side by side, 1-${CARDS_PER_ROW} (default 1). It makes the stage that much wider, and is a maximum: fewer show where there's no room, and a phone shows 1. Not a limit on how many cards the stage holds`);
  const stageInput = z.union([z.string(), z.strictObject({
    name: z.string(), finished: z.boolean().optional(), colour: stageColourArg.optional(), card_size: stageSizeArg.optional(), cards_per_row: perRowArg.optional(),
  })]);
  const stageIn = ({ card_size, cards_per_row, ...x }) => ({
    ...x, ...(card_size !== undefined ? { cardSize: card_size } : {}), ...(cards_per_row !== undefined ? { cardsPerRow: cards_per_row } : {}),
  });
  const colourArgs = {
    colour_mode: z.enum(COLOUR_MODES).optional().describe("select and multiselect only: how the field's chips are coloured on the card face. none: grey (the default); option: each option its own palette colour, by its place in the option list; field: every chip of this field in the field's one colour (field_colour), so you can tell the fields apart at a glance"),
    field_colour: z.number().int().min(1).max(PALETTE).optional().describe(`select and multiselect only: the field's palette colour, 1-${PALETTE}, used when colour_mode is field. A new select field gets the first colour no other field on the board has`),
  };
  const faceArgs = {
    show_on: z.array(z.enum(CARD_SIZES)).optional().describe('The card sizes that show this field on the board, e.g. ["medium", "large"]; [] for none (it still shows when the card is opened). Left out for a new field: large shows every field, medium the first 3, small the first short one'),
    picture_size: z.enum(PICTURE_SIZES).optional().describe('image only: how big the picture is on the card, whatever the card size. medium unless told'),
  };
  const fieldDef = {
    name: z.string().min(1), type: z.enum(FIELD_TYPES).describe('link: a web address; image: a picture\'s web address (e.g. a photo), shown on the card at picture_size; checklist: a list of items to tick, shown on the card as done/total'), options: z.array(z.string()).optional().describe('select and multiselect only'),
    required: z.boolean().optional(), ...faceArgs, ...colourArgs,
  };
  const fieldIn = ({ show_on, picture_size, colour_mode, field_colour, ...f }) => ({
    ...f, ...(show_on !== undefined ? { showOn: show_on } : {}), ...(picture_size !== undefined ? { pictureSize: picture_size } : {}),
    ...(colour_mode !== undefined ? { colourMode: colour_mode } : {}), ...(field_colour !== undefined ? { fieldColour: field_colour } : {}),
  });
  const sizeArg = z.enum(CARD_SIZES).describe('How much cards show, for everyone: each size shows the fields that have it in their show_on. Small cards with one short field or none are a list, one line each. Default medium. A stage can have its own');
  tool('create_board', 'settings', 'Make a board. Write a purpose (what it is for) and rules (how clients should use it).',
    {
      name: z.string().min(1), purpose: z.string().optional(), rules: z.string().optional(), card_size: sizeArg.optional(),
      stages: z.array(stageInput).min(1).optional().describe('The states a card moves through. Default: To do, Doing, Done. {name, finished: true} marks a stage where work ends; colour (1-6) colours it; card_size gives it its own card size; cards_per_row (1-5) shows its cards side by side'),
      lanes: z.array(z.string()).optional().describe('Groups or kinds of card, across the board. Default: one lane, "Main" (a plain kanban)'),
      fields: z.array(z.strictObject(fieldDef)).optional(),
    },
    ({ fields, stages, card_size, ...input }) => {
      const b = core.createBoard(actor, { ...input, stages: stages?.map((x) => (typeof x === 'string' ? x : stageIn(x))), cardSize: card_size, fields: fields?.map(fieldIn) });
      core.grantBoard(token.id, b.id);
      token.boards?.push(b.id);
      return boardView(b);
    });
  tool('update_board', 'settings', "Change a board's name, purpose, rules or card size.",
    { board: boardArg, name: z.string().min(1).optional(), purpose: z.string().optional(), rules: z.string().optional(), card_size: sizeArg.optional() },
    ({ board, card_size, ...input }) => boardView(core.updateBoard(actor, boardId(board), { ...input, cardSize: card_size })));
  tool('archive_board', 'settings', 'Hide a board (kept, can be restored).', { board: boardArg },
    ({ board }) => boardView(core.archiveBoard(actor, boardId(board))));
  tool('restore_board', 'settings', 'Bring an archived board back.', { board: boardArg },
    ({ board }) => boardView(core.restoreBoard(actor, boardId(board))));
  for (const [kind, Kind] of [['stage', 'Stage'], ['lane', 'Lane']]) {
    const extra = kind === 'stage' ? { finished: z.boolean().optional().describe('Work ends here (Done, Won\'t do)'), colour: stageColourArg.optional(), card_size: stageSizeArg.optional(), cards_per_row: perRowArg.optional() } : {};
    tool(`add_${kind}`, 'settings', `Add a ${kind} to a board${kind === 'lane' ? ' (it starts empty)' : ''}.`,
      { board: boardArg, name: z.string().min(1), position: z.number().int().min(0).optional().describe('0 = first'), ...extra },
      ({ board, ...input }) => { const b = boardId(board); core[`add${Kind}`](actor, b, stageIn(input)); return changed(b); });
    tool(`update_${kind}`, 'settings', `Rename or move a ${kind}${kind === 'stage' ? ', mark it finished, or set its colour, card size or cards per row' : ''}.`,
      { board: boardArg, [kind]: ref, name: z.string().min(1).optional(), position: z.number().int().min(0).optional(), ...extra },
      ({ board, [kind]: key, ...input }) => { const b = boardId(board); core[`update${Kind}`](actor, b, key, stageIn(input)); return changed(b); });
    tool(`remove_${kind}`, 'settings', `Remove a ${kind}. If it holds cards, say where they go with move_to (no undo: save an export_board first). A board keeps at least one ${kind}.`,
      { board: boardArg, [kind]: ref, move_to: ref.optional() },
      ({ board, [kind]: key, move_to }) => { const b = boardId(board); core[`remove${Kind}`](actor, b, key, { moveTo: move_to }); return changed(b); },
      { destructiveHint: true });
  }
  tool('add_field', 'settings', 'Add a field to a board. Its type is fixed once created.',
    { board: boardArg, ...fieldDef, position: z.number().int().min(0).optional() },
    ({ board, ...input }) => { const b = boardId(board); core.addField(actor, b, fieldIn(input)); return changed(b); });
  tool('update_field', 'settings', 'Rename a field, change its options, whether it is required, the card sizes that show it, its picture size, colour or position, or retire it (hidden, values kept) and bring it back. The type cannot change. To rename a select option, use rename_options: cards holding the old value get the new one. Leaving out an option that cards still hold needs confirm: true, and clears it from those cards: no undo, so save an export_board first.',
    {
      board: boardArg, field: ref, name: z.string().min(1).optional(), options: z.array(z.string()).optional(),
      rename_options: z.record(z.string(), z.string()).optional()
        .describe('Old option → new option, e.g. {"Disney+": "Disney Plus"}. Alone it renames in place; with options, each new value must be in that list (so options can be merged)'),
      confirm: z.boolean().optional().describe('Needed to drop options that cards still hold (their values are cleared)'),
      required: z.boolean().optional(), ...faceArgs, ...colourArgs, position: z.number().int().min(0).optional(), retired: z.boolean().optional(),
    },
    ({ board, field, rename_options, ...input }) => {
      const b = boardId(board);
      core.updateField(actor, b, field, { ...fieldIn(input), ...(rename_options ? { renameOptions: rename_options } : {}) });
      return changed(b);
    });
  tool('delete_field', 'settings', 'Delete a retired field and its values on every card. No undo: save an export_board first. Needs confirm: true.',
    { board: boardArg, field: ref, confirm: z.literal(true) },
    ({ board, field, confirm }) => { const b = boardId(board); core.deleteField(actor, b, field, { confirm }); return changed(b); },
    { destructiveHint: true });

  return server;
}
