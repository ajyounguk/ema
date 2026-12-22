import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { createCore } from '../src/core.js';

const core = createCore({ db: openDb(':memory:') });
const b = core.createBoard('ui', {
  name: 'Issues',
  stages: ['Backlog', 'Done'],
  fields: [
    { name: 'Priority', type: 'select', options: ['P1', 'P2', 'P3'] },
    { name: 'Kind', type: 'multiselect', options: ['bug', 'docs', 'speed'] },
    { name: 'Estimate', type: 'number' },
    { name: 'Due', type: 'date' },
    { name: 'Component', type: 'text' },
    { name: 'Report', type: 'link' },
    { name: 'Customer', type: 'checkbox' },
    { name: 'Steps', type: 'checklist' },
  ],
});
core.createCard('ui', b.id, { title: 'A', fields: { Priority: 'P1', Kind: ['bug', 'speed'], Estimate: 3, Due: '2026-12-31', Component: 'Billing 100%', Customer: true } });
core.createCard('ui', b.id, { title: 'B', stage: 'Done', fields: { Priority: 'P2', Kind: ['docs'], Estimate: 8, Due: '2027-01-01', Component: 'Search', Customer: false } });
core.createCard('ui', b.id, { title: 'C', fields: { Report: 'https://example.com/r/7', Steps: ['one'] } });
const find = (fields, more = {}) => core.listCards('ui', b.id, { fields, ...more }).cards.map((c) => c.title).sort().join('');

test('cards by field value: every type', () => {
  for (const [fields, expected] of [
    [{ Priority: 'P1' }, 'A'], [{ priority: ['P1', 'P2'] }, 'AB'], [{ Priority: null }, 'C'],
    [{ Kind: 'speed' }, 'A'], [{ Kind: ['bug', 'docs'] }, 'AB'], [{ Kind: null }, 'C'],
    [{ Estimate: 3 }, 'A'], [{ Estimate: '8' }, 'B'], [{ Estimate: { from: 3 } }, 'AB'], [{ Estimate: { from: 4, to: 8 } }, 'B'],
    [{ Due: '2026-12-31' }, 'A'], [{ Due: { to: '2026-12-31' } }, 'A'], [{ Due: { from: '2026-12-31' } }, 'AB'], [{ Due: null }, 'C'],
    [{ Component: 'bill' }, 'A'], [{ Component: '%' }, 'A'], [{ Component: '_' }, ''], [{ Report: 'example.com' }, 'C'],
    [{ Customer: true }, 'A'], [{ Customer: false }, 'BC'], [{ Steps: null }, 'AB'],
    [{ Priority: ['P1', 'P2'], Due: { from: '2027-01-01' } }, 'B'], [{ Priority: 'P1', Kind: 'docs' }, ''], [{}, 'ABC'],
  ]) assert.equal(find(fields), expected, JSON.stringify(fields));
});

test('it works with the other filters, and the total and pages follow it', () => {
  assert.equal(find({ Priority: ['P1', 'P2'] }, { stage: 'Done' }), 'B');
  const page = core.listCards('ui', b.id, { fields: { Priority: ['P1', 'P2'] }, limit: 1 });
  assert.deepEqual([page.total, page.cards.length], [2, 1]);
});

test('a filter that makes no sense is refused, saying why', () => {
  for (const [fields, why] of [
    [{ Nope: 1 }, /field Nope is not on this board/], [{ Priority: 'P9' }, /"P9" is not one of P1, P2, P3/], [{ Kind: [] }, /at least one option/],
    [{ Estimate: 'lots' }, /must be a number/], [{ Due: { before: '2027-01-01' } }, /"from".*"to"/], [{ Due: {} }, /range/], [{ Due: { to: '1 January' } }, /date like/],
    [{ Due: { to: null } }, /missing/], [{ Component: 5 }, /some text/], [{ Customer: 'yes' }, /true or false/], [{ Steps: 'one' }, /empty/],
  ]) assert.throws(() => find(fields), why, JSON.stringify(fields));
});
