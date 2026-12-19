import express from 'express';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CoreError, withVersion } from './core.js';
import { createMcpHandler } from './mcp.js';

export const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const PUBLIC_DIR = fileURLToPath(new URL('../public/', import.meta.url));

// The REST API is the UI's private API: not a contract, free to change. Outside clients use MCP (/mcp).
// Every call here acts as "ui".
const ACTOR = 'ui';
const STATUS = { invalid: 400, not_found: 404, conflict: 409 };

export function createApp({ core }) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  app.get('/health', (req, res) => res.json({ ok: true, version }));

  // MCP: stateless Streamable HTTP, so only POST; no server-initiated streams or sessions to resume or end.
  app.post('/mcp', createMcpHandler({ core, version }));
  app.all('/mcp', (req, res) => res.status(405).set('Allow', 'POST').json({ jsonrpc: '2.0', error: { code: -32000, message: 'use POST' }, id: null }));

  const api = express.Router();
  const b = (req) => req.params.board;
  const confirm = (req) => req.query.confirm === '1';
  const opt = (v) => (v === undefined || v === '' ? undefined : v);

  // boards
  api.get('/boards', (req, res) => res.json(core.listBoards(ACTOR, { archived: req.query.archived === '1' })));
  api.post('/boards', (req, res) => res.status(201).json(core.createBoard(ACTOR, req.body)));
  api.get('/boards/:board', (req, res) => res.json(core.getBoard(ACTOR, b(req))));
  api.patch('/boards/:board', (req, res) => res.json(core.updateBoard(ACTOR, b(req), req.body)));
  api.post('/boards/:board/archive', (req, res) => res.json(core.archiveBoard(ACTOR, b(req))));
  api.post('/boards/:board/restore', (req, res) => res.json(core.restoreBoard(ACTOR, b(req))));
  api.delete('/boards/:board', (req, res) => res.json(core.deleteBoard(ACTOR, b(req), { confirm: confirm(req) })));
  api.get('/boards/:board/view', (req, res) => res.json(core.boardView(ACTOR, b(req))));
  // A download: ?cards=0 for the setup only (a template).
  api.get('/boards/:board/export', (req, res) => {
    const out = core.exportBoard(ACTOR, b(req), { cards: req.query.cards !== '0' });
    const slug = out.board.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'board';
    const name = `ema-${slug}${req.query.cards === '0' ? '-setup' : ''}-${out.exportedAt.slice(0, 10)}.json`;
    res.set('Content-Disposition', `attachment; filename="${name}"`);
    res.type('application/json').send(JSON.stringify(withVersion(out, version), null, 2));
  });
  api.get('/boards/:board/config',(req, res) => res.json(core.listConfigVersions(ACTOR, b(req))));
  api.post('/boards/:board/config/:version/rollback', (req, res) => res.json(core.rollbackConfig(ACTOR, b(req), req.params.version)));

  // columns, rows, fields
  for (const [path, add, update, remove] of [
    ['columns', 'addColumn', 'updateColumn', 'removeColumn'],
    ['rows', 'addRow', 'updateRow', 'removeRow'],
  ]) {
    api.post(`/boards/:board/${path}`, (req, res) => res.status(201).json(core[add](ACTOR, b(req), req.body)));
    api.patch(`/boards/:board/${path}/:item`, (req, res) => res.json(core[update](ACTOR, b(req), req.params.item, req.body)));
    api.delete(`/boards/:board/${path}/:item`, (req, res) => res.json(core[remove](ACTOR, b(req), req.params.item, { moveTo: opt(req.query.moveTo) })));
  }
  api.post('/boards/:board/columns/:item/archive-older', (req, res) => res.json(core.archiveOlderThan(ACTOR, b(req), req.params.item, req.body?.days)));
  api.post('/boards/:board/fields', (req, res) => res.status(201).json(core.addField(ACTOR, b(req), req.body)));
  api.patch('/boards/:board/fields/:item', (req, res) => res.json(core.updateField(ACTOR, b(req), req.params.item, req.body)));
  api.delete('/boards/:board/fields/:item', (req, res) => res.json(core.deleteField(ACTOR, b(req), req.params.item, { confirm: confirm(req) })));

  // cards
  api.get('/boards/:board/cards', (req, res) => res.json(core.listCards(ACTOR, b(req), {
    column: opt(req.query.column), row: opt(req.query.row), archived: req.query.archived === '1',
    text: opt(req.query.text), updatedSince: opt(req.query.since), limit: opt(req.query.limit), offset: opt(req.query.offset),
  })));
  api.post('/boards/:board/cards', (req, res) => res.status(201).json(core.createCard(ACTOR, b(req), req.body)));
  api.get('/cards/:card', (req, res) => res.json(core.getCard(ACTOR, req.params.card)));
  api.patch('/cards/:card', (req, res) => res.json(core.updateCard(ACTOR, req.params.card, req.body)));
  api.post('/cards/:card/move', (req, res) => res.json(core.moveCard(ACTOR, req.params.card, req.body)));
  api.post('/cards/:card/archive', (req, res) => res.json(core.archiveCard(ACTOR, req.params.card, req.body)));
  api.post('/cards/:card/restore', (req, res) => res.json(core.restoreCard(ACTOR, req.params.card)));
  api.delete('/cards/:card', (req, res) => res.json(core.deleteCard(ACTOR, req.params.card, { confirm: confirm(req) })));
  api.post('/cards/:card/comments', (req, res) => res.status(201).json(core.commentCard(ACTOR, req.params.card, req.body?.body)));

  // MCP tokens (the secret is in the create response only)
  api.get('/tokens', (req, res) => res.json(core.listTokens(ACTOR)));
  api.post('/tokens', (req, res) => res.status(201).json(core.createToken(ACTOR, req.body)));
  api.patch('/tokens/:token', (req, res) => res.json(core.updateToken(ACTOR, req.params.token, req.body)));
  api.delete('/tokens/:token', (req, res) => res.json(core.revokeToken(ACTOR, req.params.token)));

  // activity
  api.get('/activity', (req, res) => res.json(core.getActivity(ACTOR, {
    boardId: req.query.board ? Number(req.query.board) : null,
    since: req.query.since || null,
    limit: req.query.limit,
  })));
  api.use((req, res) => res.status(404).json({ error: 'not_found', message: `no route ${req.method} ${req.path}` }));
  app.use('/api', api);

  app.use(express.static(PUBLIC_DIR));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err instanceof CoreError) {
      const { code, message, ...extra } = err;
      return res.status(STATUS[code] ?? 400).json({ error: code, message, ...extra });
    }
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'invalid', message: 'body is not valid JSON' });
    console.error(err);
    res.status(500).json({ error: 'internal', message: 'something went wrong' });
  });
  return app;
}
