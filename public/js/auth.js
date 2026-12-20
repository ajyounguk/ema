// The login (and first-run setup), unlocking a board with a password, and the app settings page (account, MCP tokens).
import { api, esc, I, toast, fail } from './util.js';
import { renderTokens } from './tokens.js';

const $ = (s, el = document) => el.querySelector(s);

// The login page, or the first-run setup when no login exists yet. Resolves when logged in.
export function renderLogin(app, { setUp }) {
  return new Promise((resolve) => {
    app.innerHTML = `<div class="app"><main class="main"><div class="authbox">
      <div class="brand"><span class="mark" aria-hidden="true"></span>Ema</div>
      ${setUp ? '<h2>Log in</h2>' : `<h2>Set up your login</h2>
        <p class="hint">Ema has no login yet. Choose one: you'll need it in every browser you use Ema from.
        MCP clients keep using their tokens.</p>`}
      <form class="form" id="auth">
        <label>Login<input class="input" name="login" required maxlength="40" autocomplete="username" autocapitalize="none"></label>
        <label>Password${setUp ? '' : ' <span class="muted">(at least 8 characters)</span>'}
          <input class="input" type="password" name="password" required ${setUp ? '' : 'minlength="8"'} autocomplete="${setUp ? 'current-password' : 'new-password'}"></label>
        ${setUp ? '' : '<label>Password again<input class="input" type="password" name="again" required minlength="8" autocomplete="new-password"></label>'}
        <div class="actions"><button class="btn primary">${setUp ? 'Log in' : 'Set up and log in'}</button></div>
        <p class="error small" role="alert"></p>
      </form></div></main></div>`;
    const form = $('#auth', app);
    const err = $('.error', form);
    $('input', form).focus();
    form.onsubmit = async (e) => {
      e.preventDefault();
      const f = form.elements;
      err.textContent = '';
      if (!setUp && f.password.value !== f.again.value) { err.textContent = 'The two passwords differ.'; return; }
      const btn = $('button', form);
      btn.disabled = true;
      try {
        await api('POST', setUp ? 'auth/login' : 'auth/setup', { login: f.login.value, password: f.password.value });
        resolve();
      } catch (ex) {
        err.textContent = ex.message;
        f.password.select();
      } finally { btn.disabled = false; }
    };
  });
}

// A board with a password, not yet unlocked in this browser. Resolves when unlocked.
export function renderUnlock(main, board) {
  return new Promise((resolve) => {
    main.innerHTML = `<div class="authbox">
      <h2>${I.lock} ${esc(board.name)}</h2>
      <p class="hint">This board has a password. It stays unlocked in this browser until 30 minutes unused, or until you lock it.</p>
      <form class="form" id="unlock">
        <label>Board password<input class="input" type="password" name="password" required autocomplete="off"></label>
        <div class="actions"><button class="btn primary">Unlock</button></div>
        <p class="error small" role="alert"></p>
      </form></div>`;
    const form = $('#unlock', main);
    $('input', form).focus();
    form.onsubmit = async (e) => {
      e.preventDefault();
      const btn = $('button', form);
      btn.disabled = true;
      try {
        await api('POST', `boards/${board.id}/unlock`, { password: form.elements.password.value });
        resolve();
      } catch (ex) {
        $('.error', form).textContent = ex.message;
        form.elements.password.select();
      } finally { btn.disabled = false; }
    };
  });
}

// App settings: the account (password, log out) and the MCP tokens.
export async function renderAppSettings(main, auth) {
  main.innerHTML = `<div class="page">
    <section>
      <h2>Account</h2>
      <p class="hint">Logged in as <b>${esc(auth.login)}</b>. A login lasts 30 days in a browser while you use it.
        Changing the password logs out every other browser.</p>
      <form class="form" id="password">
        <label>Current password<input class="input" type="password" name="current" required autocomplete="current-password"></label>
        <label>New password <span class="muted">(at least 8 characters)</span><input class="input" type="password" name="password" required minlength="8" autocomplete="new-password"></label>
        <label>New password again<input class="input" type="password" name="again" required minlength="8" autocomplete="new-password"></label>
        <div class="actions"><button class="btn primary">Change password</button><button type="button" class="btn" id="logout">Log out</button></div>
      </form>
    </section>
    <h1 class="pagehead">MCP tokens</h1>
    <div id="tokens"></div>
  </div>`;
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
  const tokens = $('#tokens', main);
  tokens.classList.add('embedded');
  await renderTokens(tokens);
}
