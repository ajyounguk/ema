import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { openDb } from '../src/db.js';
import { createCore, CoreError } from '../src/core.js';
import { createApp } from '../src/app.js';

let server;
let base;
let core;

before(async () => {
  core = createCore({ db: openDb(':memory:') });
  server = createApp({ core }).listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

async function connect(secret) {
  const client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { authorization: `Bearer ${secret}` } } }));
  return client;
}
const call = async (client, name, args = {}) => {
  const r = await client.callTool({ name, arguments: args });
  const text = r.content[0].text;
  return r.isError ? { error: text } : JSON.parse(text);
};

test('tokens: managed by the UI only, secret shown once, stored hashed, revocable', () => {
  assert.throws(() => core.createToken('films', { name: 'x', access: 'read' }), (e) => e instanceof CoreError && /web UI/.test(e.message));
  assert.throws(() => core.createToken('ui', { name: 'ui', access: 'read' }), /not "ui"/);
  assert.throws(() => core.createToken('ui', { name: 'x', access: 'admin' }), /access must be/);
  assert.throws(() => core.createToken('ui', { name: 'x', access: 'read', boards: [999] }), /no board 999/);
  const t = core.createToken('ui', { name: 'Reader', access: 'read' });
  assert.equal(t.name, 'reader');
  assert.match(t.secret, /^ema_[A-Za-z0-9_-]{43}$/);
  assert.equal(t.hint, t.secret.slice(-4));
  assert.equal(core.listTokens('ui').find((x) => x.id === t.id).secret, undefined);
  assert.equal(core.authenticate(t.secret).name, 'reader');
  assert.equal(core.authenticate('ema_wrong'), null);
  assert.throws(() => core.createToken('ui', { name: 'reader', access: 'read' }), /already a token/);
  core.revokeToken('ui', t.id);
  assert.equal(core.authenticate(t.secret), null);
  assert.ok(core.createToken('ui', { name: 'reader', access: 'read' }).id, 'a revoked name can be used again');
});

test('mcp: no token, a bad token or GET are refused', async () => {
  assert.equal((await fetch(`${base}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status, 401);
  assert.equal((await fetch(`${base}/mcp`, { method: 'POST', headers: { authorization: 'Bearer ema_nope' } })).status, 401);
  assert.equal((await fetch(`${base}/mcp`)).status, 405);
  await assert.rejects(connect('ema_nope'));
});

test('mcp: a write token works its boards by name, signs its changes, and cannot see other boards', async () => {
  const films = core.createBoard('ui', {
    name: 'Films', purpose: 'To watch', rules: 'One card per title.',
    columns: ['Suggested', { name: 'Watched', done: true }],
    fields: [{ name: 'Kind', type: 'select', options: ['Film', 'TV'], onFace: true }, { name: 'Year', type: 'number' }],
  });
  const secret = core.createBoard('ui', { name: 'Secret plans' });
  const t = core.createToken('ui', { name: 'films', access: 'write', boards: [films.id] });
  const client = await connect(t.secret);

  const tools = (await client.listTools()).tools.map((x) => x.name);
  assert.ok(tools.includes('create_card') && tools.includes('get_board'));
  assert.ok(!tools.includes('create_board') && !tools.includes('add_column'), 'no config tools for a write token');

  assert.deepEqual((await call(client, 'list_boards')).map((b) => b.name), ['Films']);
  const board = await call(client, 'get_board', { board: 'films' });
  assert.equal(board.rules, 'One card per title.');
  assert.deepEqual(board.columns, [{ name: 'Suggested', cards: 0 }, { name: 'Watched', done: true, cards: 0 }]);
  assert.match((await call(client, 'get_board', { board: secret.id })).error, /not_found/);
  assert.match((await call(client, 'get_board', { board: 'Secret plans' })).error, /not_found/);

  const card = await call(client, 'create_card', { board: 'Films', title: 'Salt Road', fields: { kind: 'Film', Year: 2024 }, external_id: 'tt1' });
  assert.deepEqual([card.column, card.fields], ['Suggested', { Kind: 'Film', Year: 2024 }]);
  const again = await call(client, 'create_card', { board: films.id, title: 'Salt Road', fields: { Year: 2025 }, external_id: 'tt1', column: 'Watched' });
  assert.equal(again.id, card.id);
  assert.equal(again.upserted, true);
  assert.equal(again.column, 'Watched');
  assert.match((await call(client, 'update_card', { card: card.id, version: card.version, title: 'Stale' })).error, /conflict/);
  const moved = await call(client, 'move_card', { card: card.id, column: 'suggested' });
  await call(client, 'comment_card', { card: card.id, body: 'Recommended by a friend' });
  const got = await call(client, 'get_card', { card: card.id });
  assert.equal(got.commentList[0].actor, 'films');
  assert.ok(got.version > moved.version - 1);
  assert.equal((await call(client, 'list_cards', { board: 'Films', column: 'Suggested' })).total, 1);
  assert.match((await call(client, 'delete_card', { card: card.id, confirm: false })).error ?? '', /confirm|Invalid|literal|expected/i);

  const other = core.createCard('ui', secret.id, { title: 'hidden' });
  assert.match((await call(client, 'get_card', { card: other.id })).error, /not_found/);
  assert.match((await call(client, 'archive_card', { card: other.id })).error, /not_found/);

  const activity = await call(client, 'get_activity', {});
  assert.ok(activity.length && activity.every((a) => a.boardId === films.id), 'only its own boards');
  assert.ok(activity.some((a) => a.actor === 'films' && a.action === 'card.moved'));
  await client.close();
});

test('mcp: a read token has read tools only; a config token can build a board and keeps access to it', async () => {
  const reader = await connect(core.createToken('ui', { name: 'peek', access: 'read' }).secret);
  const tools = (await reader.listTools()).tools.map((x) => x.name);
  assert.deepEqual(tools.sort(), ['export_board', 'get_activity', 'get_board', 'get_card', 'list_boards', 'list_cards']);
  await reader.close();

  const seed = core.createBoard('ui', { name: 'Seed' });
  const builder = await connect(core.createToken('ui', { name: 'builder', access: 'config', boards: [seed.id] }).secret);
  const made = await call(builder, 'create_board', {
    name: 'Findings', purpose: 'Things to look at', columns: ['New', { name: 'Resolved', done: true }],
    rows: ['Warnings', 'Info'], fields: [{ name: 'Source', type: 'text', on_face: true }],
  });
  assert.deepEqual(made.rows, ['Warnings', 'Info']);
  assert.equal(made.fields[0].onFace, true);
  await call(builder, 'add_column', { board: 'Findings', name: 'Waiting', position: 1 });
  await call(builder, 'update_column', { board: 'Findings', column: 'waiting', name: 'Parked' });
  const card = await call(builder, 'create_card', { board: 'Findings', title: 'Disk warning', row: 'Info', column: 'Parked' });
  assert.match((await call(builder, 'remove_column', { board: 'Findings', column: 'Parked' })).error, /moveTo|cards/);
  const after = await call(builder, 'remove_column', { board: 'Findings', column: 'Parked', move_to: 'New' });
  assert.deepEqual(after.columns.map((c) => c.name), ['New', 'Resolved']);
  assert.equal((await call(builder, 'get_card', { card: card.id })).column, 'New');
  await call(builder, 'update_field', { board: 'Findings', field: 'Source', retired: true });
  await call(builder, 'delete_field', { board: 'Findings', field: 'Source', confirm: true });
  const history = await call(builder, 'get_board_history', { board: 'Findings' });
  assert.ok(history.length >= 5);
  assert.equal(history[0].actor, 'builder');
  assert.deepEqual((await call(builder, 'list_boards')).map((b) => b.name).sort(), ['Findings', 'Seed']);
  await builder.close();
});

test('mcp: update_field renames a select option on the cards, and asks before dropping one in use', async () => {
  const b = core.createBoard('ui', { name: 'Shows', fields: [{ name: 'Service', type: 'select', options: ['Streamio', 'Flixbox'] }] });
  const t = core.createToken('ui', { name: 'shows-setup', access: 'config', boards: [b.id] });
  const client = await connect(t.secret);
  const c = await call(client, 'create_card', { board: 'Shows', title: 'Made-up show', fields: { Service: 'Flixbox' } });
  await call(client, 'update_field', { board: 'Shows', field: 'Service', rename_options: { Flixbox: 'FlixBox+' } });
  assert.equal((await call(client, 'get_card', { card: c.id })).fields.Service, 'FlixBox+');
  assert.match((await call(client, 'update_field', { board: 'Shows', field: 'Service', options: ['Streamio'] })).error, /"FlixBox\+" is on 1 card/);
  await call(client, 'update_field', { board: 'Shows', field: 'Service', options: ['Streamio'], confirm: true });
  assert.equal((await call(client, 'get_card', { card: c.id })).fields.Service, undefined);
  await client.close();
});
