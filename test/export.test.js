import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { openDb } from '../src/db.js';
import { createCore, EXPORT_VERSION } from '../src/core.js';
import { version } from '../src/app.js';
import { serve, LOGIN } from './web.js';

const PHOTO = 'https://images.example.com/trips/tram-28.jpg';

test('image fields hold a web address, like links', () => {
  const core = createCore({ db: openDb(':memory:') });
  const b = core.createBoard('ui', { name: 'Trips', fields: [{ name: 'Photo', type: 'image' }] });
  assert.equal(b.fields[0].type, 'image');
  const c = core.createCard('ui', b.id, { title: 'Tram 28 ride', fields: { Photo: PHOTO } });
  assert.equal(c.fields[b.fields[0].id], PHOTO);
  assert.throws(() => core.createCard('ui', b.id, { title: 'x', fields: { Photo: 'not a link' } }), /web address/);
  assert.throws(() => core.createCard('ui', b.id, { title: 'x', fields: { Photo: 'data:image/png;base64,AAAA' } }), /http/);
  assert.throws(() => core.updateField('ui', b.id, 'Photo', { type: 'link' }), /can't change/);
});

function tripsBoard(core) {
  const b = core.createBoard('ui', {
    name: 'Trips & days out',
    purpose: 'Trips and days out',
    stages: ['Ideas', { name: 'Done', finished: true }],
    fields: [
      { name: 'Type', type: 'select', options: ['Activity', 'Stay'], required: true },
      { name: 'Photo', type: 'image' },
      { name: 'Note', type: 'text' },
    ],
  });
  core.updateField('ui', b.id, 'Note', { retired: true });
  core.addField('ui', b.id, { name: 'Note', type: 'longtext' }); // a live field with a retired one's name
  const a = core.createCard('ui', b.id, { title: 'Tram 28 ride', fields: { Type: 'Activity', Photo: PHOTO }, clientCardId: 'lisbon-1' });
  const c = core.createCard('ui', b.id, { title: 'Guesthouse in Alfama', fields: { Type: 'Stay', Note: 'Two nights' }, description: 'Rooftop terrace' });
  core.createCard('ui', b.id, { title: 'Sintra day trip', stage: 'Done', fields: { Type: 'Activity' } });
  const old = core.createCard('ui', b.id, { title: 'Old one', fields: { Type: 'Activity' } });
  core.archiveCard('ui', old.id);
  core.commentCard('ui', c.id, 'Booked for March');
  return { b, a, c };
}

test('export: the setup by name, and every card in board order with comments, archived ones flagged', () => {
  const db = openDb(':memory:');
  const core = createCore({ db, now: () => new Date('2026-12-19T12:00:00Z') });
  const { b, a, c } = tripsBoard(core);
  // A retired field's old value, written before it was retired, is kept apart from the live field of the same name.
  const retiredId = core.getBoard('ui', b.id).fields.find((f) => f.retired).id;
  db.prepare('UPDATE card SET fields = json_set(fields, ?, ?) WHERE id = ?').run(`$."${retiredId}"`, 'an old note', a.id);

  const setup = core.exportBoard('ui', b.id, { cards: false });
  assert.equal(setup.format, 'ema-board');
  assert.equal(setup.formatVersion, EXPORT_VERSION);
  assert.equal(setup.exportedAt, '2026-12-19T12:00:00.000Z');
  assert.equal(setup.cards, undefined);
  assert.deepEqual(setup.board, {
    name: 'Trips & days out', purpose: 'Trips and days out', rules: '', cardSize: 'medium', archived: undefined,
    stages: [{ name: 'Ideas' }, { name: 'Done', finished: true }],
    lanes: ['Main'],
    fields: [
      { name: 'Type', type: 'select', options: ['Activity', 'Stay'], required: true, showOn: ['small', 'medium', 'large'], fieldColour: 1 },
      { name: 'Photo', type: 'image', showOn: ['medium', 'large'], pictureSize: 'medium' },
      { name: 'Note (retired)', type: 'text', showOn: ['medium', 'large'], retired: true }, // a retired field keeps its place
      { name: 'Note', type: 'longtext', showOn: ['medium', 'large'] },
    ],
  });

  const full = core.exportBoard('ui', b.id);
  assert.deepEqual(full.cards.map((x) => [x.title, x.stage, !!x.archived]), [
    ['Guesthouse in Alfama', 'Ideas', false], ['Tram 28 ride', 'Ideas', false], ['Sintra day trip', 'Done', false], ['Old one', 'Ideas', true],
  ]);
  assert.deepEqual(full.counts, { cards: 3, archived: 1 });
  const tram = full.cards.find((x) => x.id === a.id);
  assert.deepEqual(tram.fields, { Type: 'Activity', Photo: PHOTO, 'Note (retired)': 'an old note' });
  assert.equal(tram.clientCardId, 'lisbon-1');
  assert.equal(tram.lane, 'Main', 'every card has a lane');
  const kp = full.cards.find((x) => x.id === c.id);
  assert.equal(kp.description, 'Rooftop terrace');
  assert.deepEqual(kp.fields, { Type: 'Stay', Note: 'Two nights' });
  assert.deepEqual(kp.comments.map((m) => [m.actor, m.body]), [['ui', 'Booked for March']]);
  assert.equal(full.cards.at(-1).archivedAt, '2026-12-19T12:00:00.000Z');
  assert.ok(full.cards.every((x) => x.version === undefined), 'card versions belong to the database, not the export');

  // Lanes by name, cards in lane order within a stage.
  core.updateLane('ui', b.id, 'Main', { name: 'Us' });
  core.addLane('ui', b.id, { name: 'Kids', position: 0 });
  core.moveCard('ui', c.id, { lane: 'Kids' });
  const withLanes = core.exportBoard('ui', b.id);
  assert.deepEqual(withLanes.board.lanes, ['Kids', 'Us']);
  assert.deepEqual(withLanes.cards.filter((x) => !x.archived && x.stage === 'Ideas').map((x) => [x.title, x.lane]), [['Guesthouse in Alfama', 'Kids'], ['Tram 28 ride', 'Us']]);
});

test('exporting everything over REST: every board, locked and archived ones too, for the login password', async () => {
  const core = createCore({ db: openDb(':memory:') });
  const { b } = tripsBoard(core);
  const locked = core.createBoard('ui', { name: 'Presents' });
  core.createCard('ui', locked.id, { title: 'Made-up gift' });
  core.setBoardPassword('ui', locked.id, 'sleigh');
  core.archiveBoard('ui', core.createBoard('ui', { name: 'Old jobs' }).id);
  core.createToken('ui', { name: 'helper', access: 'read' });
  const web = await serve(core);
  try {
    assert.equal((await web.call('POST', '/api/export', {})).status, 403);
    assert.equal((await web.call('POST', '/api/export', { password: LOGIN.password }, { as: {} })).status, 401);
    const res = await web.call('POST', '/api/export', { password: LOGIN.password });
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-disposition'), /^attachment; filename="ema-export-\d{4}-\d{2}-\d{2}\.json"$/);
    assert.deepEqual(Object.keys(res.body), ['format', 'formatVersion', 'emaVersion', 'exportedAt', 'boards']);
    assert.equal(res.body.emaVersion, version);
    assert.deepEqual(res.body.boards.map((x) => [x.board.name, x.cards.length, x.board.archived]), [['Trips & days out', 4, undefined], ['Presents', 1, undefined], ['Old jobs', 0, true]]);
    const one = core.exportBoard('ui', b.id);
    assert.deepEqual(res.body.boards[0], JSON.parse(JSON.stringify({ board: one.board, cards: one.cards, counts: one.counts })));
    assert.doesNotMatch(JSON.stringify(res.body), /scrypt|password|helper/i, 'no passwords or tokens');
  } finally { web.close(); }
});

test('export over MCP (read access, own boards only)', async () => {
  const core = createCore({ db: openDb(':memory:') });
  const { b } = tripsBoard(core);
  const other = core.createBoard('ui', { name: 'Tasks' });
  const web = await serve(core);
  const { base } = web;
  try {
    const t = core.createToken('ui', { name: 'trips-reader', access: 'read', boards: [b.id] });
    const client = new Client({ name: 'test', version: '1.0.0' });
    await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { authorization: `Bearer ${t.secret}` } } }));
    const tools = (await client.listTools()).tools;
    const exp = tools.find((x) => x.name === 'export_board');
    assert.ok(exp, 'a read token gets export_board');
    assert.equal(exp.annotations.readOnlyHint, true);
    const call = async (args) => { const r = await client.callTool({ name: 'export_board', arguments: args }); return r.isError ? { error: r.content[0].text } : JSON.parse(r.content[0].text); };
    const out = await call({ board: 'Trips & days out' });
    assert.equal(out.formatVersion, EXPORT_VERSION);
    assert.equal(out.cards.length, 4);
    assert.equal((await call({ board: b.id, cards: false })).cards, undefined);
    assert.match((await call({ board: other.id })).error, /not_found/);
    await client.close();
  } finally {
    web.close();
  }
});
