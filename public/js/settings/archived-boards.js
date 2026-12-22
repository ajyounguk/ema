// Archived boards: restore or delete them.
import { api, esc, toast, fail } from '../util.js';
import { go, boardHash } from '../nav.js';
import { panel } from './parts.js';
import { deleteBoard } from './delete.js';

export async function renderArchivedBoards(main, { redraw }) {
  const boards = await api('GET', 'boards?archived=1');
  main.innerHTML = panel('Archived boards', 'Boards hidden from the board list, with their cards kept.', `<ul class="items arch">${boards.length ? boards.map((b) => `<li data-id="${b.id}"><span><b>${esc(b.name)}</b>${b.cards == null ? '' : ` <span class="small muted">${b.cards} cards</span>`}</span>
    <button class="btn small" data-act="restore">Restore</button><button class="btn small danger" data-act="delete">Delete</button></li>`).join('')
    : '<li class="muted">No archived boards.</li>'}</ul>`);
  main.firstElementChild.onclick = async (e) => {
    const act = e.target.closest('button')?.dataset.act;
    if (!act) return;
    const b = boards.find((x) => x.id === Number(e.target.closest('li').dataset.id));
    if (act === 'restore') {
      try { await api('POST', `boards/${b.id}/restore`); toast(`${b.name} restored`); go(boardHash(b.id)); } catch (err) { fail(err); }
    }
    if (act === 'delete') deleteBoard(b, redraw);
  };
}
