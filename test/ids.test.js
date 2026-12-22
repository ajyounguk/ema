import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { createCore } from '../src/core.js';

test('ids are never reused: a deleted board or card does not hand its id (or its history) on', () => {
  const core = createCore({ db: openDb(':memory:') });
  const a = core.createBoard('ui', { name: 'A' });
  core.deleteBoard('ui', a.id, { confirm: true });
  const b = core.createBoard('ui', { name: 'B' });
  assert.notEqual(b.id, a.id);
  assert.equal(core.listSettingsChanges('ui', b.id).length, 1, "B's history is its own");

  const c1 = core.createCard('ui', b.id, { title: 'one' });
  core.deleteCard('ui', c1.id, { confirm: true });
  const c2 = core.createCard('ui', b.id, { title: 'two' });
  assert.notEqual(c2.id, c1.id);
  assert.deepEqual(core.getCard('ui', c2.id).history.map((x) => x.action), ['card.created']);

  const stage = b.stages.at(-1);
  core.removeStage('ui', b.id, stage.id);
  const added = core.addStage('ui', b.id, { name: 'Later' }).stages.at(-1);
  assert.notEqual(added.id, stage.id);
});
