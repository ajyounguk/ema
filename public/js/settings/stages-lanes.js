// Stages and Lanes: the same list (rename, reorder, remove, add), with a card size, cards per row and a colour on stages.
import { $, api, esc, I, toast, fail, dialog } from '../util.js';
import { panel, grip, sortable, saver, swatch, COLOURS, SIZE_NAMES } from './parts.js';

const stageColours = (x) => `<span class="swatches" role="group" aria-label="Stage colour">${[0, ...COLOURS].map((c) => swatch({
  label: c ? `Colour ${c}` : 'Grey: no colour', on: (x.colour ?? 0) === c, attrs: `data-act="colour" data-c="${c}"`, kind: c ? '' : 'none', colour: c })).join('')}</span>`;

// A stage's card size: its own, or the board's. The headings above the rows name it and the board's; on a narrow screen
// there's no room for them, and each row says it instead.
const sizeTitle = (b) => `Card size <small>board: ${SIZE_NAMES[b.cardSize]}</small>`;
const stageSize = (x, b) => `<span class="stagesize"><span class="rowtitle">${sizeTitle(b)}</span><select class="select" data-act="size" aria-label="Card size in ${esc(x.name)}"><option value="">Same as board</option>${
  Object.entries(SIZE_NAMES).map(([v, t]) => `<option value="${v}"${x.cardSize === v ? ' selected' : ''}>${t}</option>`).join('')}</select></span>`;
const PER_ROW = [1, 2, 3, 4, 5];
const stagePerRow = (x) => `<span class="stagesize"><span class="rowtitle">Cards per row</span><select class="select" data-act="perrow" aria-label="Cards per row in ${esc(x.name)}">${
  PER_ROW.map((n) => `<option${x.cardsPerRow === n ? ' selected' : ''}>${n}</option>`).join('')}</select></span>`;
const stageTitles = (b) => `<div class="titles" aria-hidden="true"><span>Name</span><span>${sizeTitle(b)}</span><span>Cards per row</span><span>Colour</span></div>`;

export const renderStages = (main, ctx) => render(main, ctx, { kind: 'stages', one: 'stage', title: 'Stages', extra: (x, b) => stageSize(x, b) + stagePerRow(x) + stageColours(x), titles: stageTitles,
  hint: 'The steps a card moves through, left to right, such as To do, Doing, Done. Each stage is a column on the board. Pick a colour to make one stand out, and a card size if its cards should show more or less than the rest of the board. More cards per row puts them side by side and makes the stage wider: that many where there’s room, and always one on a phone.' });
export const renderLanes = (main, ctx) => render(main, ctx, { kind: 'lanes', one: 'lane', title: 'Lanes (optional)', extra: () => '',
  hint: ['Rows that group cards across the board, such as Urgent and Normal, or one per trip. A card usually stays in its lane while it moves through the stages.',
    'If you don’t need groups, keep a single lane and the board shows no rows.'] });

function render(main, { b, redraw }, { kind, one, title, hint, extra, titles }) {
  const items = b[kind];
  const last = items.length === 1;
  main.innerHTML = panel(title, hint, `${titles ? `<div class="titled">${titles(b)}` : ''}<ul class="items">${items.map((x, i) => `<li data-id="${x.id}">${grip(items.length)}
      <input class="input" value="${esc(x.name)}" maxlength="60" aria-label="${title.split(' ')[0].slice(0, -1)} name">
      ${extra(x, b)}
      <button class="iconbtn" data-act="up"${i === 0 ? ' disabled' : ''} aria-label="Move up">${I.up}</button>
      <button class="iconbtn" data-act="down"${i === items.length - 1 ? ' disabled' : ''} aria-label="Move down">${I.down}</button>
      <button class="iconbtn" data-act="remove" aria-label="Remove ${one}"${last ? ` disabled title="A board needs at least one ${one}"` : ''}>${I.trash}</button></li>`).join('')}</ul>${titles ? '</div>' : ''}
    <form class="addrow"><input class="input" name="name" placeholder="New ${one}" maxlength="60" required><button class="btn">${I.plus} Add ${one}</button></form>`, `data-kind="${kind}"`);

  const run = saver(redraw);
  const url = (id) => `boards/${b.id}/${kind}/${id}`;
  const list = $('.items', main);
  const item = (el) => items.find((x) => x.id === Number(el.closest('li').dataset.id));
  const place = (x, position) => run(() => api('PATCH', url(x.id), { position }));
  sortable(list, (li, to) => place(item(li), to));
  list.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('.input')) { e.preventDefault(); e.target.blur(); } });
  list.addEventListener('focusout', (e) => {
    if (!e.target.matches('.input')) return;
    const x = item(e.target), name = e.target.value.trim();
    if (!name) e.target.value = x.name;
    else if (name !== x.name) run(() => api('PATCH', url(x.id), { name }));
  });
  list.addEventListener('change', (e) => {
    const { act } = e.target.dataset;
    if (act === 'size') run(() => api('PATCH', url(item(e.target).id), { cardSize: e.target.value || null }));
    if (act === 'perrow') run(() => api('PATCH', url(item(e.target).id), { cardsPerRow: Number(e.target.value) }));
  });
  list.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const x = item(btn), i = items.indexOf(x);
    if (btn.dataset.act === 'colour') run(() => api('PATCH', url(x.id), { colour: Number(btn.dataset.c) || null }));
    if (btn.dataset.act === 'up') place(x, i - 1);
    if (btn.dataset.act === 'down') place(x, i + 1);
    if (btn.dataset.act === 'remove') remove(x, items.filter((y) => y !== x), url(x.id), run);
  });
  $('.addrow', main).onsubmit = (e) => {
    e.preventDefault();
    run(() => api('POST', `boards/${b.id}/${kind}`, { name: e.target.elements.name.value }));
  };
}

// One that holds cards asks where they should go.
async function remove(x, others, url, run) {
  try {
    await api('DELETE', url);
    toast(`${x.name} removed`);
    return run(async () => {});
  } catch (e) {
    if (!e.data?.cards) return fail(e);
    const v = await dialog({
      title: `Remove ${x.name}?`, ok: 'Move and remove', danger: true,
      text: `It holds ${e.data.cards} card${e.data.cards === 1 ? '' : 's'} (archived ones included). Where should they go?`,
      body: `<label>Move them to<select class="select" name="to">${others.map((o) => `<option value="${o.id}">${esc(o.name)}</option>`).join('')}</select></label>`,
    });
    if (v) run(() => api('DELETE', `${url}?moveTo=${v.to}`), `${x.name} removed`);
  }
}
