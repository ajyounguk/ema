// Archive or delete the board.
import { $, api, toast, fail, confirmDialog } from '../util.js';
import { go } from '../nav.js';
import { panel, action, withPassword } from './parts.js';

export function renderDelete(main, { b }) {
  main.innerHTML = panel('Archive or delete this board', '', `${action('<button class="btn" id="archive-board">Archive board</button>', 'Hides the board and keeps everything on it. Restore it any time from Archived boards.')}
    ${action('<button class="btn danger" id="delete-board">Delete board</button>', 'Removes the board, its cards and their comments for good. Asks for your login password.')}`);
  $('#archive-board', main).onclick = async () => {
    if (!(await confirmDialog(`Archive ${b.name}?`, 'It leaves the board list and stays under Archived boards, from where you can restore it.', 'Archive'))) return;
    try { await api('POST', `boards/${b.id}/archive`); toast('Board archived'); go('#/'); } catch (e) { fail(e); }
  };
  $('#delete-board', main).onclick = () => deleteBoard(b, () => go('#/'));
}

export const deleteBoard = (b, then) => withPassword({
  title: `Delete ${b.name}?`, ok: 'Delete board', danger: true,
  text: 'The board, its cards and their comments go for good. Enter your login password to confirm.',
}, async (password) => {
  await api('DELETE', `boards/${b.id}`, { password });
  toast('Board deleted');
  then();
});
