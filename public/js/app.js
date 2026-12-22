// Ema web UI: routing, the board header and the board view. Card panel: card.js. Settings and archive pages: pages.js.
// Login, board unlock and the app settings page: auth.js.
import { api, esc, I, day, toast, fail, dialog } from './util.js';
import { openCard, closeCard, newCard } from './card.js';
import { renderSettings, renderArchive, renderArchivedBoards } from './pages.js';
import { renderLogin, renderUnlock, renderAppSettings } from './auth.js';

const $ = (s, el = document) => el.querySelector(s);
const app = $('#app');
export const state = { auth: null, boards: [], view: null, route: {}, filter: '', lane: {}, lastBoard: null, extra: {} };

// ---------- theme ----------
const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } } };
document.documentElement.dataset.theme = store.get('ema-theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');

// ---------- routes: #/b/3, #/b/3/card/7, #/b/3/settings, #/b/3/archive, #/archived, #/settings (app: account, tokens) ----------
function parse() {
  const p = location.hash.replace(/^#\/?/, '').split('/');
  if (p[0] === 'archived') return { page: 'archived' };
  if (p[0] === 'settings' || p[0] === 'tokens') return { page: 'app-settings' };
  if (p[0] === 'b' && /^\d+$/.test(p[1])) {
    const r = { page: 'board', board: Number(p[1]) };
    if (p[2] === 'card' && /^\d+$/.test(p[3])) r.card = Number(p[3]);
    if (p[2] === 'settings' || p[2] === 'archive') r.page = p[2];
    return r;
  }
  return { page: 'home' };
}
export const go = (hash) => { if (location.hash !== hash) location.hash = hash; else route(); };
export const boardHash = (id) => `#/b/${id}`;

let lastKey = '';
async function route() {
  const r = parse();
  state.route = r;
  try {
    if (!state.auth?.loggedIn) {
      state.auth = await api('GET', 'auth');
      if (!state.auth.loggedIn) {
        closeCard();
        await renderLogin(app, state.auth);
        state.auth = await api('GET', 'auth');
        lastKey = '';
        return route();
      }
    }
    state.boards = await api('GET', 'boards');
    if (r.page === 'home') {
      const last = Number(store.get('ema-board'));
      const pick = state.boards.find((b) => b.id === last) ?? state.boards[0];
      if (pick) return go(boardHash(pick.id));
      return renderEmpty();
    }
    if (r.page === 'archived') return renderArchivedBoards(shell('Archived boards'));
    if (r.page === 'app-settings') {
      closeCard(); state.view = null; lastKey = '';
      const last = state.boards.find((b) => b.id === state.lastBoard); // a way back to the board settings you came from
      return renderAppSettings(shell('Settings', null, { links: last ? `<a class="btn" href="#/b/${last.id}/settings">Board settings: ${esc(last.name)}</a>` : '' }), state.auth);
    }
    store.set('ema-board', String(r.board));
    const listed = state.boards.find((b) => b.id === r.board);
    if (listed?.locked && !listed.unlocked) return unlockFirst(listed);
    const key = `${r.page}:${r.board}`;
    if (r.page === 'board' && key === lastKey && state.view && r.card) return openCard(r.card); // keep the board, just open the card
    if (key !== lastKey) state.extra = {};
    lastKey = key;
    if (r.page !== 'board') { closeCard(); state.view = null; }
    if (r.page === 'settings') return renderSettings(r.board);
    if (r.page === 'archive') return renderArchive(r.board);
    await loadBoard(r.board);
    if (r.card) openCard(r.card); else closeCard();
  } catch (e) {
    if (e.status === 401) return; // logged out: the login page takes over
    if (e.status === 423) return unlockFirst(state.boards.find((b) => b.id === e.data.boardId) ?? { id: e.data.boardId, name: 'This board' });
    if (e.status === 404) { toast('That board or card no longer exists'); store.set('ema-board', ''); return go('#/'); }
    fail(e);
  }
}
addEventListener('hashchange', route);
// The session is gone (logged out, password changed elsewhere, expired): back to the login page.
addEventListener('ema:logged-out', () => { state.auth = null; state.view = null; lastKey = ''; closeCard(); route(); });

// A board with a password that this browser hasn't unlocked: ask, then carry on to where we were going.
async function unlockFirst(board) {
  closeCard();
  state.view = null;
  lastKey = '';
  await renderUnlock(shell(board.name), board);
  route();
}

// ---------- frame ----------
function topBar() {
  return `<header class="top">
    <a class="brand" href="#/"><span class="mark" aria-hidden="true"></span>Ema<span class="stage"
      title="Alpha: everything is subject to change, and upgrades won't be backwards compatible until the beta">alpha</span></a>
    <a class="toplink" href="#/settings" title="Your account and MCP tokens">${I.user}<span class="label">${esc(state.auth?.login ?? 'Account')}</span></a>
    <button class="toplink" id="theme" title="Light / dark">${I.moon}<span class="label">Light / dark</span></button>
    ${settingsLink()}
  </header>`;
}
// The one settings cog: a board's settings on a board, the app's elsewhere (until settings get their own menu).
function settingsLink() {
  const id = state.route?.board;
  const [href, what] = id ? [`#/b/${id}/settings`, 'Board settings'] : ['#/settings', 'Settings: your account and MCP tokens'];
  return `<a class="toplink" href="${href}" title="${what}" aria-label="${what}">${I.gear}</a>`;
}
// The page frame for non-board pages: top bar, a title row, and an empty main area returned to the caller.
export function shell(title, boardId, { links = '' } = {}) {
  app.innerHTML = `<div class="app">${topBar()}
    <div class="bhead"><div class="btitle">${switcher(boardId, title)}</div>
      ${boardId || links ? `<div class="bactions">${links}${boardId ? `<a class="btn" href="${boardHash(boardId)}">Back to the board</a>` : ''}</div>` : ''}</div>
    <main class="main"></main></div>`;
  wireFrame();
  return $('.main');
}
function switcher(activeId, label) {
  const items = state.boards.map((b) => `<li><a href="${boardHash(b.id)}" class="${b.id === activeId ? 'active' : ''}">
    <span>${esc(b.name)}</span><span class="n">${b.locked ? `<span title="Has a password${b.unlocked ? '; unlocked here' : ''}">${I.lock}</span>` : ''}${b.cards ?? ''}</span></a></li>`).join('');
  return `<div class="bswitch"><h1><button class="bsbtn" aria-haspopup="true" aria-expanded="false" title="Switch board">${esc(label)}${I.caret}</button></h1>
    <ul class="menu" hidden>${items || '<li><span class="dim small" style="padding:7px 10px;display:block">No boards yet</span></li>'}
      <li class="sep"><button data-act="new-board">${I.plus}<span>New board</span></button></li>
      <li><a href="#/archived">${I.box}<span>Archived boards</span></a></li></ul></div>`;
}
function wireFrame() {
  $('#theme').onclick = () => {
    const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = t;
    store.set('ema-theme', t);
  };
  const btn = $('.bsbtn');
  const menu = $('.bswitch .menu');
  if (btn) {
    const set = (o) => { menu.hidden = !o; btn.setAttribute('aria-expanded', String(o)); };
    btn.onclick = (e) => { e.stopPropagation(); set(menu.hidden); };
    document.onclick = (e) => { if (!menu.contains(e.target)) set(false); };
    menu.onclick = (e) => { if (e.target.closest('a')) set(false); };
    $('[data-act=new-board]', menu).onclick = () => { set(false); newBoard(); };
  }
}
function renderEmpty() {
  app.innerHTML = `<div class="app">${topBar()}<div></div><main class="main"><div class="empty-state">
    <h2>No boards yet</h2><p>A board holds one kind of ticket: places for a trip, bugs to fix, jobs around the house.</p>
    <button class="btn primary" id="first">${I.plus} New board</button></div></main></div>`;
  wireFrame();
  $('#first').onclick = newBoard;
}

export async function newBoard() {
  const v = await dialog({
    title: 'New board', ok: 'Create',
    body: `<label>Name<input class="input" name="name" required maxlength="80"></label>
      <label>Purpose <span class="muted">(one line: what it's for)</span><input class="input" name="purpose" maxlength="500"></label>
      <label>Stages <span class="muted">(the states a card moves through, left to right; one per line)</span><textarea class="textarea" name="stages" rows="3">To do\nDoing\nDone</textarea></label>
      <label>Lanes <span class="muted">(optional groups or kinds of card, across the board, one per line; none = one lane, a plain board)</span><textarea class="textarea" name="lanes" rows="2"></textarea></label>`,
  });
  if (!v) return;
  const lines = (s) => s.split('\n').map((x) => x.trim()).filter(Boolean);
  try {
    const stages = lines(v.stages);
    const b = await api('POST', 'boards', {
      name: v.name, purpose: v.purpose, lanes: lines(v.lanes),
      stages: stages.map((name, i) => ({ name, done: i === stages.length - 1 && stages.length > 1 && /^done$/i.test(name) })),
    });
    go(boardHash(b.id));
  } catch (e) { fail(e); }
}

// ---------- board view ----------
export async function loadBoard(id = state.route.board) {
  state.view = await api('GET', `boards/${id}/view`);
  for (const [key, cards] of Object.entries(state.extra)) { // keep "show more" pages that were open
    const cell = state.view.cells.find((c) => cellKey(c.stageId, c.laneId) === key);
    if (cell) cell.cards.push(...cards.filter((x) => !cell.cards.some((y) => y.id === x.id)));
  }
  renderBoard();
}
const cellKey = (stage, lane) => `${stage}:${lane ?? ''}`;
const COLOURS = 7;
const colour = (i) => `var(--c${(i % COLOURS) + 1})`;

function stripeFor(board) {
  if (board.lanes.length > 1) return { lane: (laneId) => colour(board.lanes.findIndex((l) => l.id === laneId)) };
  const f = board.fields.find((x) => x.onFace && !x.retired && x.type === 'select');
  // The lead select follows its colour mode: the field's colour, a colour per option, or none (a plain stripe and label).
  const of = (v) => (f.colourMode === 'field' ? colour((f.fieldColour ?? 1) - 1) : f.colourMode === 'option' ? colour(f.options.indexOf(v)) : null);
  return f ? { field: f, of: (card) => (card.fields[f.id] != null ? of(card.fields[f.id]) : null) } : {};
}

// The card's thumbnail: the first image field on the card face that has a value. The browser loads it straight from
// its address (Ema stores no files), without sending a referrer.
const thumbField = (board, card) => board.fields.find((f) => f.type === 'image' && f.onFace && !f.retired && card.fields[f.id] != null);
export const imgHtml = (src, cls) => `<img class="${cls}" src="${esc(src)}" alt="" loading="lazy" referrerpolicy="no-referrer" draggable="false">`;

// An option chip: tinted with the field's one colour, or its option's colour by its place in the list, or grey.
export function chip(f, v) {
  const i = f.colourMode === 'field' ? (f.fieldColour ?? 1) - 1 : f.colourMode === 'option' ? f.options.indexOf(v) : -1;
  return i < 0 ? `<span class="chip">${esc(v)}</span>` : `<span class="chip tint" style="--chip:${colour(i)}">${esc(v)}</span>`;
}

function faceHtml(board, card, stripe) {
  return board.fields.filter((f) => f.onFace && !f.retired && f.type !== 'image' && f.type !== 'longtext' && card.fields[f.id] != null).map((f) => {
    const v = card.fields[f.id];
    switch (f.type) {
      case 'select': return stripe.field?.id === f.id ? `<span class="chip lead">${esc(v)}</span>` : chip(f, v);
      case 'multiselect': return v.map((x) => chip(f, x)).join('');
      case 'number': return `<span class="meta">${esc(f.name)} <b>${esc(v)}</b></span>`;
      case 'date': return `<span class="meta">${esc(f.name)} <b>${day(v)}</b></span>`;
      case 'checkbox': return v ? `<span class="meta">✓ ${esc(f.name)}</span>` : '';
      case 'checklist': { const n = v.filter((x) => x.done).length; return `<span class="meta${n === v.length ? ' alldone' : ''}" title="${esc(f.name)}">☑ <b>${n}/${v.length}</b></span>`; }
      case 'url': { let host = v; try { host = new URL(v).hostname; } catch { /* keep */ } return `<span class="meta">${I.link} ${esc(host)}</span>`; }
      default: return `<span class="meta">${esc(String(v).length > 60 ? `${String(v).slice(0, 60)}…` : v)}</span>`;
    }
  }).join('');
}

// Long text on the card face: a paragraph under the chips, Markdown dropped, cut to a few lines by the card size (CSS);
// the whole text shows on hover.
export const plainText = (src) => String(src ?? '')
  .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
  .replace(/^\s{0,3}(#{1,6}\s+|>\s?|[-*+]\s+|\d+[.)]\s+)/gm, '')
  .replace(/(^|\W)(\*\*|__|\*|_|~~|`)(?=\S)([^]*?\S)\2(?!\w)/g, '$1$3')
  .replace(/\s+/g, ' ')
  .trim();
function blurbHtml(board, card) {
  return board.fields.filter((f) => f.onFace && !f.retired && f.type === 'longtext' && card.fields[f.id] != null).map((f) => {
    const t = plainText(card.fields[f.id]);
    return t ? `<p class="blurb" title="${esc(t)}">${esc(t)}</p>` : '';
  }).join('');
}

function cardHtml(board, card, stripe) {
  const c = stripe.lane ? stripe.lane(card.laneId) : stripe.of?.(card);
  const thumb = thumbField(board, card);
  return `<article class="card${thumb ? ' withthumb' : ''}" draggable="true" tabindex="0" data-id="${card.id}" data-version="${card.version}"${c ? ` style="--stripe:${c}"` : ''}>
    ${thumb ? imgHtml(card.fields[thumb.id], 'thumb') : ''}
    <h3 class="title">${esc(card.title)}</h3>
    ${card.externalId ? `<code class="xid">${esc(card.externalId)}</code>` : ''}
    <div class="face">${faceHtml(board, card, stripe)}</div>
    ${blurbHtml(board, card)}
    ${card.comments ? `<div class="foot"><span>${I.comment} ${card.comments}</span></div>` : ''}
  </article>`;
}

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
  const head = (stage, laneId, n) => `<div class="colhead${stage.done ? ' done' : ''}${stage.colour ? ' tinted' : ''}"${stage.colour ? ` style="--stage:var(--c${stage.colour})"` : ''}><span class="cname" title="${esc(stage.name)}">${esc(stage.name)}</span><span class="n">${n}</span>
    <button class="iconbtn qadd" data-stage="${stage.id}" data-lane="${laneId ?? ''}" data-at="top" title="Add a card to ${esc(stage.name)}" aria-label="Add a card to ${esc(stage.name)}">${I.plus}</button></div>`;

  const lanesHtml = lanes.map((lane, li) => {
    const laneId = lane.id;
    if (shown && laneId !== shown) return '';
    const cellsHtml = stages.map((stage) => {
      const cell = byKey.get(cellKey(stage.id, laneId)) ?? { cards: [], total: 0 };
      const left = cell.total - cell.cards.length;
      return `<div class="cell${stage.done ? ' done' : ''}${stage.colour ? ' tinted' : ''}"${stage.colour ? ` style="--stage:var(--c${stage.colour})"` : ''} data-stage="${stage.id}" data-lane="${laneId ?? ''}">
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
  app.innerHTML = `<div class="app">${topBar()}
    <div class="bhead">
      <div class="btitle">${switcher(board.id, board.name)}${board.purpose ? `<p class="purpose" title="${esc(board.purpose)}">${esc(board.purpose)}</p>` : ''}</div>
      <div class="bactions">
        ${board.lanes.length > 1 ? `<label class="lanepick" title="Show one lane or all ( [ and ] )">Lane:<select class="lanejump"><option value="">All</option>${board.lanes.map((l) => `<option value="${l.id}"${l.id === shown ? ' selected' : ''}>${esc(l.name)}</option>`).join('')}</select></label>` : ''}
        <div class="viewpick" role="group" aria-label="View" title="Cards, or one line per card (L), in this browser">View:<button data-view="cards" aria-pressed="${!list}">Cards</button><button data-view="list" aria-pressed="${list}">List</button></div>
        <label class="filter">${I.search}<input type="search" placeholder="Filter" aria-label="Filter cards" value="${esc(state.filter)}"></label>
        ${board.locked ? `<button class="btn" id="lock" title="Lock this board in this browser now">${I.lock} Lock</button>` : ''}
      </div>
    </div>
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
  };
  filter.oninput = () => { state.filter = filter.value; applyFilter(); };
  applyFilter();
  const jump = $('.lanejump');
  if (jump) jump.onchange = () => setLane(jump.value ? Number(jump.value) : null);
  document.querySelectorAll('.viewpick button').forEach((b) => { b.onclick = () => setList(b.dataset.view === 'list'); });
  const lock = $('#lock');
  if (lock) {
    lock.onclick = async () => {
      try { await api('POST', `boards/${state.view.board.id}/lock`); toast('Locked in this browser'); lastKey = ''; route(); } catch (e) { fail(e); }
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

  wireDrag(board);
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

// ---------- drag and drop (mouse; on a phone, move a card from its panel) ----------
function wireDrag(board) {
  let dragged = null;
  const line = document.createElement('div');
  line.className = 'dropline';
  const slot = (cell, y) => {
    const cards = [...cell.querySelectorAll('.card:not(.dragging)')].filter((c) => !c.hidden);
    const i = cards.findIndex((c) => { const r = c.getBoundingClientRect(); return y < r.top + r.height / 2; });
    return { cards, index: i === -1 ? cards.length : i };
  };
  board.addEventListener('dragstart', (e) => {
    const card = e.target.closest('.card');
    if (!card) return;
    dragged = card;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', card.dataset.id);
    requestAnimationFrame(() => card.classList.add('dragging'));
  });
  board.addEventListener('dragend', () => {
    dragged?.classList.remove('dragging');
    dragged = null;
    line.remove();
    board.querySelectorAll('.cell.drop').forEach((c) => c.classList.remove('drop'));
  });
  board.addEventListener('dragover', (e) => {
    const cell = e.target.closest('.cell');
    if (!dragged || !cell) return;
    e.preventDefault();
    board.querySelectorAll('.cell.drop').forEach((c) => c !== cell && c.classList.remove('drop'));
    cell.classList.add('drop');
    const { cards, index } = slot(cell, e.clientY);
    if (cards[index]) cell.insertBefore(line, cards[index]);
    else cell.insertBefore(line, cell.querySelector('.cellbtn') ?? null);
  });
  board.addEventListener('drop', async (e) => {
    const cell = e.target.closest('.cell');
    if (!dragged || !cell) return;
    e.preventDefault();
    const { index } = slot(cell, e.clientY);
    const id = dragged.dataset.id;
    const version = Number(dragged.dataset.version);
    line.remove();
    try {
      await api('POST', `cards/${id}/move`, { stage: Number(cell.dataset.stage), lane: Number(cell.dataset.lane), index, version });
    } catch (err) {
      fail(err.status === 409 ? new Error('That card changed since the board loaded: reloaded it') : err);
    }
    loadBoard().catch(fail);
  });
}

route();
