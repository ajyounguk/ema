import express from 'express';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CoreError } from './core.js';

export const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const PUBLIC_DIR = fileURLToPath(new URL('../public/', import.meta.url));

// The REST API is the UI's private API: not a contract, free to change. Outside clients use MCP (M2).
// Every call here acts as "ui".
const ACTOR = 'ui';
const STATUS = { invalid: 400, not_found: 404, conflict: 409 };

export function createApp({ core }) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  app.get('/health', (req, res) => res.json({ ok: true, version }));

  const api = express.Router();
  api.get('/boards', (req, res) => res.json(core.listBoards(ACTOR, { archived: req.query.archived === '1' })));
  api.post('/boards', (req, res) => res.status(201).json(core.createBoard(ACTOR, req.body)));
  api.get('/boards/:id', (req, res) => res.json(core.getBoard(ACTOR, req.params.id)));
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
    if (err instanceof CoreError) return res.status(STATUS[err.code] ?? 400).json({ error: err.code, message: err.message });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'invalid', message: 'body is not valid JSON' });
    console.error(err);
    res.status(500).json({ error: 'internal', message: 'something went wrong' });
  });
  return app;
}
