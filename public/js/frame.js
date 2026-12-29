// The frame round every page: the top bar (title, what the page adds to it, account, theme, settings cog), the board
// switcher and "New board".
import { $, api, esc, I, mark, fail, dialog, store } from './util.js';
import { state } from './state.js';
import { go, boardHash, settingsHash } from './nav.js';

const app = $('#app');
// The theme: as picked in this browser, else the system setting.
document.documentElement.dataset.theme = store.get('ema-theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');

// One bar for everything. `title`: a heading or the board switcher; `note`: the quiet text beside it. `tools`: a page's own
// controls, in the bar while there's room; on a narrow screen (style.css) they fold behind the sliders button, and the
// account and theme links make way for them. `kind`: a class for a page that needs the room on a phone.
export function topBar({ title = '', note = '', tools = '', kind = '' } = {}) {
  return `<header class="top ${tools ? 'foldable' : ''} ${kind}">
    <a class="brand" href="#/" title="Ema" aria-label="Ema">${mark}</a>
    ${title}
    <p class="note" title="${esc(note)}">${esc(note)}</p>
    ${tools ? `<button class="toplink fold" aria-expanded="false" aria-controls="tools" title="Filter and theme" aria-label="Filter and theme">${I.sliders}</button>
    <div class="tools" id="tools">${tools}
      <div class="tool narrow" role="group" aria-label="Theme"><span>Theme:</span><span class="seg"><button data-theme-is="light">Light</button><button data-theme-is="dark">Dark</button></span></div>
      ${note ? `<p class="narrow">${esc(note)}</p>` : ''}</div>` : ''}
    <a class="toplink roomy" href="${settingsHash(null, 'account')}" title="Your account">${I.user}<span class="label">${esc(state.auth?.login ?? 'Account')}</span></a>
    <button class="toplink roomy" id="theme" title="Light / dark" aria-label="Light / dark">${I.moon}</button>
    <a class="toplink cog" href="${settingsHash(state.route?.board)}" title="Settings" aria-label="Settings">${I.gear}</a>
  </header>`;
}
function setTheme(t) {
  document.documentElement.dataset.theme = t;
  document.querySelectorAll('[data-theme-is]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.themeIs === t)));
}
// The page frame for unlocking a board: the top bar with the board switcher, and an empty main area returned to the caller.
export function shell(title) {
  app.innerHTML = `<div class="app">${topBar({ title: switcher(null, title) })}
    <main class="main"></main></div>`;
  wireFrame();
  return $('.main');
}
export function switcher(activeId, label) {
  const items = state.boards.map((b) => `<li><a href="${boardHash(b.id)}" class="${b.id === activeId ? 'active' : ''}">
    <span>${esc(b.name)}</span><span class="n">${b.locked ? `<span title="Has a password${b.unlocked ? '; unlocked here' : ''}">${I.lock}</span>` : ''}${b.cards ?? ''}</span></a></li>`).join('');
  return `<div class="bswitch"><h1><button class="bsbtn" aria-haspopup="true" aria-expanded="false" title="Switch board"><span>${esc(label)}</span>${I.caret}</button></h1>
    <ul class="menu" hidden>${items || '<li><span class="dim small" style="padding:7px 10px;display:block">No boards yet</span></li>'}
      <li class="sep"><button data-act="new-board">${I.plus}<span>New board</span></button></li>
      <li><a href="${settingsHash(null, 'archived-boards')}">${I.box}<span>Archived boards</span></a></li></ul></div>`;
}
export function wireFrame() {
  const pick = (t) => { setTheme(t); store.set('ema-theme', t); };
  setTheme(document.documentElement.dataset.theme);
  $('#theme').onclick = () => pick(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
  document.querySelectorAll('[data-theme-is]').forEach((b) => { b.onclick = () => pick(b.dataset.themeIs); });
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
  app.innerHTML = `<div class="app">${topBar()}<main class="main"><div class="empty-state">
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
