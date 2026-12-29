// Access tokens: named, scoped MCP tokens, one per MCP client. The secret is shown once, right after creation.
import { api, esc, I, when, toast, fail, dialog, confirmDialog } from '../util.js';
import { state } from '../state.js';
import { panel, field } from './parts.js';

const ACCESS = { read: 'Read', write: 'Write', settings: 'Settings' };
const ACCESS_HELP = '<b>Read</b> sees boards, cards and their history. <b>Write</b> also adds, changes, moves, comments on, archives and deletes cards. <b>Settings</b> also creates boards and changes their settings.';

const boardNames = (ids) => (ids ? ids.map((id) => state.boards.find((b) => b.id === id)?.name ?? `board ${id} (archived or deleted)`).join(', ') : 'every board');
function scopeFields(t = { access: 'write', boards: null }) {
  return `${field('Access', `<select class="select" name="access">${Object.entries(ACCESS).map(([k, v]) => `<option value="${k}"${k === t.access ? ' selected' : ''}>${v}</option>`).join('')}</select>`, ACCESS_HELP)}
    <fieldset class="scope"><legend><b>Boards</b></legend>
      <label class="check"><input type="radio" name="all" value="1"${t.boards ? '' : ' checked'}> Every board (and new ones)</label>
      <label class="check"><input type="radio" name="all" value="0"${t.boards ? ' checked' : ''}> Only these:</label>
      <div class="boardpick">${state.boards.map((b) => `<label class="check"><input type="checkbox" name="b${b.id}"${t.boards?.includes(b.id) ? ' checked' : ''}> ${esc(b.name)}</label>`).join('') || '<span class="muted small">No boards yet</span>'}</div>
    </fieldset>`;
}
function readScope(form) {
  const all = form.querySelector('[name=all]:checked').value === '1';
  const boards = all ? null : state.boards.filter((b) => form.querySelector(`[name=b${b.id}]`).checked).map((b) => b.id);
  return { access: form.elements.access.value, boards };
}

// One line per token; with buttons, on the tokens page.
export const tokenRows = (tokens, buttons = '') => tokens.map((t) => `<li data-id="${t.id}">
  <span class="tname"><b>${esc(t.name)}</b> <span class="chip">${esc(t.access)}</span> <span class="small muted">…${esc(t.hint)}</span></span>
  <span class="small muted tscope">${esc(boardNames(t.boards))} · made ${when(t.createdAt)} · ${t.lastUsedAt ? `last used ${when(t.lastUsedAt)}` : 'never used'}</span>${buttons}</li>`).join('');

export async function renderTokens(main) {
  const tokens = await api('GET', 'tokens');
  main.innerHTML = `${panel('Access tokens', ['Only needed to connect an AI assistant or a script to Ema over MCP. Each one (an “MCP client”) gets its own token, limited to the boards it needs. Its name appears beside every change it makes.',
    'Board passwords don’t apply to tokens: a token opens the boards you give it.'],
  `<ul class="items tokens">${tokenRows(tokens, '<span class="tact"><button class="btn small" data-act="edit">Change</button><button class="btn small danger" data-act="revoke">Revoke</button></span>') || '<li class="muted">No tokens yet.</li>'}</ul>`)}
    ${panel('Add a token', 'The token is shown once, with the settings to paste into your MCP client.', `<form class="form" id="new-token">
      ${field('Name', '<input class="input" name="name" required maxlength="40" pattern="[a-z0-9][a-z0-9\\-]*" placeholder="trip-planner" autocomplete="off">', 'Which MCP client it’s for. Lower-case letters, digits and dashes.')}
      ${scopeFields()}
      <div class="actions"><button class="btn primary">Create token</button></div></form>`)}
    <div id="secret"></div>`;

  const form = main.querySelector('#new-token');
  form.onsubmit = async (e) => {
    e.preventDefault();
    try {
      const scope = readScope(form);
      if (scope.boards && !scope.boards.length) return toast('Tick at least one board, or pick every board');
      const t = await api('POST', 'tokens', { name: form.elements.name.value, ...scope });
      await renderTokens(main);
      showSecret(main.querySelector('#secret'), t);
    } catch (err) { fail(err); }
  };

  main.querySelector('.tokens').onclick = async (e) => {
    const li = e.target.closest('li[data-id]');
    const act = e.target.closest('button')?.dataset.act;
    if (!li || !act) return;
    const t = tokens.find((x) => x.id === Number(li.dataset.id));
    if (act === 'revoke') {
      if (!(await confirmDialog(`Revoke ${t.name}?`, 'The MCP client using it stops working at once. You can make a new token with the same name.', 'Revoke'))) return;
      try { await api('DELETE', `tokens/${t.id}`); toast(`${t.name} revoked`); renderTokens(main); } catch (err) { fail(err); }
    }
    if (act === 'edit') {
      const r = await dialog({ title: `Change ${t.name}`, body: scopeFields(t), ok: 'Save' });
      if (!r) return;
      const scope = { access: r.access, boards: r.all === '1' ? null : state.boards.filter((b) => r[`b${b.id}`]).map((b) => b.id) };
      if (scope.boards && !scope.boards.length) return toast('Tick at least one board, or pick every board');
      try { await api('PATCH', `tokens/${t.id}`, scope); toast('Saved'); renderTokens(main); } catch (err) { fail(err); }
    }
  };
}

function showSecret(el, t) {
  const url = `${location.origin}/mcp`;
  const config = JSON.stringify({ mcpServers: { ema: { type: 'http', url, headers: { Authorization: `Bearer ${t.secret}` } } } }, null, 2);
  el.innerHTML = `<section class="secret">
    <h2>${esc(t.name)}: copy it now</h2>
    <p class="hint">This is the only time the token is shown. Ema keeps only a hash of it; if it's lost, revoke it and make a new one.
      Keep it out of git.</p>
    <div class="secretrow"><code class="tok">${esc(t.secret)}</code><button class="btn small" data-copy="tok">Copy</button></div>
    <p class="hint">For a Claude Code project, in its <code>.mcp.json</code>:</p>
    <pre class="snippet">${esc(config)}</pre>
    <div class="actions"><button class="btn small" data-copy="config">Copy .mcp.json</button>
      <button class="btn small" data-act="done">Done, hide it</button></div>
  </section>`;
  el.onclick = async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.act === 'done') { el.innerHTML = ''; return; }
    try {
      await navigator.clipboard.writeText(b.dataset.copy === 'tok' ? t.secret : config);
      toast('Copied');
    } catch { toast('Copy failed: select the text and copy it by hand'); }
  };
  el.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
