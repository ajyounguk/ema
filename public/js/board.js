// The board view: stages, lanes and cards, the filters, "show more" and the view choices. A card's look: face.js.
import { $, api, esc, I, toast, fail, store } from './util.js';
import { state } from './state.js';
import { go } from './nav.js';
import { topBar, switcher, wireFrame } from './frame.js';
import { colour, stripeFor, cardHtml } from './face.js';
import { wireDrag } from './drag.js';
import { newCard } from './card.js';

const app = $('#app');

export async function loadBoard(id = state.route.board) {
  state.view = await api('GET', `boards/${id}/view`);
  for (const [key, cards] of Object.entries(state.extra)) { // keep "show more" pages that were open
    const cell = state.view.cells.find((c) => cellKey(c.stageId, c.laneId) === key);
    if (cell) cell.cards.push(...cards.filter((x) => !cell.cards.some((y) => y.id === x.id)));
  }
  renderBoard();
}
const cellKey = (stage, lane) => `${stage}:${lane ?? ''}`;
// A card changed in its panel (card.js): redraw the board behind it.
addEventListener('ema:card-changed', () => { loadBoard().catch(() => {}); });

function renderBoard() {
  const { board, cells } = state.view;
  state.lastBoard = board.id;
  const stripe = stripeFor(board);
  const stages = board.stages;
  // Every board has a lane; with only one, no lane header is shown and the board looks like a plain kanban.
  const single = board.lanes.length < 2;
  const lanes = board.lanes;
  const shown = board.lanes.some((l) => l.id === state.lane[board.id]) ? state.lane[board.id] : null; // lane filter, this tab only
  const byKey = new Map(cells.map((c) => [cellKey(c.stageId, c.laneId), c]));
  const list = store.get(`ema-list-${board.id}`) === '1';
  const stageTotal = (stageId) => cells.filter((c) => c.stageId === stageId).reduce((n, c) => n + c.total, 0);
  const head = (stage, laneId, n) => `<div class="colhead${stage.finished ? ' finished' : ''}${stage.colour ? ' tinted' : ''}"${stage.colour ? ` style="--stage:var(--c${stage.colour})"` : ''}><span class="cname" title="${esc(stage.name)}">${esc(stage.name)}</span><span class="n">${n}</span>
    <button class="iconbtn qadd" data-stage="${stage.id}" data-lane="${laneId ?? ''}" data-at="top" title="Add a card to ${esc(stage.name)}" aria-label="Add a card to ${esc(stage.name)}">${I.plus}</button></div>`;

  const lanesHtml = lanes.map((lane, li) => {
    const laneId = lane.id;
    if (shown && laneId !== shown) return '';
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

  // Redrawing the board that's already on screen (a card moved, saved or closed) keeps its scroll position.
  const was = $('.board')?.dataset.id === String(board.id) ? $('.main') : null;
  const scroll = { top: was?.scrollTop ?? 0, left: was?.scrollLeft ?? 0 };
  const tools = `
        ${board.lanes.length > 1 ? `<label class="tool lanepick" title="Show one lane or all ( [ and ] )"><span>Lane:</span><select class="lanejump"><option value="">All</option>${board.lanes.map((l) => `<option value="${l.id}"${l.id === shown ? ' selected' : ''}>${esc(l.name)}</option>`).join('')}</select></label>` : ''}
        <div class="tool viewpick" role="group" aria-label="View" title="Cards, or one line per card (L), in this browser"><span>View:</span><span class="seg"><button data-view="cards" aria-pressed="${!list}">Cards</button><button data-view="list" aria-pressed="${list}">List</button></span></div>
        <label class="tool filter"><span class="narrow">Filter:</span>${I.search}<input type="search" placeholder="Filter" aria-label="Filter cards" value="${esc(state.filter)}"></label>
        ${board.locked ? `<button class="btn" id="lock" title="Lock this board in this browser now">${I.lock} Lock</button>` : ''}`;
  app.innerHTML = `<div class="app">${topBar({ title: switcher(board.id, board.name), note: board.purpose, tools })}
    <main class="main"><div class="board size-${board.cardSize}${list ? ' list' : ''}${single ? '' : ' has-lanes'}" data-id="${board.id}" style="--ncols:${stages.length}">
      ${single ? `<div class="colheads">${stages.map((c) => head(c, lanes[0].id, stageTotal(c.id))).join('')}</div>` : ''}
      ${lanesHtml}
    </div></main></div>`;
  wireFrame();
  wireBoard(); // applies the text filter first, so the height is right
  $('.main').scrollTo(scroll);
}

function wireBoard() {
  const board = $('.board');
  const filter = $('.filter input');
  const applyFilter = () => {
    const q = state.filter.toLowerCase();
    board.querySelectorAll('.card').forEach((el) => { el.hidden = !!q && !el.textContent.toLowerCase().includes(q); });
    showHiding();
  };
  wireFold(() => { state.filter = ''; filter.value = ''; applyFilter(); });
  filter.oninput = () => { state.filter = filter.value; applyFilter(); };
  applyFilter();
  const jump = $('.lanejump');
  if (jump) jump.onchange = () => setLane(jump.value ? Number(jump.value) : null);
  document.querySelectorAll('.viewpick button').forEach((b) => { b.onclick = () => setList(b.dataset.view === 'list'); });
  const lock = $('#lock');
  if (lock) {
    lock.onclick = async () => {
      try { await api('POST', `boards/${state.view.board.id}/lock`); toast('Locked in this browser'); go(location.hash); } catch (e) { fail(e); }
    };
  }

  board.addEventListener('click', async (e) => {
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
      try {
        const page = await api('GET', `boards/${state.view.board.id}/cards?stage=${stage}&lane=${lane}&offset=${t.dataset.offset}&limit=25`);
        const key = cellKey(stage, lane);
        const cell = state.view.cells.find((c) => cellKey(c.stageId, c.laneId) === key);
        cell.cards.push(...page.cards);
        (state.extra[key] ??= []).push(...page.cards);
        renderBoard();
      } catch (err) { fail(err); }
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
function setList(on) {
  $('.board').classList.toggle('list', on);
  document.querySelectorAll('.viewpick button').forEach((b) => b.setAttribute('aria-pressed', String((b.dataset.view === 'list') === on)));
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
