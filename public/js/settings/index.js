// The settings: the list of pages on the left (on a phone, a screen of its own), and the one that's open. Each page is a
// module of its own in this folder: `render(main, ctx)`, where ctx = { b, redraw, reload } (b: the board, on a board's page).
import { $, api, esc, fail, confirmDialog } from '../util.js';
import { state, visit } from '../state.js';
import { go, boardHash, settingsHash } from '../nav.js';
import { topBar, wireFrame } from '../frame.js';
import { icons, clickDone, edited } from './parts.js';
import { renderName } from './name.js';
import { renderStages, renderLanes } from './stages-lanes.js';
import { renderFields } from './fields.js';
import { renderArchivedCards } from './archived-cards.js';
import { renderPassword } from './password.js';
import { renderHistory } from './history.js';
import { renderDelete } from './delete.js';
import { renderAccount } from './account.js';
import { renderBackups } from './backups.js';
import { renderArchivedBoards } from './archived-boards.js';
import { renderAiRules } from './ai-rules.js';
import { renderTokens } from './tokens.js';

let running; // the version of Ema that's running, asked once
const version = () => (running ??= fetch('health').then((r) => r.json()).then((h) => h.version).catch(() => { running = null; return ''; }));

// In the order they're listed: what people change most comes first, and what only MCP clients need comes last.
// `board: true` marks a page about one board, the one in the picker; `admin: true` one only the admin gets.
const GROUPS = [
  { title: 'Board settings', picker: true, pages: [
    { key: 'name', label: 'Name & appearance', icon: 'sliders', board: true, render: renderName },
    { key: 'stages', label: 'Stages', icon: 'stages', board: true, render: renderStages },
    { key: 'fields', label: 'Card fields', icon: 'fields', board: true, render: renderFields },
    { key: 'lanes', label: 'Lanes', icon: 'lanes', board: true, render: renderLanes },
    { key: 'archived', label: 'Archived cards', icon: 'box', board: true, render: renderArchivedCards },
    { key: 'password', label: 'Board password', icon: 'lock', board: true, render: renderPassword },
    { key: 'history', label: 'History', icon: 'clock', board: true, render: renderHistory },
    { key: 'delete', label: 'Archive or delete', icon: 'trash', board: true, render: renderDelete },
  ] },
  { title: 'App settings', pages: [
    { key: 'account', label: 'Your account', icon: 'user', render: renderAccount },
    { key: 'backups', label: 'Backup & restore', icon: 'save', admin: true, render: renderBackups },
    { key: 'archived-boards', label: 'Archived boards', icon: 'box', render: renderArchivedBoards },
  ] },
  { title: 'AI access over MCP <small>optional</small>', pages: [
    { key: 'ai-rules', label: 'AI rules for this board', icon: 'chat', board: true, render: renderAiRules },
    { key: 'tokens', label: 'Access tokens', icon: 'key', render: renderTokens },
  ] },
];
// The guide on GitHub as it was at a release, so it matches the version that's running.
const guide = (ref) => `https://github.com/ajyounguk/ema/blob/${ref}/docs/guide.md`;

const PAGES = GROUPS.flatMap((g) => g.pages);

// route = { board?, section? }. Without a section, a wide screen shows the first page and a phone shows the list. On an
// app page the picker holds the last board on screen (`lastId`, from an earlier visit), else the first.
export async function renderSettings(route, lastId) {
  const allowed = (p) => !p.admin || state.auth.admin;
  const page = PAGES.find((p) => p.key === route.section && !!p.board === !!route.board && allowed(p))
    ?? PAGES.find((p) => p.key === (route.board ? 'name' : 'account'));
  const listed = !route.section; // the list itself, on a phone
  const still = visit();
  const b = route.board ? await api('GET', `boards/${route.board}`) : null;
  if (!still()) return;
  if (b) state.lastBoard = b.id;
  const board = b ?? state.boards.find((x) => x.id === (state.lastBoard ?? lastId)) ?? state.boards[0];
  const boards = !board || state.boards.some((x) => x.id === board.id) ? state.boards : [board, ...state.boards]; // an archived one, by its address

  const link = (p) => `<a href="${settingsHash(p.board ? board.id : null, p.key)}" class="${p === page ? 'on' : ''}"${p === page && !listed ? ' aria-current="page"' : ''}>${icons[p.icon]}<span>${p.label}</span></a>`;
  const picker = () => `<label class="boardpicker">Board<select class="select" id="settings-board">${boards.map((x) => `<option value="${x.id}"${x.id === board.id ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>`;
  const groups = GROUPS.map((g) => ({ ...g, pages: g.pages.filter((p) => (board || !p.board) && allowed(p)) })).filter((g) => g.pages.length);
  $('#app').innerHTML = `<div class="app">${topBar({ kind: 'insettings', title: `<h1>Settings</h1>${board ? `<a class="btn back" href="${boardHash(board.id)}">Back to board</a>` : ''}` })}
    <div class="settings${listed ? ' listed' : ''}">
      <nav class="snav" aria-label="Settings">${groups.map((g) => `<h2>${g.title}</h2>${g.picker ? picker() : ''}${g.pages.map(link).join('')}`).join('')}
        <h2>Help</h2><a id="guide" href="${guide('main')}" target="_blank" rel="noopener noreferrer" title="Opens on GitHub, in a new tab">${icons.help}<span>User guide</span></a>
        <p class="ver">Ema <span id="version"></span> <span class="alpha" title="Alpha: everything is subject to change, and upgrades won't be backwards compatible until the beta">alpha</span></p></nav>
      <main class="main"><a class="allsettings" href="${settingsHash(route.board)}">‹ All settings</a><div class="page"></div></main>
    </div></div>`;
  wireFrame();
  version().then((v) => {
    if (!v || !$('#version')) return;
    $('#version').textContent = v;
    $('#guide').href = guide(`v${v}`);
  });
  const pick = $('#settings-board');
  if (pick) {
    pick.onchange = () => {
      const id = Number(pick.value);
      pick.value = board.id; // stays put if they decide to keep their edits; the new page shows the new board
      go(settingsHash(id, listed ? '' : page.board ? page.key : 'name'));
    };
  }
  const main = $('.main .page');
  await draw(main, page, b);
}

async function draw(main, page, b) {
  await page.render(main, {
    b,
    // After a change on this page: the page again, where it was scrolled to.
    redraw: async () => {
      await clickDone();
      if (!main.isConnected) return; // gone to another page meanwhile
      try {
        const now = b && await api('GET', `boards/${b.id}`);
        if (!main.isConnected) return;
        const scroll = main.parentElement.scrollTop;
        await draw(main, page, now);
        main.parentElement.scrollTop = scroll;
      } catch (e) { fail(e); }
    },
    // After a change that shows outside the page (the board's name): everything again.
    reload: () => go(location.hash),
  });
}

// ---------- unsaved edits ----------
export const unsaved = () => [...document.querySelectorAll('.settings form[data-save]')].some(edited);
export const askToDiscard = () => confirmDialog('Discard changes?', 'Your edits on this page haven’t been saved.', 'Discard');
addEventListener('beforeunload', (e) => { if (unsaved()) e.preventDefault(); });

// ---------- Esc goes back to the board ----------
// The same as clicking Back to board, so it asks about unsaved edits too. Not where Esc has another job: a dialog, an open
// card, a drag (which keeps the key to itself), a drop-down; nor over a new token, which is only shown once.
addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || e.defaultPrevented || e.repeat || e.isComposing) return;
  const back = $('.insettings .back'), box = document.activeElement;
  if (!back || document.querySelector('dialog[open], .drawer, .settings .secret') || box.matches('select')) return;
  e.preventDefault(); // or the same key press also dismisses the question it opens
  // Halfway through a box that has no Save button (a stage's name, a search): puts back what it held, and stays.
  if ('defaultValue' in box && !box.closest('form[data-save]') && box.value !== box.defaultValue) {
    box.value = box.defaultValue;
    box.dispatchEvent(new Event('input', { bubbles: true }));
  } else back.click();
});
