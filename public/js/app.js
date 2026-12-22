// Ema web UI, the entry point: shows the page the address asks for, behind the login and any board password.
// Imports go one way: app.js → the pages (board.js, settings/, auth.js) → card.js, frame.js → nav.js, state.js, util.js.
import { $, api, toast, fail, store } from './util.js';
import { state, visit } from './state.js';
import { parse, go, boardHash } from './nav.js';
import { shell, renderEmpty } from './frame.js';
import { loadBoard } from './board.js';
import { openCard, closeCard } from './card.js';
import { listen } from './live.js';
import { renderSettings, unsaved, askToDiscard } from './settings/index.js';
import { renderLogin, renderUnlock } from './auth.js';

const app = $('#app');

let shown = ''; // the address on screen
let note = ''; // something to say on the login page
async function route() {
  shown = location.hash;
  state.visit++;
  const still = visit(); // a page that loads slowly mustn't draw over the one asked for after it
  const r = parse();
  state.route = r;
  if (r.page !== 'board') listen(null);
  try {
    if (!state.auth?.loggedIn) {
      state.auth = await api('GET', 'auth');
      if (!state.auth.loggedIn) {
        closeCard();
        note = (await renderLogin(app, state.auth, note)) ?? '';
        state.auth = await api('GET', 'auth');
        return route();
      }
    }
    const boards = await api('GET', 'boards');
    if (!still()) return;
    state.boards = boards;
    if (r.page === 'home') {
      const last = Number(store.get('ema-board'));
      const pick = state.boards.find((b) => b.id === last) ?? state.boards[0];
      if (pick) return go(boardHash(pick.id));
      return renderEmpty();
    }
    if (r.page === 'settings') { closeCard(); state.view = null; }
    if (!r.board) return await renderSettings(r, Number(store.get('ema-board')));
    store.set('ema-board', String(r.board));
    const listed = state.boards.find((b) => b.id === r.board);
    if (listed?.locked && !listed.unlocked) return unlockFirst(listed);
    if (r.page === 'settings') return await renderSettings(r);
    const here = state.view?.board.id === r.board;
    if (here && r.card) return openCard(r.card); // keep the board, just open the card
    if (!here) state.extra = {};
    await loadBoard(r.board);
    if (!still()) return;
    if (r.card) openCard(r.card); else closeCard();
  } catch (e) {
    if (e.status === 401 || !still()) return; // logged out: the login page takes over
    if (e.status === 423) return unlockFirst(state.boards.find((b) => b.id === e.data.boardId) ?? { id: e.data.boardId, name: 'This board' });
    if (e.status === 404) { toast('That board or card no longer exists'); store.set('ema-board', ''); return go('#/'); }
    fail(e);
  }
}
// Going elsewhere with unsaved settings: stay at this address, ask, and go only if they're to be thrown away.
addEventListener('hashchange', async () => {
  const to = location.hash;
  if (to === shown || !unsaved()) return route();
  history.replaceState(null, '', shown);
  if (document.querySelector('dialog[open]') || !(await askToDiscard())) return;
  history.pushState(null, '', to);
  route();
});
// The session is gone (logged out, password changed elsewhere, expired, a backup restored): back to the login page.
addEventListener('ema:logged-out', (e) => { note = e.detail ?? ''; state.auth = null; state.view = null; listen(null); closeCard(); route(); });

// A board with a password that this browser hasn't unlocked: ask, then carry on to where we were going.
async function unlockFirst(board) {
  closeCard();
  listen(null);
  state.view = null;
  await renderUnlock(shell(board.name), board);
  route();
}

route();
