import express from 'express';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CoreError, withVersion, SESSION_DAYS } from './core.js';
import { createMcpHandler } from './mcp.js';
import { createGuard } from './guard.js';

export const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const PUBLIC_DIR = fileURLToPath(new URL('../public/', import.meta.url));

// The REST API is the UI's private API: not a contract, free to change. Outside clients use MCP (/mcp).
// Every call needs a login session (a cookie), except /api/auth and its login and setup; the actor is
// { client: "ui", userId }. A board with a password is refused (423 locked) until the session unlocks it.
const STATUS = { invalid: 400, login: 401, forbidden: 403, not_found: 404, conflict: 409, locked: 423, wait: 429 };
const COOKIE = 'ema_session';

export function createApp({ core, guard = createGuard() }) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  app.get('/health', (req, res) => res.json({ ok: true, version }));

  // MCP: stateless Streamable HTTP, so only POST; no server-initiated streams or sessions to resume or end.
  // Tokens are its login: the app login and board passwords don't apply (a token is scoped by board instead).
  app.post('/mcp', createMcpHandler({ core, version }));
  app.all('/mcp', (req, res) => res.status(405).set('Allow', 'POST').json({ jsonrpc: '2.0', error: { code: -32000, message: 'use POST' }, id: null }));

  // ---------- sessions ----------
  const cookieOf = (req) => {
    for (const part of (req.get('cookie') || '').split(';')) {
      const [k, ...v] = part.trim().split('=');
      if (k === COOKIE) return decodeURIComponent(v.join('='));
    }
    return null;
  };
  // HttpOnly and SameSite=Strict; not Secure, as Ema is served over plain HTTP (README: limits).
  const setCookie = (res, secret) => res.set('Set-Cookie', `${COOKIE}=${secret}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${SESSION_DAYS * 86400}`);
  const clearCookie = (res) => res.set('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`);
  const agentOf = (req) => (req.get('user-agent') || '').slice(0, 120);
  const ipOf = (req) => req.socket.remoteAddress || 'unknown';
  const waitError = (secs) => new CoreError('wait', `too many wrong tries: wait ${Math.ceil(secs / 60)} minute${secs > 60 ? 's' : ''} and try again`, { retryAfter: secs });

  const api = express.Router();

  // ---------- login (no session needed) ----------
  api.get('/auth', (req, res) => {
    const s = core.session(cookieOf(req));
    res.json({ setUp: core.loginState().setUp, loggedIn: !!s, ...(s ? { login: s.login } : {}) });
  });
  api.post('/auth/setup', (req, res) => {
    const s = core.setupLogin(req.body ?? {}, { agent: agentOf(req) });
    setCookie(res, s.secret);
    res.status(201).json({ ok: true });
  });
  api.post('/auth/login', async (req, res) => {
    const key = `login:${ipOf(req)}`;
    const wait = guard.blocked(key);
    if (wait) throw waitError(wait);
    const s = core.login(req.body ?? {}, { agent: agentOf(req) });
    if (!s) {
      await guard.failed(key);
      throw new CoreError('invalid', 'wrong login or password');
    }
    guard.succeeded(key);
    setCookie(res, s.secret);
    res.json({ ok: true });
  });
  api.post('/auth/logout', (req, res) => {
    const secret = cookieOf(req);
    const s = core.session(secret);
    if (s) guard.endSession(s.id);
    core.logout(secret);
    clearCookie(res);
    res.json({ ok: true });
  });

  // ---------- everything else needs a session ----------
  api.use((req, res, next) => {
    const s = core.session(cookieOf(req));
    if (!s) throw new CoreError('login', 'log in first');
    req.session = s;
    req.actor = { client: 'ui', userId: s.userId };
    next();
  });
  const A = (req) => req.actor;

  // The login password asked again inside a session. Wrong guesses are counted per user, across every route that asks.
  async function checkLogin(req, password, error) {
    const key = `password:${req.session.userId}`;
    const wait = guard.blocked(key);
    if (wait) throw waitError(wait);
    if (!core.checkLoginPassword(req.session.userId, password)) {
      await guard.failed(key);
      throw error;
    }
    guard.succeeded(key);
  }

  // A new password ends every session of the user, this one included; this browser gets a new one.
  api.post('/auth/password', async (req, res) => {
    await checkLogin(req, req.body?.current, new CoreError('invalid', 'the current password is wrong'));
    const s = core.changePassword(req.session.userId, req.body ?? {}, { agent: agentOf(req) });
    guard.endSession(req.session.id);
    setCookie(res, s.secret);
    res.json({ ok: true });
  });

  // ---------- board passwords ----------
  const unlocked = (req, boardId) => guard.isUnlocked(req.session.id, boardId);
  function gate(req, boardId) {
    if (core.lockedBoards().has(Number(boardId)) && !unlocked(req, boardId)) {
      throw new CoreError('locked', 'this board has a password: unlock it first', { boardId: Number(boardId) });
    }
  }
  // The board in the path, checked against its lock.
  const B = (req) => { gate(req, req.params.board); return req.params.board; };
  // A card's board, checked the same way (a missing card is left to the core's "not found").
  api.param('card', (req, res, next, id) => {
    let boardId = null;
    try { boardId = core.boardOfCard(id); } catch { /* not found: the route says so */ }
    try { if (boardId != null) gate(req, boardId); } catch (e) { return next(e); }
    next();
  });
  // A locked board that this session hasn't unlocked shows its name only.
  const listed = (req, list) => {
    const locked = core.lockedBoards();
    return list.map((b) => (locked.has(b.id) && !unlocked(req, b.id) ? { id: b.id, name: b.name, archived: b.archived, locked: true } : { ...b, unlocked: locked.has(b.id) }));
  };

  api.post('/boards/:board/unlock', async (req, res) => {
    const key = `unlock:${req.session.id}:${Number(req.params.board)}`;
    const wait = guard.blocked(key);
    if (wait) throw waitError(wait);
    if (!core.checkBoardPassword(req.params.board, req.body?.password)) {
      await guard.failed(key);
      throw new CoreError('invalid', 'wrong password');
    }
    guard.succeeded(key);
    guard.unlock(req.session.id, req.params.board);
    res.json({ ok: true });
  });
  api.post('/boards/:board/lock', (req, res) => {
    guard.lock(req.session.id, req.params.board);
    res.json({ ok: true });
  });
  // Set, change or clear (null or empty) a board's password. Other sessions' unlocks end; this one stays unlocked.
  api.put('/boards/:board/password', (req, res) => {
    const b = core.setBoardPassword(A(req), B(req), req.body?.password ?? null);
    guard.forgetBoard(b.id);
    if (b.locked) guard.unlock(req.session.id, b.id);
    res.json(b);
  });

  const confirm = (req) => req.query.confirm === '1';
  const opt = (v) => (v === undefined || v === '' ? undefined : v);

  // boards
  api.get('/boards', (req, res) => res.json(listed(req, core.listBoards(A(req), { archived: req.query.archived === '1' }))));
  api.post('/boards', (req, res) => res.status(201).json(core.createBoard(A(req), req.body)));
  api.get('/boards/:board', (req, res) => res.json(core.getBoard(A(req), B(req))));
  api.patch('/boards/:board', (req, res) => res.json(core.updateBoard(A(req), B(req), req.body)));
  api.post('/boards/:board/archive', (req, res) => res.json(core.archiveBoard(A(req), B(req))));
  api.post('/boards/:board/restore', (req, res) => res.json(core.restoreBoard(A(req), B(req))));
  // Deleting a board needs the user's login password, so a session cookie alone can't do it.
  api.delete('/boards/:board', async (req, res) => {
    const board = B(req);
    await checkLogin(req, req.body?.password, new CoreError('forbidden', 'wrong password: the board was not deleted'));
    res.json(core.deleteBoard(A(req), board, { confirm: true }));
  });
  api.get('/boards/:board/view', (req, res) => res.json(core.boardView(A(req), B(req))));
  // A download: ?cards=0 for the setup only (a template).
  api.get('/boards/:board/export', (req, res) => {
    const out = core.exportBoard(A(req), B(req), { cards: req.query.cards !== '0' });
    const slug = out.board.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'board';
    const name = `ema-${slug}${req.query.cards === '0' ? '-setup' : ''}-${out.exportedAt.slice(0, 10)}.json`;
    res.set('Content-Disposition', `attachment; filename="${name}"`);
    res.type('application/json').send(JSON.stringify(withVersion(out, version), null, 2));
  });
  api.get('/boards/:board/config', (req, res) => res.json(core.listConfigVersions(A(req), B(req))));
  api.post('/boards/:board/config/:version/rollback', (req, res) => res.json(core.rollbackConfig(A(req), B(req), req.params.version)));

  // stages, lanes, fields
  for (const [path, add, update, remove] of [
    ['stages', 'addStage', 'updateStage', 'removeStage'],
    ['lanes', 'addLane', 'updateLane', 'removeLane'],
  ]) {
    api.post(`/boards/:board/${path}`, (req, res) => res.status(201).json(core[add](A(req), B(req), req.body)));
    api.patch(`/boards/:board/${path}/:item`, (req, res) => res.json(core[update](A(req), B(req), req.params.item, req.body)));
    api.delete(`/boards/:board/${path}/:item`, (req, res) => res.json(core[remove](A(req), B(req), req.params.item, { moveTo: opt(req.query.moveTo) })));
  }
  api.post('/boards/:board/stages/:item/archive-older', (req, res) => res.json(core.archiveOlderThan(A(req), B(req), req.params.item, req.body?.days)));
  api.post('/boards/:board/fields', (req, res) => res.status(201).json(core.addField(A(req), B(req), req.body)));
  api.patch('/boards/:board/fields/:item', (req, res) => res.json(core.updateField(A(req), B(req), req.params.item, req.body)));
  api.delete('/boards/:board/fields/:item', (req, res) => res.json(core.deleteField(A(req), B(req), req.params.item, { confirm: confirm(req) })));

  // cards
  api.get('/boards/:board/cards', (req, res) => res.json(core.listCards(A(req), B(req), {
    stage: opt(req.query.stage), lane: opt(req.query.lane), archived: req.query.archived === '1',
    text: opt(req.query.text), updatedSince: opt(req.query.since), limit: opt(req.query.limit), offset: opt(req.query.offset),
  })));
  api.post('/boards/:board/cards', (req, res) => res.status(201).json(core.createCard(A(req), B(req), req.body)));
  api.get('/cards/:card', (req, res) => res.json(core.getCard(A(req), req.params.card)));
  api.patch('/cards/:card', (req, res) => res.json(core.updateCard(A(req), req.params.card, req.body)));
  api.post('/cards/:card/move', (req, res) => res.json(core.moveCard(A(req), req.params.card, req.body)));
  api.post('/cards/:card/archive', (req, res) => res.json(core.archiveCard(A(req), req.params.card, req.body)));
  api.post('/cards/:card/restore', (req, res) => res.json(core.restoreCard(A(req), req.params.card)));
  api.delete('/cards/:card', (req, res) => res.json(core.deleteCard(A(req), req.params.card, { confirm: confirm(req) })));
  api.post('/cards/:card/comments', (req, res) => res.status(201).json(core.commentCard(A(req), req.params.card, req.body?.body)));

  // MCP tokens (the secret is in the create response only)
  api.get('/tokens', (req, res) => res.json(core.listTokens(A(req))));
  api.post('/tokens', (req, res) => res.status(201).json(core.createToken(A(req), req.body)));
  api.patch('/tokens/:token', (req, res) => res.json(core.updateToken(A(req), req.params.token, req.body)));
  api.delete('/tokens/:token', (req, res) => res.json(core.revokeToken(A(req), req.params.token)));

  // activity: a locked board's entries only once this session has unlocked it
  api.get('/activity', (req, res) => {
    const boardId = req.query.board ? Number(req.query.board) : null;
    if (boardId != null) gate(req, boardId);
    const locked = core.lockedBoards();
    res.json(core.getActivity(A(req), { boardId, since: req.query.since || null, limit: req.query.limit })
      .filter((a) => a.boardId == null || !locked.has(a.boardId) || unlocked(req, a.boardId)));
  });
  api.use((req, res) => res.status(404).json({ error: 'not_found', message: `no route ${req.method} ${req.path}` }));
  app.use('/api', api);

  app.use(express.static(PUBLIC_DIR));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err instanceof CoreError) {
      const { code, message, ...extra } = err;
      if (code === 'wait') res.set('Retry-After', String(extra.retryAfter));
      return res.status(STATUS[code] ?? 400).json({ error: code, message, ...extra });
    }
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'invalid', message: 'body is not valid JSON' });
    console.error(err);
    res.status(500).json({ error: 'internal', message: 'something went wrong' });
  });
  return app;
}
