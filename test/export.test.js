import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { openDb, closeDb, loadMigrations } from '../src/db.js';
import { createCore, EXPORT_VERSION } from '../src/core.js';
import { createApp, version } from '../src/app.js';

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
  let core = createCore({ db });
  const b = core.createBoard('ui', {
    name: 'Films',
    fields: [{ name: 'Kind', type: 'select', options: ['Film', 'TV'], onFace: true, required: true }, { name: 'Link', type: 'url' }, { name: 'Gone', type: 'text' }],
  });
  core.updateField('ui', b.id, 'Gone', { retired: true });
  const card = core.createCard('ui', b.id, { title: 'Salt Road', fields: { Kind: 'Film', Link: 'https://example.com/salt-road' } });
  const goneId = b.fields.find((f) => f.name === 'Gone').id;
  core.deleteField('ui', b.id, 'Gone', { confirm: true }); // the newest field id is now free, and must stay unused
  const FIELD_COLS = 'id, board_id, name, type, required, options, on_face, position, retired_at'; // as of 0.4 (later migrations add columns)
  const before = db.prepare(`SELECT ${FIELD_COLS} FROM field ORDER BY id`).all();
  const config = db.prepare('SELECT * FROM board_config ORDER BY version').all();
  closeDb(db);

  db = openDb(file);
  core = createCore({ db });
  assert.deepEqual(db.pragma('foreign_key_check'), []);
  assert.deepEqual(db.prepare(`SELECT ${FIELD_COLS} FROM field ORDER BY id`).all(), before);
  assert.deepEqual(db.prepare('SELECT * FROM board_config ORDER BY version').all(), config);
  assert.deepEqual(core.getCard('ui', card.id).fields, card.fields);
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
    columns: ['Suggested', { name: 'Watched', done: true }],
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
  core.createCard('ui', b.id, { title: 'Paper Moons', column: 'Watched', fields: { Kind: 'Film' } });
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
    columns: [{ name: 'Suggested' }, { name: 'Watched', done: true }],
    rows: [],
    fields: [
      { name: 'Kind', type: 'select', options: ['Film', 'TV'], required: true, onFace: true },
      { name: 'Poster', type: 'image', onFace: true },
      { name: 'Note (retired)', type: 'text', retired: true }, // a retired field keeps its place
      { name: 'Note', type: 'longtext' },
    ],
  });

  const full = core.exportBoard('ui', b.id);
  assert.deepEqual(full.cards.map((x) => [x.title, x.column, !!x.archived]), [
    ['Kestrel Point', 'Suggested', false], ['Salt Road', 'Suggested', false], ['Paper Moons', 'Watched', false], ['Old one', 'Suggested', true],
  ]);
  assert.deepEqual(full.counts, { cards: 3, archived: 1 });
  const salt = full.cards.find((x) => x.id === a.id);
  assert.deepEqual(salt.fields, { Kind: 'Film', Poster: POSTER, 'Note (retired)': 'an old note' });
  assert.equal(salt.externalId, 'tmdb-1');
  assert.equal('row' in salt, false, 'no rows on this board');
  const kp = full.cards.find((x) => x.id === c.id);
  assert.equal(kp.description, 'Coastal mystery');
  assert.deepEqual(kp.fields, { Kind: 'TV', Note: 'Two series' });
  assert.deepEqual(kp.comments.map((m) => [m.actor, m.body]), [['ui', 'Watched episode 1']]);
  assert.equal(full.cards.at(-1).archivedAt, '2026-12-19T12:00:00.000Z');
  assert.ok(full.cards.every((x) => x.version === undefined), 'card versions belong to the database, not the export');

  // Rows by name, cards in row order within a column.
  core.addRow('ui', b.id, { name: 'Us' });
  core.addRow('ui', b.id, { name: 'Kids', position: 0 });
  core.moveCard('ui', c.id, { row: 'Kids' });
  const rows = core.exportBoard('ui', b.id);
  assert.deepEqual(rows.board.rows, ['Kids', 'Us']);
  assert.deepEqual(rows.cards.filter((x) => !x.archived && x.column === 'Suggested').map((x) => [x.title, x.row]), [['Kestrel Point', 'Kids'], ['Salt Road', 'Us']]);
});

test('export over REST (a download) and MCP (read access, own boards only)', async () => {
  const core = createCore({ db: openDb(':memory:') });
  const { b } = filmsBoard(core);
  const other = core.createBoard('ui', { name: 'Tasks' });
  const server = createApp({ core }).listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    let res = await fetch(`${base}/api/boards/${b.id}/export`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-disposition'), /^attachment; filename="ema-films-tv-\d{4}-\d{2}-\d{2}\.json"$/);
    const body = await res.json();
    assert.deepEqual(Object.keys(body).slice(0, 3), ['format', 'formatVersion', 'emaVersion']);
    assert.equal(body.emaVersion, version);
    assert.equal(body.cards.length, 4);
    res = await fetch(`${base}/api/boards/${b.id}/export?cards=0`);
    assert.match(res.headers.get('content-disposition'), /-setup-/);
    assert.equal((await res.json()).cards, undefined);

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
    server.close();
  }
});
