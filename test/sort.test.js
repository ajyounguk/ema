import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { createCore } from '../src/core.js';
import { serve } from './web.js';

function setup() {
  let clock = Date.parse('2026-12-18T10:00:00Z');
  const core = createCore({ db: openDb(':memory:'), now: () => new Date(clock) });
  const b = core.createBoard('ui', {
    name: 'Jobs', stages: ['To do', 'Done'], lanes: ['Home', 'Work'],
    fields: [
      { name: 'Due', type: 'date' }, { name: 'Cost', type: 'number' }, { name: 'Who', type: 'text' },
      { name: 'Size', type: 'select', options: ['Small', 'Medium', 'Large'] }, { name: 'Tags', type: 'multiselect', options: ['a'] },
    ],
  });
  const add = (title, fields = {}, lane = 'Home') => { clock += 1000; return core.createCard('ui', b.id, { title, lane, fields, index: 999 }); };
  const order = (lane = 'Home') => core.listCards('ui', b.id, { stage: 'To do', lane }).cards.map((c) => c.title).join(' ');
  const sort = (by, desc, lane = 'Home') => core.sortCards('ui', b.id, { stage: 'To do', lane, by, desc });
  return { core, b, add, order, sort };
}

test('sorting a stage: every kind of field, both ways, blanks last, equal ones as they were', () => {
  const { add, order, sort } = setup();
  add('b10', { Due: '2027-01-05', Cost: 5, Who: 'zoe', Size: 'Large' });
  add('B9', { Due: '2026-12-30', Cost: 20, Size: 'Small' });
  add('á1', { Cost: 0, Who: 'Ann', Size: 'Medium' });
  add('c1', { Who: 'bob', Size: 'Small' });
  const both = (by) => [false, true].map((desc) => { sort(by, desc); return order(); });
  assert.deepEqual(both('title'), ['á1 B9 b10 c1', 'c1 b10 B9 á1']);
  assert.deepEqual(both('added'), ['b10 B9 á1 c1', 'c1 á1 B9 b10']);
  assert.deepEqual(both('Due'), ['B9 b10 c1 á1', 'b10 B9 c1 á1']);
  assert.deepEqual(both('Cost'), ['á1 b10 B9 c1', 'B9 b10 á1 c1'], '0 is a value, not a blank');
  assert.deepEqual(both('Who'), ['á1 c1 b10 B9', 'b10 c1 á1 B9']);
  sort('title', false);
  assert.deepEqual(both('Size'), ['B9 c1 á1 b10', 'b10 á1 B9 c1'], 'in the order of the options');
});

test('sorting changes the order only: one lane, no versions, no history, no archived cards; open boards are told', () => {
  const { core, b, add, order, sort } = setup();
  const z = add('z');
  const gone = add('m');
  add('a');
  add('y', {}, 'Work');
  add('x', {}, 'Work');
  core.archiveCard('ui', gone.id);
  const history = core.getCard('ui', z.id).history.length, rev = core.boardRev(b.id);
  assert.equal(sort('title').changed, true);
  assert.equal(order(), 'a z');
  assert.equal(order('Work'), 'y x');
  const now = core.getCard('ui', z.id);
  assert.deepEqual([now.version, now.updatedAt, now.history.length], [z.version, z.updatedAt, history]);
  assert.ok(core.boardRev(b.id) > rev);
  const same = core.boardRev(b.id);
  assert.equal(sort('title').changed, false);
  assert.equal(core.boardRev(b.id), same, 'already in order: nothing to tell');
  add('b');
  core.createCard('ui', b.id, { title: 'new', lane: 'Home' });
  assert.equal(order(), 'new a z b', 'new cards still go where they did');
});

test('putting an order back: cards that left are skipped, new ones stay at the top', () => {
  const { core, b, add, order, sort } = setup();
  add('c');
  const gone = add('a');
  add('b');
  const { before } = sort('title');
  core.moveCard('ui', gone.id, { stage: 'Done' });
  core.createCard('ui', b.id, { title: 'new', lane: 'Home' });
  core.orderCards('ui', b.id, { stage: 'To do', lane: 'Home', cards: [...before, 12345] });
  assert.equal(order(), 'new c b');
  assert.throws(() => core.orderCards('ui', b.id, { stage: 'To do', lane: 'Home' }), /list of card ids/);
});

test('what cards can\'t be sorted by is refused', () => {
  const { core, b, sort } = setup();
  assert.throws(() => sort('Tags'), /can't be sorted by Tags/);
  assert.throws(() => sort('Nope'), /not on this board/);
  assert.throws(() => sort(undefined), /id or a name/);
  core.updateField('ui', b.id, 'Who', { retired: true });
  assert.throws(() => sort('Who'), /can't be sorted by Who/);
  assert.throws(() => core.sortCards('ui', b.id, { stage: 'Nope', by: 'title' }), /not on this board/);
});

test('sorting over REST, and not on a locked board', async () => {
  const { core, b, add, order } = setup();
  add('b');
  add('a');
  const web = await serve(core);
  try {
    const cell = { stage: b.stages[0].id, lane: b.lanes[0].id };
    const res = await web.call('POST', `/api/boards/${b.id}/sort`, { ...cell, by: 'title' });
    assert.equal(res.status, 200);
    assert.equal(order(), 'a b');
    await web.call('POST', `/api/boards/${b.id}/order`, { ...cell, cards: res.body.before });
    assert.equal(order(), 'b a');
    core.setBoardPassword('ui', b.id, 'sesame');
    assert.equal((await web.call('POST', `/api/boards/${b.id}/sort`, { ...cell, by: 'title' })).status, 423);
    assert.equal((await web.call('POST', `/api/boards/${b.id}/order`, { ...cell, cards: [] })).status, 423);
    assert.equal(order(), 'b a');
  } finally { web.close(); }
});
