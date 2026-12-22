// The frame round every page: the top bar (account, theme, settings cog), the board switcher and "New board".
import { $, api, esc, I, logo, fail, dialog, store } from './util.js';
import { state } from './state.js';
import { go, boardHash, settingsHash } from './nav.js';

const app = $('#app');
// The theme: as picked in this browser, else the system setting.
document.documentElement.dataset.theme = store.get('ema-theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');

export function topBar() {
  return `<header class="top">
    <a class="brand" href="#/">${logo}<span class="stage"
      title="Alpha: everything is subject to change, and upgrades won't be backwards compatible until the beta">alpha</span></a>
    <a class="toplink" href="${settingsHash(null, 'account')}" title="Your account">${I.user}<span class="label">${esc(state.auth?.login ?? 'Account')}</span></a>
    <button class="toplink" id="theme" title="Light / dark" aria-label="Light / dark">${I.moon}</button>
    <a class="toplink" href="${settingsHash(state.route?.board)}" title="Settings" aria-label="Settings">${I.gear}</a>
  </header>`;
}
// The page frame for unlocking a board: top bar, the board switcher, and an empty main area returned to the caller.
export function shell(title) {
  app.innerHTML = `<div class="app">${topBar()}
    <div class="bhead"><div class="btitle">${switcher(null, title)}</div></div>
    <main class="main"></main></div>`;
  wireFrame();
  return $('.main');
}
export function switcher(activeId, label) {
  const items = state.boards.map((b) => `<li><a href="${boardHash(b.id)}" class="${b.id === activeId ? 'active' : ''}">
    <span>${esc(b.name)}</span><span class="n">${b.locked ? `<span title="Has a password${b.unlocked ? '; unlocked here' : ''}">${I.lock}</span>` : ''}${b.cards ?? ''}</span></a></li>`).join('');
  return `<div class="bswitch"><h1><button class="bsbtn" aria-haspopup="true" aria-expanded="false" title="Switch board">${esc(label)}${I.caret}</button></h1>
    <ul class="menu" hidden>${items || '<li><span class="dim small" style="padding:7px 10px;display:block">No boards yet</span></li>'}
      <li class="sep"><button data-act="new-board">${I.plus}<span>New board</span></button></li>
      <li><a href="${settingsHash(null, 'archived-boards')}">${I.box}<span>Archived boards</span></a></li></ul></div>`;
}
export function wireFrame() {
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
export function renderEmpty() {
  app.innerHTML = `<div class="app">${topBar()}<div></div><main class="main"><div class="empty-state">
    <h2>No boards yet</h2><p>A board holds one kind of ticket: places for a trip, bugs to fix, jobs around the house.</p>
    <button class="btn primary" id="first">${I.plus} New board</button></div></main></div>`;
  wireFrame();
  $('#first').onclick = newBoard;
}

async function newBoard() {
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
      stages: stages.map((name, i) => ({ name, finished: i === stages.length - 1 && stages.length > 1 && /^done$/i.test(name) })),
    });
    go(boardHash(b.id));
  } catch (e) { fail(e); }
}
