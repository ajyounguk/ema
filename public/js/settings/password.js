// Board password: set, change or remove it.
import { $, api, toast, fail, confirmDialog } from '../util.js';
import { panel } from './parts.js';

export function renderPassword(main, { b, reload }) {
  main.innerHTML = panel('Board password (optional)', [
    `An extra password to open this board, for example if you share a screen. You enter it after logging in, and the board locks again after 30 minutes unused.${b.locked ? ' <b>This board has one.</b>' : ''}`,
    'It keeps out casual eyes; it isn’t strong security.'], `<form class="addrow" id="board-password">
      <input class="input" type="password" name="password" minlength="4" required aria-label="New board password" placeholder="New password (at least 4 characters)" autocomplete="new-password">
      <button class="btn">${b.locked ? 'Change password' : 'Set password'}</button>
      ${b.locked ? '<button type="button" class="btn danger" id="clear-password">Remove password</button>' : ''}</form>`);
  const set = async (password, msg) => {
    try { await api('PUT', `boards/${b.id}/password`, { password }); toast(msg); reload(); } catch (e) { fail(e); }
  };
  $('#board-password', main).onsubmit = (e) => {
    e.preventDefault();
    set(e.target.elements.password.value, b.locked ? 'Password changed; other browsers are locked out again' : 'Password set');
  };
  const clear = $('#clear-password', main);
  if (clear) clear.onclick = async () => { if (await confirmDialog('Remove the password?', 'Anyone logged in can then open this board.', 'Remove')) set(null, 'Password removed'); };
}
