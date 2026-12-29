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
  assert.throws(() => core.createToken('ci-agent', { name: 'x', access: 'read' }), (e) => e instanceof CoreError && /web UI/.test(e.message));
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
  const issues = core.createBoard('ui', {
    name: 'Issues', purpose: 'Bugs and features', rules: 'One card per issue key.',
    stages: ['Backlog', { name: 'Done', finished: true }],
    fields: [{ name: 'Priority', type: 'select', options: ['P1', 'P2'] }, { name: 'Estimate', type: 'number' }],
  });
  const secret = core.createBoard('ui', { name: 'Secret plans' });
  const t = core.createToken('ui', { name: 'ci-agent', access: 'write', boards: [issues.id] });
  const client = await connect(t.secret);

  const tools = (await client.listTools()).tools.map((x) => x.name);
  assert.ok(tools.includes('create_card') && tools.includes('get_board'));
  assert.ok(!tools.includes('create_board') && !tools.includes('add_stage'), 'no settings tools for a write token');

  assert.deepEqual((await call(client, 'list_boards')).map((b) => b.name), ['Issues']);
  const board = await call(client, 'get_board', { board: 'issues' });
  assert.equal(board.rules, 'One card per issue key.');
  assert.deepEqual(board.stages, [{ name: 'Backlog', cards: 0 }, { name: 'Done', finished: true, cards: 0 }]);
  assert.match((await call(client, 'get_board', { board: secret.id })).error, /not_found/);
  assert.match((await call(client, 'get_board', { board: 'Secret plans' })).error, /not_found/);

  const card = await call(client, 'create_card', { board: 'Issues', title: 'Login fails on mobile', fields: { priority: 'P1', Estimate: 3 }, client_card_id: 'WEB-1' });
  assert.deepEqual([card.stage, card.fields], ['Backlog', { Priority: 'P1', Estimate: 3 }]);
  const again = await call(client, 'create_card', { board: issues.id, title: 'Login fails on mobile', fields: { Estimate: 5 }, client_card_id: 'WEB-1', stage: 'Done' });
  assert.equal(again.id, card.id);
  assert.equal(again.upserted, true);
  assert.equal(again.stage, 'Done');
  assert.match((await call(client, 'update_card', { card: card.id, version: card.version, title: 'Stale' })).error, /conflict/);
  const moved = await call(client, 'move_card', { card: card.id, stage: 'backlog' });
  await call(client, 'comment_card', { card: card.id, body: 'Seen again in CI run 812' });
  const got = await call(client, 'get_card', { card: card.id });
  assert.equal(got.commentList[0].actor, 'ci-agent');
  assert.ok(got.version > moved.version - 1);
  assert.equal((await call(client, 'list_cards', { board: 'Issues', stage: 'Backlog' })).total, 1);
  assert.match((await call(client, 'list_cards', { board: 'Issues', fields: { Nope: 1 } })).error, /field Nope is not on this board/);
  assert.match((await call(client, 'delete_card', { card: card.id, confirm: false })).error ?? '', /confirm|Invalid|literal|expected/i);

  const other = core.createCard('ui', secret.id, { title: 'hidden' });
  assert.match((await call(client, 'get_card', { card: other.id })).error, /not_found/);
  assert.match((await call(client, 'archive_card', { card: other.id })).error, /not_found/);

  const history = await call(client, 'get_history', {});
  assert.ok(history.length && history.every((a) => a.boardId === issues.id), 'only its own boards');
  assert.ok(history.some((a) => a.actor === 'ci-agent' && a.action === 'card.moved'));
  await client.close();
});

test('mcp: a read token has read tools only; a settings token can build a board and keeps access to it', async () => {
  const reader = await connect(core.createToken('ui', { name: 'peek', access: 'read' }).secret);
  const tools = (await reader.listTools()).tools.map((x) => x.name);
  assert.deepEqual(tools.sort(), ['export_board', 'get_board', 'get_card', 'get_history', 'list_boards', 'list_cards']);
  await reader.close();

  const seed = core.createBoard('ui', { name: 'Seed' });
  const builder = await connect(core.createToken('ui', { name: 'builder', access: 'settings', boards: [seed.id] }).secret);
  const made = await call(builder, 'create_board', {
    name: 'Findings', purpose: 'Things to look at', stages: ['New', { name: 'Resolved', finished: true }],
    lanes: ['Warnings', 'Info'], fields: [{ name: 'Source', type: 'text', show_on: ['large', 'medium'] }],
  });
  assert.deepEqual(made.lanes, ['Warnings', 'Info']);
  assert.deepEqual(made.fields[0].showOn, ['medium', 'large']);
  await call(builder, 'add_stage', { board: 'Findings', name: 'Waiting', position: 1 });
  await call(builder, 'update_stage', { board: 'Findings', stage: 'waiting', name: 'Parked' });
  const card = await call(builder, 'create_card', { board: 'Findings', title: 'Disk warning', lane: 'Info', stage: 'Parked' });
  assert.match((await call(builder, 'remove_stage', { board: 'Findings', stage: 'Parked' })).error, /moveTo|cards/);
  const after = await call(builder, 'remove_stage', { board: 'Findings', stage: 'Parked', move_to: 'New' });
  assert.deepEqual(after.stages.map((c) => c.name), ['New', 'Resolved']);
  assert.equal((await call(builder, 'get_card', { card: card.id })).stage, 'New');
  await call(builder, 'update_field', { board: 'Findings', field: 'Source', retired: true });
  await call(builder, 'delete_field', { board: 'Findings', field: 'Source', confirm: true });
  const setup = (await call(builder, 'get_history', { board: 'Findings' })).filter((a) => a.action === 'board.settings');
  assert.ok(setup.length >= 5);
  assert.equal(setup[0].actor, 'builder');
  assert.deepEqual((await call(builder, 'list_boards')).map((b) => b.name).sort(), ['Findings', 'Seed']);
  await builder.close();
});

test('mcp: update_field renames a select option on the cards, and asks before dropping one in use', async () => {
  const b = core.createBoard('ui', { name: 'Shows', fields: [{ name: 'Service', type: 'select', options: ['Streamio', 'Flixbox'] }] });
  const t = core.createToken('ui', { name: 'shows-setup', access: 'settings', boards: [b.id] });
  const client = await connect(t.secret);
  const c = await call(client, 'create_card', { board: 'Shows', title: 'Made-up show', fields: { Service: 'Flixbox' } });
  await call(client, 'update_field', { board: 'Shows', field: 'Service', rename_options: { Flixbox: 'FlixBox+' } });
  assert.equal((await call(client, 'get_card', { card: c.id })).fields.Service, 'FlixBox+');
  assert.match((await call(client, 'update_field', { board: 'Shows', field: 'Service', options: ['Streamio'] })).error, /"FlixBox\+" is on 1 card/);
  await call(client, 'update_field', { board: 'Shows', field: 'Service', options: ['Streamio'], confirm: true });
  assert.equal((await call(client, 'get_card', { card: c.id })).fields.Service, undefined);
  await client.close();
});

test('mcp: a select field\'s chip colours: colour_mode and field_colour', async () => {
  const b = core.createBoard('ui', { name: 'Tinted', fields: [{ name: 'Genre', type: 'select', options: ['Drama', 'Comedy'] }] });
  const t = core.createToken('ui', { name: 'tinted-setup', access: 'settings', boards: [b.id] });
  const client = await connect(t.secret);
  const fieldOf = async (name) => (await call(client, 'get_board', { board: 'Tinted' })).fields.find((f) => f.name === name);
  assert.equal((await fieldOf('Genre')).fieldColour, 1);
  await call(client, 'update_field', { board: 'Tinted', field: 'Genre', colour_mode: 'field', field_colour: 4 });
  assert.deepEqual(await fieldOf('Genre'), { name: 'Genre', type: 'select', options: ['Drama', 'Comedy'], showOn: ['small', 'medium', 'large'], colourMode: 'field', fieldColour: 4 });
  await call(client, 'add_field', { board: 'Tinted', name: 'Where', type: 'multiselect', options: ['Streamio'], colour_mode: 'option' });
  assert.equal((await fieldOf('Where')).colourMode, 'option');
  assert.equal((await fieldOf('Where')).fieldColour, 1); // 1 is free again
  assert.match((await call(client, 'update_field', { board: 'Tinted', field: 'Genre', field_colour: 9 })).error, /9|too big|less than/i);
  await client.close();
});

test('mcp: a parameter a tool does not have, such as a name from before 0.14, is refused, not dropped', async () => {
  const b = core.createBoard('ui', { name: 'Strict', fields: [{ name: 'Note', type: 'text' }] });
  const client = await connect(core.createToken('ui', { name: 'old-names', access: 'settings', boards: [b.id] }).secret);
  const refused = async (tool, args, key) => {
    const r = await client.callTool({ name: tool, arguments: args }).catch((e) => ({ isError: true, content: [{ text: e.message }] }));
    assert.ok(r.isError, `${tool} with ${key} is refused`);
    assert.match(r.content[0].text, new RegExp(key), 'and the reply names it');
  };
  await refused('create_card', { board: 'Strict', title: 'A', external_id: 'x-1' }, 'external_id');
  await refused('update_stage', { board: 'Strict', stage: 'Done', done: true }, 'done');
  await refused('update_field', { board: 'Strict', field: 'Note', on_face: true }, 'on_face');
  await refused('update_field', { board: 'Strict', field: 'Note', on_card: true }, 'on_card');
  await refused('create_board', { name: 'Two', stages: ['Open', { name: 'Shut', done: true }] }, 'done');
  await refused('create_board', { name: 'Two', fields: [{ name: 'N', type: 'text', on_face: true }] }, 'on_face');
  assert.equal(core.boardView('ui', b.id).cells.reduce((n, c) => n + c.total, 0), 0, 'no card was made');
  const schema = (await client.listTools()).tools.find((x) => x.name === 'create_card').inputSchema;
  assert.ok(schema.properties.client_card_id && schema.additionalProperties === false);
  await client.close();
});

test('mcp: every board has a lane; a new board gets Main, a card always names its lane, the last lane stays', async () => {
  const t = core.createToken('ui', { name: 'lanes-setup', access: 'settings' });
  const client = await connect(t.secret);
  const b = await call(client, 'create_board', { name: 'One band' });
  assert.deepEqual(b.lanes, ['Main']);
  const c = await call(client, 'create_card', { board: 'One band', title: 'Made-up task' });
  assert.equal(c.lane, 'Main');
  assert.match((await call(client, 'remove_lane', { board: 'One band', lane: 'Main' })).error, /only lane/);
  await call(client, 'add_lane', { board: 'One band', name: 'Later' });
  assert.equal((await call(client, 'get_card', { card: c.id })).lane, 'Main', 'a new lane starts empty');
  assert.match((await call(client, 'list_cards', { board: 'One band', lane: 'none' })).error, /lane/i);
  await client.close();
});

test('mcp: a card can be named by the client\'s own id, within the boards the token sees', async () => {
  const [one, two, hidden] = ['Own ids 1', 'Own ids 2', 'Own ids 3'].map((name) => core.createBoard('ui', { name, stages: ['New', 'Closed'] }));
  const client = await connect(core.createToken('ui', { name: 'own-ids', access: 'write', boards: [one.id, two.id] }).secret);
  const a = await call(client, 'create_card', { board: one.name, title: 'Disk', client_card_id: 'disk-1' });
  core.createCard('ui', hidden.id, { title: 'Not theirs', clientCardId: 'disk-1' });
  core.createCard('ui', hidden.id, { title: 'Not theirs', clientCardId: 'secret-1' });

  assert.equal((await call(client, 'get_card', { card: 'disk-1' })).id, a.id, 'the hidden board does not make it ambiguous');
  assert.equal((await call(client, 'update_card', { card: 'disk-1', version: 1, title: 'Disk 1' })).title, 'Disk 1');
  assert.equal((await call(client, 'comment_card', { card: 'disk-1', body: 'Seen again' })).id, a.id);
  assert.equal((await call(client, 'move_card', { card: 'disk-1', stage: 'Closed' })).stage, 'Closed');
  assert.equal((await call(client, 'archive_card', { card: 'disk-1' })).archived, true);
  assert.equal((await call(client, 'restore_card', { card: 'disk-1' })).id, a.id);
  assert.match((await call(client, 'get_card', { card: 'secret-1' })).error, /not_found/);
  assert.match((await call(client, 'get_card', { card: String(a.id) })).error, /not_found/, 'text is never Ema\'s id');

  const b = await call(client, 'create_card', { board: two.name, title: 'Disk', client_card_id: 'disk-1' });
  assert.match((await call(client, 'archive_card', { card: 'disk-1' })).error, /more than one board/);
  assert.equal((await call(client, 'get_card', { card: 'disk-1', board: two.name })).id, b.id);
  assert.match((await call(client, 'get_card', { card: a.id, board: two.name })).error, /not_found/);
  assert.deepEqual(await call(client, 'delete_card', { card: 'disk-1', board: two.name, confirm: true }), { deleted: true });
  assert.equal((await call(client, 'get_card', { card: 'disk-1' })).id, a.id);
  await client.close();
});

test('mcp: a client\'s own id skips archived boards, unless the board is named', async () => {
  const [old, now, hidden] = ['Last year', 'This year', 'Not theirs'].map((name) => core.createBoard('ui', { name, stages: ['New', 'Closed'] }));
  const client = await connect(core.createToken('ui', { name: 'skips-archived', access: 'write', boards: [old.id, now.id] }).secret);
  const [a, b] = [old, now].map((x) => core.createCard('ui', x.id, { title: 'Disk', clientCardId: 'disk-2' }));
  const only = core.createCard('ui', old.id, { title: 'Fan', clientCardId: 'fan-2' });
  core.createCard('ui', hidden.id, { title: 'Secret', clientCardId: 'secret-2' });
  core.archiveBoard('ui', old.id);
  core.archiveBoard('ui', hidden.id);

  assert.equal((await call(client, 'move_card', { card: 'disk-2', stage: 'Closed' })).id, b.id, 'the copy on the archived board is left out');
  assert.equal((await call(client, 'get_card', { card: 'disk-2', board: 'Last year' })).id, a.id);
  const { error } = await call(client, 'get_card', { card: 'fan-2' });
  assert.match(error, /not_found/);
  assert.match(error, /archived/);
  assert.ok(error.includes(`"Last year" (id ${old.id})`), 'names the board');
  assert.equal((await call(client, 'get_card', { card: only.id })).id, only.id, 'Ema\'s own id is never ambiguous');
  const secret = (await call(client, 'get_card', { card: 'secret-2' })).error;
  assert.ok(/not_found/.test(secret) && !/archived|Not theirs/.test(secret), 'says nothing about a board the token does not see');

  await call(client, 'archive_card', { card: 'disk-2' });
  assert.equal((await call(client, 'restore_card', { card: 'disk-2' })).id, b.id, 'an archived card on an active board is still found');
  await client.close();
});
