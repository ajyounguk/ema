import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { openDb, closeDb, loadMigrations } from '../src/db.js';
import { createCore, EXPORT_VERSION } from '../src/core.js';
import { version } from '../src/app.js';
import { serve } from './web.js';
import { legacy } from './legacy.js';

const POSTER = 'https://images.example.com/posters/salt-road.jpg';

test('image fields hold a web address, like links', () => {
  const core = createCore({ db: openDb(':memory:') });
  const b = core.createBoard('ui', { name: 'Films', fields: [{ name: 'Poster', type: 'image', onFace: true }] });
  assert.equal(b.fields[0].type, 'image');
  const c = core.createCard('ui', b.id, { title: 'Salt Road', fields: { Poster: POSTER } });
  assert.equal(c.fields[b.fields[0].id], POSTER);
  assert.throws(() => core.createCard('ui', b.id, { title: 'x', fields: { Poster: 'not a link' } }), /web address/);
  assert.throws(() => core.createCard('ui', b.id, { title: 'x', fields: { Poster: 'data:image/png;base64,AAAA' } }), /http/);
  assert.throws(() => core.updateField('ui', b.id, 'Poster', { type: 'url' }), /can't change/);
});

test('migration 005 keeps every field, value and id of a 0.4 database, and still never reuses a field id', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ema-'));
  const file = path.join(dir, 'ema.db');
  let db = openDb(file, { migrations: loadMigrations().slice(0, 4) });
  const seed = legacy(db);
  const b = seed.board({
    name: 'Films',
    fields: [{ name: 'Kind', type: 'select', options: ['Film', 'TV'], onFace: true, required: true }, { name: 'Link', type: 'url' }, { name: 'Gone', type: 'text' }],
  });
  seed.retireField(b, 'Gone');
  const cardId = seed.card(b, { title: 'Salt Road', fields: { Kind: 'Film', Link: 'https://example.com/salt-road' } });
  const goneId = b.field.Gone;
  seed.deleteField(b, 'Gone'); // the newest field id is now free, and must stay unused
  const FIELD_COLS = 'id, board_id, name, type, required, options, on_face, position, retired_at'; // as of 0.4 (later migrations add columns)
  const before = db.prepare(`SELECT ${FIELD_COLS} FROM field ORDER BY id`).all();
  const config = db.prepare('SELECT board_id, version, actor, at FROM board_config ORDER BY version').all();
  const values = JSON.parse(db.prepare('SELECT fields FROM card WHERE id = ?').get(cardId).fields);
  closeDb(db);

  db = openDb(file);
  const core = createCore({ db });
  assert.deepEqual(db.pragma('foreign_key_check'), []);
  assert.deepEqual(db.prepare(`SELECT ${FIELD_COLS} FROM field ORDER BY id`).all(), before);
  assert.deepEqual(db.prepare('SELECT board_id, version, actor, at FROM board_config ORDER BY version').all(), config);
  assert.deepEqual(core.getCard('ui', cardId).fields, values);
  const after = core.addField('ui', b.id, { name: 'Poster', type: 'image', onFace: true });
  assert.ok(after.fields.find((f) => f.name === 'Poster').id > goneId, 'a deleted field id is not handed out again');
  assert.ok(db.prepare("SELECT sql FROM sqlite_master WHERE name = 'field_board'").get(), 'the index is back');
  core.rollbackConfig('ui', b.id, 1); // rollback still matches fields by id
  assert.equal(core.getBoard('ui', b.id).fields.find((f) => f.name === 'Poster').retired, true);
  closeDb(db);
  fs.rmSync(dir, { recursive: true, force: true });
});

function filmsBoard(core) {
  const b = core.createBoard('ui', {
    name: 'Films & TV',
    purpose: 'Things to watch',
    stages: ['Suggested', { name: 'Watched', done: true }],
    fields: [
      { name: 'Kind', type: 'select', options: ['Film', 'TV'], onFace: true, required: true },
      { name: 'Poster', type: 'image', onFace: true },
      { name: 'Note', type: 'text' },
    ],
  });
  core.updateField('ui', b.id, 'Note', { retired: true });
  core.addField('ui', b.id, { name: 'Note', type: 'longtext' }); // a live field with a retired one's name
  const a = core.createCard('ui', b.id, { title: 'Salt Road', fields: { Kind: 'Film', Poster: POSTER }, externalId: 'tmdb-1' });
  const c = core.createCard('ui', b.id, { title: 'Kestrel Point', fields: { Kind: 'TV', Note: 'Two series' }, description: 'Coastal mystery' });
  core.createCard('ui', b.id, { title: 'Paper Moons', stage: 'Watched', fields: { Kind: 'Film' } });
  const old = core.createCard('ui', b.id, { title: 'Old one', fields: { Kind: 'Film' } });
  core.archiveCard('ui', old.id);
  core.commentCard('ui', c.id, 'Watched episode 1');
  return { b, a, c };
}

test('export: the setup by name, and every card in board order with comments, archived ones flagged', () => {
  const db = openDb(':memory:');
  const core = createCore({ db, now: () => new Date('2026-12-19T12:00:00Z') });
  const { b, a, c } = filmsBoard(core);
  // A retired field's old value, written before it was retired, is kept apart from the live field of the same name.
  const retiredId = core.getBoard('ui', b.id).fields.find((f) => f.retired).id;
  db.prepare('UPDATE card SET fields = json_set(fields, ?, ?) WHERE id = ?').run(`$."${retiredId}"`, 'an old note', a.id);

  const setup = core.exportBoard('ui', b.id, { cards: false });
  assert.equal(setup.format, 'ema-board');
  assert.equal(setup.formatVersion, EXPORT_VERSION);
  assert.equal(setup.exportedAt, '2026-12-19T12:00:00.000Z');
  assert.equal(setup.cards, undefined);
  assert.deepEqual(setup.board, {
    name: 'Films & TV', purpose: 'Things to watch', rules: '', cardSize: 'small', archived: undefined,
    stages: [{ name: 'Suggested' }, { name: 'Watched', done: true }],
    lanes: [],
    fields: [
      { name: 'Kind', type: 'select', options: ['Film', 'TV'], required: true, onFace: true },
      { name: 'Poster', type: 'image', onFace: true },
      { name: 'Note (retired)', type: 'text', retired: true }, // a retired field keeps its place
      { name: 'Note', type: 'longtext' },
    ],
  });

  const full = core.exportBoard('ui', b.id);
  assert.deepEqual(full.cards.map((x) => [x.title, x.stage, !!x.archived]), [
    ['Kestrel Point', 'Suggested', false], ['Salt Road', 'Suggested', false], ['Paper Moons', 'Watched', false], ['Old one', 'Suggested', true],
  ]);
  assert.deepEqual(full.counts, { cards: 3, archived: 1 });
  const salt = full.cards.find((x) => x.id === a.id);
  assert.deepEqual(salt.fields, { Kind: 'Film', Poster: POSTER, 'Note (retired)': 'an old note' });
  assert.equal(salt.externalId, 'tmdb-1');
  assert.equal('lane' in salt, false, 'no lanes on this board');
  const kp = full.cards.find((x) => x.id === c.id);
  assert.equal(kp.description, 'Coastal mystery');
  assert.deepEqual(kp.fields, { Kind: 'TV', Note: 'Two series' });
  assert.deepEqual(kp.comments.map((m) => [m.actor, m.body]), [['ui', 'Watched episode 1']]);
  assert.equal(full.cards.at(-1).archivedAt, '2026-12-19T12:00:00.000Z');
  assert.ok(full.cards.every((x) => x.version === undefined), 'card versions belong to the database, not the export');

  // Lanes by name, cards in lane order within a stage.
  core.addLane('ui', b.id, { name: 'Us' });
  core.addLane('ui', b.id, { name: 'Kids', position: 0 });
  core.moveCard('ui', c.id, { lane: 'Kids' });
  const withLanes = core.exportBoard('ui', b.id);
  assert.deepEqual(withLanes.board.lanes, ['Kids', 'Us']);
  assert.deepEqual(withLanes.cards.filter((x) => !x.archived && x.stage === 'Suggested').map((x) => [x.title, x.lane]), [['Kestrel Point', 'Kids'], ['Salt Road', 'Us']]);
});

test('export over REST (a download) and MCP (read access, own boards only)', async () => {
  const core = createCore({ db: openDb(':memory:') });
  const { b } = filmsBoard(core);
  const other = core.createBoard('ui', { name: 'Tasks' });
  const web = await serve(core);
  const { base } = web;
  try {
    let res = await web.call('GET', `/api/boards/${b.id}/export`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-disposition'), /^attachment; filename="ema-films-tv-\d{4}-\d{2}-\d{2}\.json"$/);
    const body = res.body;
    assert.deepEqual(Object.keys(body).slice(0, 3), ['format', 'formatVersion', 'emaVersion']);
    assert.equal(body.emaVersion, version);
    assert.equal(body.cards.length, 4);
    res = await web.call('GET', `/api/boards/${b.id}/export?cards=0`);
    assert.match(res.headers.get('content-disposition'), /-setup-/);
    assert.equal(res.body.cards, undefined);

    const t = core.createToken('ui', { name: 'films-reader', access: 'read', boards: [b.id] });
    const client = new Client({ name: 'test', version: '1.0.0' });
    await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { authorization: `Bearer ${t.secret}` } } }));
    const tools = (await client.listTools()).tools;
    const exp = tools.find((x) => x.name === 'export_board');
    assert.ok(exp, 'a read token gets export_board');
    assert.equal(exp.annotations.readOnlyHint, true);
    const call = async (args) => { const r = await client.callTool({ name: 'export_board', arguments: args }); return r.isError ? { error: r.content[0].text } : JSON.parse(r.content[0].text); };
    const out = await call({ board: 'Films & TV' });
    assert.equal(out.formatVersion, EXPORT_VERSION);
    assert.equal(out.cards.length, 4);
    assert.equal((await call({ board: b.id, cards: false })).cards, undefined);
    assert.match((await call({ board: other.id })).error, /not_found/);
    await client.close();
  } finally {
    web.close();
  }
});
