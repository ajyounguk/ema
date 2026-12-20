import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb, closeDb, loadMigrations } from '../src/db.js';
import { createCore } from '../src/core.js';
import { buildServer } from '../src/mcp.js';
import { legacy } from './legacy.js';

test('card size: a board setting, small by default, versioned and rolled back with the setup', () => {
  const db = openDb(':memory:');
  const core = createCore({ db });
  const b = core.createBoard('ui', { name: 'Films' });
  assert.equal(b.cardSize, 'small');
  assert.equal(core.createBoard('ui', { name: 'Posters', cardSize: 'large' }).cardSize, 'large');
  assert.throws(() => core.createBoard('ui', { name: 'x', cardSize: 'huge' }), /card size must be one of small, medium, large/);
  assert.throws(() => core.updateBoard('ui', b.id, { cardSize: 'XL' }), /card size/);
  assert.throws(() => db.prepare("UPDATE board SET card_size = 'xl' WHERE id = ?").run(b.id), /CHECK/, 'the database refuses it too');

  const v1 = core.getBoard('ui', b.id).configVersion;
  const m = core.updateBoard('ui', b.id, { cardSize: 'medium' });
  assert.equal(m.cardSize, 'medium');
  assert.equal(m.configVersion, v1 + 1);
  assert.deepEqual(core.listConfigVersions('ui', b.id)[0].change.changed, ['card size']);
  assert.equal(core.updateBoard('ui', b.id, { cardSize: 'medium' }).configVersion, v1 + 1, 'no change, no new version');
  assert.equal(core.rollbackConfig('ui', b.id, v1).cardSize, 'small');
  assert.equal(core.exportBoard('ui', b.id, { cards: false }).board.cardSize, 'small');

  // A snapshot from before card sizes existed rolls back to small.
  core.updateBoard('ui', b.id, { cardSize: 'large' });
  db.prepare("UPDATE board_config SET config = json_remove(config, '$.cardSize') WHERE board_id = ? AND version = ?").run(b.id, v1);
  assert.equal(core.rollbackConfig('ui', b.id, v1).cardSize, 'small');
  closeDb(db);
});

test('card size over MCP: get_board shows it, update_board sets it (config access)', async () => {
  const core = createCore({ db: openDb(':memory:') });
  const b = core.createBoard('ui', { name: 'Films' });
  const t = core.createToken('ui', { name: 'films', access: 'config', boards: [b.id] });
  const server = buildServer({ core, token: core.authenticate(t.secret), version: 'test' });
  const call = async (name, args) => {
    const tool = server._registeredTools[name];
    const r = await tool.handler(tool.inputSchema ? tool.inputSchema.parse(args) : args, {});
    return r.isError ? { error: r.content[0].text } : JSON.parse(r.content[0].text);
  };
  assert.equal((await call('get_board', { board: 'Films' })).cardSize, 'small');
  assert.equal((await call('update_board', { board: 'Films', card_size: 'large' })).cardSize, 'large');
  assert.equal(core.getBoard('ui', b.id).cardSize, 'large');
  assert.throws(() => server._registeredTools.update_board.inputSchema.parse({ board: 'Films', card_size: 'huge' }));
});

test('migration 006 keeps every board of a 0.5 database and makes them small', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ema-'));
  const file = path.join(dir, 'ema.db');
  let db = openDb(file, { migrations: loadMigrations().slice(0, 5) });
  const seed = legacy(db);
  const b = seed.board({ name: 'Films', fields: [{ name: 'Poster', type: 'image', onFace: true }] });
  seed.card(b, { title: 'Salt Road', fields: { Poster: 'https://images.example.com/p.jpg' } });
  const BOARD_COLS = 'id, name, purpose, rules, position, archived_at, created_at, updated_at, owner_id'; // as of 0.5
  const before = db.prepare(`SELECT ${BOARD_COLS} FROM board`).all();
  closeDb(db);
  db = openDb(file);
  const core = createCore({ db });
  assert.deepEqual(db.prepare(`SELECT ${BOARD_COLS}, card_size FROM board`).all(), before.map((x) => ({ ...x, card_size: 'small' })));
  assert.equal(core.listCards('ui', b.id).total, 1);
  assert.deepEqual(db.pragma('foreign_key_check'), []);
  closeDb(db);
  fs.rmSync(dir, { recursive: true, force: true });
});
