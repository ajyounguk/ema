// Your account: log out, and change the login password.
import { $, api, esc, toast, fail } from '../util.js';
import { state } from '../state.js';
import { panel, field, action } from './parts.js';

export function renderAccount(main) {
  main.innerHTML = `${panel('Your account', `Logged in as <b>${esc(state.auth.login)}</b>. You stay logged in for 30 days after your last visit.`,
    action('<button class="btn" id="logout">Log out</button>', 'In this browser only.'))}
    ${panel('Change your password', 'This logs out every other browser.', `<form class="form" id="password">
      ${field('Current password', '<input class="input" type="password" name="current" required autocomplete="current-password">')}
      ${field('New password', '<input class="input" type="password" name="password" required minlength="8" autocomplete="new-password">', 'At least 8 characters.')}
      ${field('New password again', '<input class="input" type="password" name="again" required minlength="8" autocomplete="new-password">')}
      <div class="actions"><button class="btn primary">Change password</button></div></form>`)}`;
  const form = $('#password', main);
  form.onsubmit = async (e) => {
    e.preventDefault();
    const f = form.elements;
    if (f.password.value !== f.again.value) return toast('The two new passwords differ', { error: true });
    try {
      await api('POST', 'auth/password', { current: f.current.value, password: f.password.value });
      form.reset();
      toast('Password changed; other browsers are logged out');
    } catch (ex) { fail(ex); }
  };
  $('#logout', main).onclick = async () => {
    try { await api('POST', 'auth/logout'); } catch { /* gone anyway */ }
    dispatchEvent(new Event('ema:logged-out'));
  };
}
