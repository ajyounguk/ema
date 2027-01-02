// The sort button in a stage's heading, and its menu: puts the stage's cards in order once, in the lane whose heading it is.
import { $, api, esc, toast, fail } from './util.js';
import { state } from './state.js';

const WAYS = { // [ascending, descending]
  text: ['A–Z', 'Z–A'], number: ['Lowest first', 'Highest first'], date: ['Earliest first', 'Latest first'],
};
// What cards can be sorted by (the core sorts by the same: sortCards in src/core/cards.js). `desc`: which way comes first.
const choices = (board) => [
  { by: 'title', name: 'Title', ways: WAYS.text },
  { by: 'added', name: 'Date added', ways: ['Oldest first', 'Newest first'], desc: true },
  ...board.fields.filter((f) => !f.retired && (WAYS[f.type] || (f.type === 'select' && f.options.length > 1)))
    .map((f) => ({ by: f.id, name: f.name, ways: WAYS[f.type] ?? [`${f.options[0]} first`, `${f.options.at(-1)} first`], select: f.type === 'select' })),
];
const inWords = (c, desc) => (c.select || c.ways === WAYS.text ? c.ways[+desc] : c.ways[+desc].toLowerCase());

let menu = null; // the open one: { el, stage, lane, top, left }
const button = (m) => $(`.qsort[data-stage="${m.stage}"][data-lane="${m.lane}"]`);

// Called each time the board is drawn. An open menu stays open over the new board, unless its stage has gone.
export function wireSort(board, reload) {
  board.addEventListener('click', (e) => {
    const b = e.target.closest('.qsort');
    if (!b) return;
    const same = menu?.stage === b.dataset.stage && menu?.lane === b.dataset.lane;
    closeSort();
    if (!same) open(b, reload);
  });
  board.closest('.main').onscroll = (e) => { // it stands by its button; a redraw puts the scroll position back
    if (menu && Math.hypot(e.target.scrollTop - menu.top, e.target.scrollLeft - menu.left) > 4) closeSort();
  };
  if (!menu) return;
  const b = button(menu);
  if (b) b.setAttribute('aria-expanded', 'true'); else closeSort();
}

export function closeSort({ focus = false } = {}) {
  if (!menu) return;
  const b = button(menu);
  menu.el.remove();
  menu = null;
  b?.setAttribute('aria-expanded', 'false');
  if (focus) b?.focus({ preventScroll: true });
}
addEventListener('pointerdown', (e) => { if (menu && !e.target.closest('.sortmenu, .qsort')) closeSort(); }, true);
addEventListener('keydown', (e) => {
  if (!menu || e.key !== 'Escape') return;
  e.stopPropagation();
  closeSort({ focus: true });
}, true);
addEventListener('hashchange', () => closeSort());
addEventListener('resize', () => closeSort());

function open(btn, reload) {
  const { board, cells } = state.view;
  const { stage, lane } = btn.dataset;
  const { name } = board.stages.find((s) => s.id === Number(stage));
  const total = cells.find((c) => c.stageId === Number(stage) && c.laneId === Number(lane))?.total ?? 0;
  const list = choices(board);
  const el = document.createElement('form');
  el.className = 'sortmenu';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', `Sort ${name}`);
  el.innerHTML = `<h4>Sort ${esc(name)}</h4><p>${total} cards, once. You can still drag them.</p>
    <label>Sort by<select class="select" name="by">${list.map((c, i) => `<option value="${i}">${esc(c.name)}</option>`).join('')}</select></label>
    <label>Order<select class="select" name="way"></select></label>
    <button class="btn primary">Sort</button>`;
  const { by, way } = el.elements;
  by.onchange = () => {
    const c = list[by.value];
    way.innerHTML = (c.desc ? [1, 0] : [0, 1]).map((d) => `<option value="${d}">${esc(c.ways[d])}</option>`).join('');
  };
  by.onchange();
  el.onsubmit = (e) => {
    e.preventDefault();
    const choice = list[by.value], desc = way.value === '1';
    closeSort({ focus: true });
    sort(board, { stage: Number(stage), lane: Number(lane) }, name, choice, desc, reload);
  };
  document.body.append(el);
  const at = btn.getBoundingClientRect(), gap = 8;
  el.style.left = `${Math.max(gap, Math.min(at.right - el.offsetWidth, innerWidth - el.offsetWidth - gap))}px`;
  el.style.top = `${Math.max(gap, Math.min(at.bottom + 4, innerHeight - el.offsetHeight - gap))}px`;
  const main = btn.closest('.main');
  menu = { el, stage, lane, top: main.scrollTop, left: main.scrollLeft };
  btn.setAttribute('aria-expanded', 'true');
  by.focus({ preventScroll: true });
}

async function sort(board, cell, name, choice, desc, reload) {
  try {
    const { changed, before } = await api('POST', `boards/${board.id}/sort`, { ...cell, by: choice.by, desc });
    if (!changed) return toast(`${name} is already in that order`);
    await reload();
    toast(`${name} sorted by ${choice.name}, ${inWords(choice, desc)}`, {
      action: 'Undo',
      run: async () => {
        try {
          await api('POST', `boards/${board.id}/order`, { ...cell, cards: before });
          if (state.route.page === 'board' && state.route.board === board.id) await reload();
          toast(`${name} is back in the order it was`);
        } catch (e) { fail(e); }
      },
    });
  } catch (e) { fail(e); }
}
