// Ema web UI, the entry point: shows the page the address asks for, behind the login and any board password.
// Imports go one way: app.js → the pages (board.js, pages.js, auth.js) → card.js, frame.js → nav.js, state.js, util.js.
import { $, api, esc, toast, fail, store } from './util.js';
import { state } from './state.js';
import { parse, go, boardHash } from './nav.js';
import { shell, renderEmpty } from './frame.js';
import { loadBoard } from './board.js';
import { openCard, closeCard } from './card.js';
import { renderSettings, renderArchive, renderArchivedBoards } from './pages.js';
import { renderLogin, renderUnlock, renderAppSettings } from './auth.js';

const app = $('#app');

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

route();
