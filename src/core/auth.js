// Who gets in: MCP tokens, the login and its sessions, board passwords.
import { randomBytes } from 'node:crypto';
import { invalid, notFound, ACTOR, DEFAULT_USER, ACCESS, SESSION_DAYS, LOGIN_MIN, BOARD_PASSWORD_MIN } from './rules.js';
import { who, checkUi, text } from './checks.js';
import { hashSecret, hashPassword, checkPassword } from './secrets.js';

export function authApi({ db, now, ts, q, tx, log, boardRow, boardOut }) {
  // ---------- token helpers ----------
  function checkScope({ access, boards }) {
    if (!ACCESS.includes(access)) throw invalid(`access must be one of ${ACCESS.join(', ')}`);
    if (boards == null) return { access, boards: null };
    if (!Array.isArray(boards) || !boards.length) throw invalid('boards must be a list of board ids, or null for every board');
    const ids = [...new Set(boards.map(Number))];
    for (const b of ids) if (!Number.isInteger(b) || !q.board.get(b)) throw invalid(`no board ${b}`);
    return { access, boards: ids };
  }
  function tokenRow(tokenId) {
    const t = db.prepare('SELECT * FROM token WHERE id = ? AND revoked_at IS NULL').get(Number(tokenId));
    if (!t) throw notFound(`no token ${tokenId}`);
    return t;
  }
  function tokenOut(t) {
    return {
      id: t.id, name: t.name, hint: t.hint, access: t.access, boards: t.boards ? JSON.parse(t.boards) : null,
      userId: t.user_id, createdAt: t.created_at, lastUsedAt: t.last_used_at,
    };
  }

  // ---------- login helpers ----------
  const expiry = (at) => new Date(at.getTime() + SESSION_DAYS * 86400000).toISOString();
  function startSession(userId, agent) {
    const secret = randomBytes(32).toString('base64url');
    const at = now();
    db.prepare('INSERT INTO session (user_id, hash, created_at, last_seen_at, expires_at, agent) VALUES (?, ?, ?, ?, ?, ?)')
      .run(userId, hashSecret(secret), at.toISOString(), at.toISOString(), expiry(at), agent ? String(agent).slice(0, 120) : null);
    return { secret, expiresAt: expiry(at) };
  }
  function loginName(value) {
    const name = text(value, 'Login', { required: true, max: 40 });
    if (!/^[A-Za-z0-9._@-]+$/.test(name)) throw invalid('a login is letters, digits and . _ @ - (no spaces)');
    return name;
  }
  function checkNewPassword(password, min, what) {
    if (typeof password !== 'string' || password.length < min) throw invalid(`${what} needs at least ${min} characters`);
    if (password.length > 200) throw invalid(`${what} is longer than 200 characters`);
  }

  const api = {
    // ===== MCP tokens =====
    // Named, scoped tokens, one per client. Managed from the UI only; the token's name is its actor.
    listTokens(actor) {
      checkUi(actor);
      return db.prepare('SELECT * FROM token WHERE revoked_at IS NULL ORDER BY name').all().map(tokenOut);
    },

    // Returns the token with its secret: the only time the secret is ever shown.
    createToken(actor, input = {}) {
      checkUi(actor);
      const name = text(input.name, 'Token name', { required: true, max: 40 }).toLowerCase();
      if (!ACTOR.test(name) || name === 'ui') throw invalid('a token name is lower-case letters, digits and dashes (not "ui"), e.g. ci-agent');
      if (db.prepare('SELECT 1 FROM token WHERE name = ? AND revoked_at IS NULL').get(name)) throw invalid(`there's already a token called ${name}`);
      const { access, boards } = checkScope(input);
      const secret = `ema_${randomBytes(32).toString('base64url')}`;
      const newId = tx(() => {
        const tokenId = Number(db.prepare(`INSERT INTO token (name, hash, hint, access, boards, user_id, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)`).run(name, hashSecret(secret), secret.slice(-4), access, boards && JSON.stringify(boards), who(actor).userId, ts()).lastInsertRowid);
        log(actor, 'token.created', { detail: { name, access, boards } });
        return tokenId;
      })();
      return { ...tokenOut(tokenRow(newId)), secret };
    },

    updateToken(actor, tokenId, input = {}) {
      checkUi(actor);
      const t = tokenRow(tokenId);
      const { access, boards } = checkScope({ access: input.access ?? t.access, boards: input.boards !== undefined ? input.boards : (t.boards && JSON.parse(t.boards)) });
      tx(() => {
        db.prepare('UPDATE token SET access = ?, boards = ? WHERE id = ?').run(access, boards && JSON.stringify(boards), t.id);
        log(actor, 'token.updated', { detail: { name: t.name, access, boards } });
      })();
      return tokenOut(tokenRow(t.id));
    },

    revokeToken(actor, tokenId) {
      checkUi(actor);
      const t = tokenRow(tokenId);
      tx(() => {
        db.prepare('UPDATE token SET revoked_at = ? WHERE id = ?').run(ts(), t.id);
        log(actor, 'token.revoked', { detail: { name: t.name } });
      })();
      return { revoked: true };
    },

    // The live token for a secret, or null. Notes when it was last used (at most once a minute, to spare writes).
    authenticate(secret) {
      if (typeof secret !== 'string' || !secret.startsWith('ema_')) return null;
      const t = db.prepare('SELECT * FROM token WHERE hash = ? AND revoked_at IS NULL').get(hashSecret(secret));
      if (!t) return null;
      const at = ts();
      if (!t.last_used_at || Date.parse(at) - Date.parse(t.last_used_at) > 60000) {
        db.prepare('UPDATE token SET last_used_at = ? WHERE id = ?').run(at, t.id);
        t.last_used_at = at;
      }
      return tokenOut(t);
    },

    // A board created with a token scoped to a list of boards joins that list, so the client can use what it made.
    grantBoard(tokenId, boardId) {
      const t = tokenRow(tokenId);
      if (!t.boards) return;
      const list = JSON.parse(t.boards);
      if (!list.includes(Number(boardId))) {
        db.prepare('UPDATE token SET boards = ? WHERE id = ?').run(JSON.stringify([...list, Number(boardId)]), t.id);
      }
    },

    // ===== login =====
    // One login for the app (the default user's, for now), set on the first visit. Sessions are stored hashed, like
    // tokens; the browser holds the secret in a cookie. Throttling wrong guesses is the web layer's job.
    loginState() {
      const u = db.prepare('SELECT login FROM user WHERE id = ?').get(DEFAULT_USER);
      return { setUp: !!u?.login, login: u?.login ?? null };
    },

    // The first visit: sets the login and password, and starts a session. Refused once a login exists.
    setupLogin({ login, password } = {}, { agent } = {}) {
      if (api.loginState().setUp) throw invalid('the login is already set up: log in instead');
      const name = loginName(login);
      checkNewPassword(password, LOGIN_MIN, 'The password');
      db.prepare('UPDATE user SET login = ?, password_hash = ? WHERE id = ?').run(name, hashPassword(password), DEFAULT_USER);
      log({ client: 'ui', userId: DEFAULT_USER }, 'login.set-up', { detail: { login: name } });
      return startSession(DEFAULT_USER, agent);
    },

    // A session for a right login and password, or null.
    login({ login, password } = {}, { agent } = {}) {
      const u = typeof login === 'string' && login.trim()
        ? db.prepare('SELECT * FROM user WHERE login = ? COLLATE NOCASE AND disabled_at IS NULL').get(login.trim()) : null;
      if (!u?.password_hash || !checkPassword(password, u.password_hash)) return null;
      return startSession(u.id, agent);
    },

    // The session for a cookie's secret, or null. Pushes the expiry on (at most once a minute, to spare writes).
    session(secret) {
      if (typeof secret !== 'string' || !secret) return null;
      const s = db.prepare(`SELECT s.*, u.login, u.admin FROM session s JOIN user u ON u.id = s.user_id
        WHERE s.hash = ? AND u.disabled_at IS NULL`).get(hashSecret(secret));
      if (!s) return null;
      const at = now();
      if (Date.parse(s.expires_at) <= at.getTime()) { db.prepare('DELETE FROM session WHERE id = ?').run(s.id); return null; }
      if (at.getTime() - Date.parse(s.last_seen_at) > 60000) {
        db.prepare('UPDATE session SET last_seen_at = ?, expires_at = ? WHERE id = ?').run(at.toISOString(), expiry(at), s.id);
      }
      return { id: s.id, userId: s.user_id, login: s.login, admin: !!s.admin };
    },

    logout(secret) {
      if (typeof secret === 'string') db.prepare('DELETE FROM session WHERE hash = ?').run(hashSecret(secret));
    },

    // Whether this is the user's login password (asked again before changing it, deleting a board, or taking a copy of everything).
    checkLoginPassword(userId, password) {
      const u = db.prepare('SELECT password_hash FROM user WHERE id = ? AND disabled_at IS NULL').get(Number(userId));
      return !!u?.password_hash && checkPassword(password, u.password_hash);
    },

    // Changing the password ends every session of that user; the caller gets a new one.
    changePassword(userId, { current, password } = {}, { agent } = {}) {
      const u = db.prepare('SELECT * FROM user WHERE id = ?').get(Number(userId));
      if (!u?.password_hash || !checkPassword(current, u.password_hash)) throw invalid('the current password is wrong');
      checkNewPassword(password, LOGIN_MIN, 'The new password');
      return tx(() => {
        db.prepare('UPDATE user SET password_hash = ? WHERE id = ?').run(hashPassword(password), u.id);
        db.prepare('DELETE FROM session WHERE user_id = ?').run(u.id);
        log({ client: 'ui', userId: u.id }, 'login.password-changed');
        return startSession(u.id, agent);
      })();
    },

    // For the reset script (run on the server): forget the login, so the next visit sets it up again.
    resetLogin() {
      tx(() => {
        db.prepare('UPDATE user SET login = NULL, password_hash = NULL WHERE id = ?').run(DEFAULT_USER);
        db.prepare('DELETE FROM session WHERE user_id = ?').run(DEFAULT_USER);
        log({ client: 'ui', userId: DEFAULT_USER }, 'login.reset');
      })();
    },

    // Expired sessions, removed at start-up.
    sweepSessions() {
      return db.prepare('DELETE FROM session WHERE expires_at <= ?').run(ts()).changes;
    },

    // ===== board passwords =====
    // Inside the login: a board with a password needs it once per session (the web layer keeps the unlocks). Set and
    // cleared in the UI only; MCP tokens are scoped by board instead. Not part of the export.
    setBoardPassword(actor, boardId, password) {
      checkUi(actor, 'board passwords are');
      const b = boardRow(boardId);
      const clear = password == null || password === '';
      if (!clear) checkNewPassword(password, BOARD_PASSWORD_MIN, 'A board password');
      tx(() => {
        db.prepare('UPDATE board SET password_hash = ? WHERE id = ?').run(clear ? null : hashPassword(password), b.id);
        log(actor, clear ? 'board.password-cleared' : 'board.password-set', { boardId: b.id, detail: { name: b.name } });
      })();
      return boardOut(b.id);
    },

    checkBoardPassword(boardId, password) {
      const b = boardRow(boardId);
      return b.password_hash == null || checkPassword(password, b.password_hash);
    },

    // The boards that have a password (ids).
    lockedBoards() {
      return new Set(db.prepare('SELECT id FROM board WHERE password_hash IS NOT NULL').all().map((b) => b.id));
    },

    // For the clear script: by id or name.
    clearBoardPassword(key) {
      const k = String(key).trim();
      const hits = /^\d+$/.test(k) ? [q.board.get(Number(k))].filter(Boolean)
        : db.prepare('SELECT * FROM board WHERE name = ? COLLATE NOCASE').all(k);
      if (!hits.length) throw notFound(`no board ${key}`);
      if (hits.length > 1) throw invalid(`more than one board is called ${key}: use its id (${hits.map((b) => b.id).join(', ')})`);
      return api.setBoardPassword('ui', hits[0].id, null);
    },
  };
  return api;
}
