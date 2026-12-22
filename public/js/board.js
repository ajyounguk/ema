// The board view: stages, lanes and cards, live updates, the filters, "show more" and the view choices. A card's look: face.js.
import { $, api, esc, I, toast, fail, store, pointerDown } from './util.js';
import { state } from './state.js';
import { go } from './nav.js';
import { topBar, switcher, wireFrame } from './frame.js';
import { colour, stripeFor, cardHtml } from './face.js';
import { wireDrag } from './drag.js';
import { newCard, refreshCard, editingCard } from './card.js';
import { listen } from './live.js';

const app = $('#app');

let loads = 0;
// `live`: the page is keeping itself up to date, nobody asked.
export async function loadBoard(id = state.route.board, { live = false } = {}) {
  const mine = ++loads;
  const shown = Object.entries(state.extra).map(([key, n]) => `${key}:${n}`).join(); // keep "show more" as it was
  const view = await api('GET', `boards/${id}/view?shown=${shown}${live ? '&live=1' : ''}`);
  if (mine !== loads || state.route.page !== 'board' || state.route.board !== id) return; // a newer load, or another page, has taken over
  state.view = view;
  renderBoard();
  listen(id, heard);
}
const cellKey = (stage, lane) => `${stage}:${lane ?? ''}`;
// A card changed in its panel (card.js): redraw the board behind it.
addEventListener('ema:card-changed', () => { loadBoard().catch(() => {}); });

// ---------- live updates ----------
const SETTLE_MS = 150; // changes often come in bursts, and one made here reloads the board by itself
let latest = null; // the board's revision, as last heard; 0 or null: the server won't say, and loading the board shows why
let due = null;
function heard(rev) {
  latest = rev;
  due ??= setTimeout(catchUp, SETTLE_MS);
}
async function catchUp() {
  due = null;
  const id = state.view?.board.id;
  if (!id || id !== state.route.board || state.view.rev === latest) return;
  if (pointerDown()) return heard(latest); // a card being dragged, or a click under way: when it's done
  try {
    await loadBoard(id, { live: true });
    await refreshCard();
  } catch (e) {
    // The board is gone, or locked again: show that, unless it would throw away a card being edited.
    if ((e.status === 404 || e.status === 423) && !editingCard()) go(location.hash);
  }
}

function renderBoard() {
  const { board, cells } = state.view;
  state.lastBoard = board.id;
  const stripe = stripeFor(board);
  const stages = board.stages;
  // Every board has a lane; with only one, no lane header is shown and the board looks like a plain kanban.
  const single = board.lanes.length < 2;
  const lanes = board.lanes;
  const only = board.lanes.some((l) => l.id === state.lane[board.id]) ? state.lane[board.id] : null; // lane filter, this tab only
  const byKey = new Map(cells.map((c) => [cellKey(c.stageId, c.laneId), c]));
  const stageTotal = (stageId) => cells.filter((c) => c.stageId === stageId).reduce((n, c) => n + c.total, 0);
  const head = (stage, laneId, n) => `<div class="colhead${stage.finished ? ' finished' : ''}${stage.colour ? ' tinted' : ''}"${stage.colour ? ` style="--stage:var(--c${stage.colour})"` : ''}><span class="cname" title="${esc(stage.name)}">${esc(stage.name)}</span><span class="n">${n}</span>
    <button class="iconbtn qadd" data-stage="${stage.id}" data-lane="${laneId ?? ''}" data-at="top" title="Add a card to ${esc(stage.name)}" aria-label="Add a card to ${esc(stage.name)}">${I.plus}</button></div>`;

  const lanesHtml = lanes.map((lane, li) => {
    const laneId = lane.id;
    if (only && laneId !== only) return '';
    const cellsHtml = stages.map((stage) => {
      const cell = byKey.get(cellKey(stage.id, laneId)) ?? { cards: [], total: 0 };
      const left = cell.total - cell.cards.length;
      return `<div class="cell${stage.finished ? ' finished' : ''}${stage.colour ? ' tinted' : ''}"${stage.colour ? ` style="--stage:var(--c${stage.colour})"` : ''} data-stage="${stage.id}" data-lane="${laneId ?? ''}">
        ${cell.cards.map((c) => cardHtml(board, c, stripe)).join('')}
        ${!cell.total ? '<p class="nocards">No cards</p>' : ''}
        ${left > 0 ? `<button class="cellbtn more" data-stage="${stage.id}" data-lane="${laneId ?? ''}" data-offset="${cell.cards.length}">Show ${Math.min(25, left)} more (${left} left)</button>` : ''}
      </div>`;
    }).join('');
    if (single) return `<section class="lane"><div class="cells">${cellsHtml}</div></section>`;
    const laneTotal = cells.filter((c) => c.laneId === laneId).reduce((n, c) => n + c.total, 0);
    const counts = (colId) => byKey.get(cellKey(colId, laneId))?.total ?? 0;
    return `<section class="lane" data-lane="${laneId}" style="--lane:${colour(li)}"><div class="lanetop">
        <header class="lanehead"><span>${esc(lane.name)}</span><span class="n">${laneTotal}</span></header>
        <div class="colheads">${stages.map((c) => head(c, laneId, counts(c.id))).join('')}</div></div>
      <div class="cells">${cellsHtml}</div></section>`;
  }).join('');

  const tools = `
        ${board.lanes.length > 1 ? `<label class="tool lanepick" title="Show one lane or all ( [ and ] )"><span>Lane:</span><select class="lanejump"><option value="">All</option>${board.lanes.map((l) => `<option value="${l.id}"${l.id === only ? ' selected' : ''}>${esc(l.name)}</option>`).join('')}</select></label>` : ''}
        <div class="tool viewpick" role="group" aria-label="View" title="Cards, or one line per card (L), in this browser"><span>View:</span><span class="seg"><button data-view="cards" aria-pressed="false">Cards</button><button data-view="list" aria-pressed="false">List</button></span></div>
        <label class="tool filter"><span class="narrow">Filter:</span>${I.search}<input type="search" placeholder="Filter" aria-label="Filter cards"></label>
        ${board.locked ? `<button class="btn" id="lock" title="Lock this board in this browser now">${I.lock} Lock</button>` : ''}`;
  const top = topBar({ title: switcher(board.id, board.name), note: board.purpose, tools });
  const html = `<div class="board size-${board.cardSize}${single ? '' : ' has-lanes'}" data-id="${board.id}" style="--ncols:${stages.length}">
      ${single ? `<div class="colheads">${stages.map((c) => head(c, lanes[0].id, stageTotal(c.id))).join('')}</div>` : ''}
      ${lanesHtml}
    </div>`;

  const old = $('.board');
  if (old?.dataset.id !== String(board.id)) draw(top, html);
  else { // it's on screen already: keep the scroll position, and as much of the page as hasn't changed
    if (top === drawn.top && html === drawn.html) return;
    const { scrollTop, scrollLeft } = $('.main');
    if (top === drawn.top) swapBoard(old, html); else draw(top, html);
    $('.main').scrollTo({ top: scrollTop, left: scrollLeft });
  }
  drawn = { top, html };
}
let drawn = {}; // the last board drawn, as HTML
function draw(top, html) {
  app.innerHTML = `<div class="app">${top}<main class="main">${html}</main></div>`;
  wireFrame();
  wireTop();
  wireBoard();
}
// The board without its top bar, so a filter being typed or an open menu there is left alone. Cards that haven't changed
// stay the same elements (their pictures don't flicker), and the focus stays on the card or button that had it.
function swapBoard(old, html) {
  const at = old.contains(document.activeElement) ? document.activeElement : null;
  const focused = !at ? null : at.dataset.id ? `.card[data-id="${at.dataset.id}"]`
    : `.${at.classList.contains('more') ? 'more' : 'qadd'}[data-stage="${at.dataset.stage}"][data-lane="${at.dataset.lane}"]`;
  const cards = new Map([...old.querySelectorAll('.card')].map((c) => [c.dataset.id, c]));
  const t = document.createElement('template');
  t.innerHTML = html;
  const fresh = t.content.firstElementChild;
  for (const c of fresh.querySelectorAll('.card')) {
    const same = cards.get(c.dataset.id);
    if (!same) continue;
    same.hidden = false; // the filter is applied again below
    if (same.isEqualNode(c)) c.replaceWith(same);
  }
  old.replaceWith(fresh);
  wireBoard();
  if (focused) $(focused, fresh)?.focus({ preventScroll: true });
}

function applyFilter() {
  const q = state.filter.toLowerCase();
  document.querySelectorAll('.board .card').forEach((el) => { el.hidden = !!q && !el.textContent.toLowerCase().includes(q); });
  showHiding();
}

function wireTop() {
  const filter = $('.filter input');
  filter.value = state.filter;
  filter.oninput = () => { state.filter = filter.value; applyFilter(); };
  wireFold(() => { state.filter = ''; filter.value = ''; applyFilter(); });
  const jump = $('.lanejump');
  if (jump) jump.onchange = () => setLane(jump.value ? Number(jump.value) : null);
  document.querySelectorAll('.viewpick button').forEach((b) => { b.onclick = () => setList(b.dataset.view === 'list'); });
  const lock = $('#lock');
  if (lock) {
    lock.onclick = async () => {
      try { await api('POST', `boards/${state.view.board.id}/lock`); toast('Locked in this browser'); go(location.hash); } catch (e) { fail(e); }
    };
  }
}

function wireBoard() {
  const board = $('.board');
  showList(store.get(`ema-list-${state.view.board.id}`) === '1');
  applyFilter(); // before the scroll position is put back, so the height is right

  board.addEventListener('click', (e) => {
    const t = e.target.closest('button, .card');
    if (!t) return;
    if (t.classList.contains('card')) return go(`#/b/${state.view.board.id}/card/${t.dataset.id}`);
    const stage = Number(t.dataset.stage);
    const lane = t.dataset.lane ? Number(t.dataset.lane) : null;
    if (t.classList.contains('qadd')) { // a new card opens in the card panel, where every field can be filled in
      const cell = state.view.cells.find((c) => c.stageId === stage && (c.laneId ?? null) === lane);
      return newCard(state.view.board, { stage, lane, index: t.dataset.at === 'end' ? (cell?.total ?? 0) : 0 });
    }
    if (t.classList.contains('more')) {
      state.extra[cellKey(stage, lane)] = Number(t.dataset.offset) + 25;
      loadBoard().catch(fail);
    }
  });
  board.addEventListener('keydown', (e) => {
    const card = e.target.closest('.card');
    if (card && e.key === 'Enter') go(`#/b/${state.view.board.id}/card/${card.dataset.id}`);
  });

  wireDrag(board, () => loadBoard().catch(fail));
}

// ---------- the controls on a narrow screen: folded behind the sliders button (style.css) ----------
let unfolded = null; // the board whose controls are open; they stay open while it's redrawn
function wireFold(clearText) {
  const { id } = state.view.board;
  $('.top .fold').onclick = () => { unfolded = unfolded === id ? null : id; showHiding(); };
  $('.top .tools').insertAdjacentHTML('afterend', '<div class="hiding" hidden></div>');
  $('.top .hiding').onclick = (e) => {
    const what = e.target.closest('button')?.dataset.clear;
    if (what === 'lane') setLane(null);
    if (what === 'text') clearText();
  };
}
// What the lane and text filters hide has to be plain: the controls light up in the bar, and while they're folded away
// the button gets a dot and a line says what's showing, with a way to clear it.
function showHiding() {
  const { board } = state.view;
  const lane = board.lanes.find((l) => l.id === state.lane[board.id]);
  const text = state.filter.trim();
  const open = unfolded === board.id;
  const fold = $('.top .fold');
  fold.setAttribute('aria-expanded', String(open));
  fold.classList.toggle('on', !!(lane || text));
  $('.top .tools').classList.toggle('open', open);
  $('.top .lanepick')?.classList.toggle('on', !!lane);
  $('.top .filter').classList.toggle('on', !!text);
  const clear = (what, label) => `<button data-clear="${what}" title="Show all cards again"><span>${esc(label)}</span>${I.close}</button>`;
  const line = $('.top .hiding');
  line.hidden = open || !(lane || text);
  line.innerHTML = `Only showing${lane ? clear('lane', lane.name) : ''}${text ? clear('text', `“${text}”`) : ''}`;
}

// ---------- view choices kept in this browser: list (one line per card) or the board's card size; the lane filter (this tab) ----------
function showList(on) {
  $('.board').classList.toggle('list', on);
  document.querySelectorAll('.viewpick button').forEach((b) => b.setAttribute('aria-pressed', String((b.dataset.view === 'list') === on)));
}
function setList(on) {
  showList(on);
  store.set(`ema-list-${state.view.board.id}`, on ? '1' : '');
}
const toggleList = () => setList(!$('.board').classList.contains('list'));
function setLane(id) {
  state.lane[state.view.board.id] = id;
  renderBoard();
  $('.main')?.scrollTo({ top: 0 });
}
function stepLane(dir) { // [ and ] walk All → each lane
  const ids = [null, ...state.view.board.lanes.map((l) => l.id)];
  if (ids.length < 3) return;
  const i = Math.max(0, ids.indexOf(state.lane[state.view.board.id] ?? null));
  const next = ids[Math.min(ids.length - 1, Math.max(0, i + dir))];
  if (next !== (state.lane[state.view.board.id] ?? null)) setLane(next);
}
addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || state.route.page !== 'board' || !$('.board')) return;
  if (e.target.closest?.('input, textarea, select, [contenteditable]') || document.querySelector('.drawer, dialog[open]')) return;
  if (e.key === '[' || e.key === ']') { e.preventDefault(); stepLane(e.key === ']' ? 1 : -1); }
  else if (e.key === 'l' || e.key === 'L') toggleList();
});
