// The login (and first-run setup), and unlocking a board with a password.
import { $, api, esc, I, logo, when, upload, pickFile, inBackup } from './util.js';

// The login page, or the first-run setup when no login exists yet. `note`: why they're here. Resolves when
// logged in, or with a note for the login page after restoring a backup.
export function renderLogin(app, { setUp, canRestore }, note = '') {
  return new Promise((resolve) => {
    app.innerHTML = `<div class="app"><main class="main"><div class="authbox">
      <div class="brand">${logo}</div>
      ${setUp ? `<h2>Log in</h2>${note ? `<p class="hint" role="status">${esc(note)}</p>` : ''}` : `<h2>Set up your login</h2>
        <p class="hint">Ema has no login yet. Choose one: you'll need it in every browser you use Ema from.
        MCP clients keep using their tokens.</p>`}
      <form class="form" id="auth">
        <label>Login name<input class="input" name="login" required maxlength="40" autocomplete="username" autocapitalize="none"></label>
        <label>Password${setUp ? '' : ' <span class="muted">(at least 8 characters)</span>'}
          <input class="input" type="password" name="password" required ${setUp ? '' : 'minlength="8"'} autocomplete="${setUp ? 'current-password' : 'new-password'}"></label>
        ${setUp ? '' : '<label>Password again<input class="input" type="password" name="again" required minlength="8" autocomplete="new-password"></label>'}
        <div class="actions"><button class="btn primary">${setUp ? 'Log in' : 'Set up and log in'}</button></div>
        <p class="error small" role="alert"></p>
      </form>${canRestore ? '<p class="other">Moving from another Ema, or starting again? <button class="linkbtn">Restore a backup</button></p>' : ''}</div></main></div>`;
    if (canRestore) $('.linkbtn', app).onclick = () => renderFirstRestore(app, { done: resolve, back: () => renderLogin(app, { setUp, canRestore }).then(resolve) });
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

// Starting a new Ema from a backup: choose the file, see what's in it, restore it. `up` is the uploaded file.
function renderFirstRestore(app, { done, back }, up) {
  app.innerHTML = `<div class="app"><main class="main"><div class="authbox">
    <div class="brand">${logo}</div><h2>Restore a backup</h2>
    ${up ? `<div class="inside"><b>${up.madeAt ? when(up.madeAt) : `Last change ${when(up.lastChange)}`}</b>${inBackup(up)}</div><p class="hint">Everything in it comes back, with the login you had then.</p>`
    : '<p class="hint">Choose a backup file you downloaded from Ema.</p>'}
    <div class="form"><div class="actions">${up ? '<button class="btn primary" id="restore">Restore</button>' : ''}<button class="btn ${up ? '' : 'primary'}" id="file">Choose ${up ? 'another' : 'a'} file</button></div>
    <p class="error small" role="alert"></p></div>
    <p class="other"><button class="linkbtn">Set up a new login instead</button></p></div></main></div>`;
  const run = (button, fn) => {
    if (button) button.onclick = async () => {
      $('.error', app).textContent = '';
      button.disabled = true;
      try { await fn(); } catch (e) { $('.error', app).textContent = e.message; }
      button.disabled = false;
    };
  };
  run($('#file', app), async () => {
    const file = await pickFile();
    if (file) renderFirstRestore(app, { done, back }, await upload('auth/restore', file));
  });
  run($('#restore', app), async () => {
    await api('POST', `auth/restore/${up.id}`);
    done('The backup is restored. Log in with the name and password you had then.');
  });
  $('.linkbtn', app).onclick = back;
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
