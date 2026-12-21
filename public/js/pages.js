// Board settings, the board's archive, and the archived boards list.
import { api, esc, I, when, actorHtml, toast, fail, dialog, confirmDialog } from './util.js';
import { state, shell, go, boardHash, chip } from './app.js';
import { openCard } from './card.js';

const $ = (s, el = document) => el.querySelector(s);
const TYPES = { text: 'Text', longtext: 'Long text', number: 'Number', date: 'Date', select: 'Select', multiselect: 'Multi-select', url: 'Link', image: 'Image', checkbox: 'Checkbox', checklist: 'Checklist' };
const splitOpts = (s) => s.split(',').map((x) => x.trim()).filter(Boolean);
const PALETTE = 6; // a field's colours: --c1 … --c6 (--c7, grey, is no colour)

// A stage's colour: grey (none) or one of the six, the same swatches as a field's.
const stageSwatches = (x) => `<span class="swatches" role="group" aria-label="Stage colour">${[0, ...Array.from({ length: PALETTE }, (_, i) => i + 1)].map((c) => {
  const label = c ? `Colour ${c}` : 'Grey: no colour';
  return `<button type="button" class="swatch${c ? '' : ' none'}" data-act="stagecolour" data-c="${c}"${c ? ` style="--sw:var(--c${c})"` : ''} title="${label}" aria-label="${label}" aria-pressed="${(x.colour ?? 0) === c}"></button>`;
}).join('')}</span>`;

// How a select field's chips are coloured, in one row: grey (none), one of the six field colours, or each option its own
// colour (the striped swatch).
const colourPicker = (f) => {
  const sw = (mode, c, label, style) => `<button type="button" class="swatch${mode === 'field' ? '' : ` ${mode}`}" data-act="swatch"
    data-mode="${mode}"${c ? ` data-c="${c}"` : ''}${style ? ` style="${style}"` : ''} title="${label}" aria-label="${label}"
    aria-pressed="${f.colourMode === mode && (mode !== 'field' || f.fieldColour === c)}"></button>`;
  return `<span class="swatches" role="group" aria-label="Chip colour">${sw('none', 0, 'Grey: no colour')}${
    Array.from({ length: PALETTE }, (_, i) => sw('field', i + 1, `Every chip in colour ${i + 1}`, `--sw:var(--c${i + 1})`)).join('')}${
    sw('option', 0, 'Each option its own colour')}</span>`;
};

// A live field: one line (colour dot, name, type, summary) that opens its editor underneath, one field at a time.
let openField = null; // the open field's id: kept while the page redraws after each save
let retiredOpen = false;
const fieldDot = (f) => {
  if (!f.options) return '<span class="dot"></span>';
  return f.colourMode === 'field' ? `<span class="dot" style="background:var(--c${f.fieldColour ?? 1})"></span>` : `<span class="dot ${f.colourMode}"></span>`;
};
const fieldSummary = (f) => [f.required && 'Required', f.onFace && 'On card',
  f.options && `${f.options.length} option${f.options.length === 1 ? '' : 's'}`].filter(Boolean).join(' · ');
const fieldRow = (f, i, n) => {
  const open = f.id === openField;
  return `<li data-id="${f.id}" class="${open ? 'open' : ''}">
    <button type="button" class="frow" data-act="toggle" aria-expanded="${open}" aria-controls="field-${f.id}">
      ${fieldDot(f)}<span class="fname">${esc(f.name)}</span><span class="type">${TYPES[f.type]}</span>
      <span class="fsum">${fieldSummary(f)}</span><span class="chev">${I.caret}</span></button>
    <div class="fedit" id="field-${f.id}"${open ? '' : ' hidden'}>
      <label>Name<input class="input" value="${esc(f.name)}" maxlength="60"></label>
      ${f.options ? `<label>Options, comma separated<input class="input" data-act="options" value="${esc(f.options.join(', '))}"></label>
      <div class="line"><span class="small muted">Colour</span>${colourPicker(f)}</div>
      <div class="line chips"><span class="small muted">Preview</span>${f.options.map((o) => chip(f, o)).join('')}</div>` : ''}
      <div class="line">
        <label class="check"><input type="checkbox" data-act="face"${f.onFace ? ' checked' : ''}> On card</label>
        <label class="check"><input type="checkbox" data-act="required"${f.required ? ' checked' : ''}> Required</label>
        <span class="acts"><button type="button" class="btn small" data-act="up"${i === 0 ? ' disabled' : ''}>Move up</button>
          <button type="button" class="btn small" data-act="down"${i === n - 1 ? ' disabled' : ''}>Move down</button>
          <button type="button" class="btn small danger" data-act="retire">Retire</button></span>
      </div>
    </div></li>`;
};

// Leaving an edited box by clicking something else saves it, and the save redraws the page. Wait for the click to
// finish first, or the redraw takes away the button being clicked.
let pointerDown = false;
for (const [type, down] of [['pointerdown', true], ['pointerup', false], ['pointercancel', false]]) addEventListener(type, () => { pointerDown = down; }, true);
const clickDone = async () => { while (pointerDown) await new Promise((r) => setTimeout(r, 20)); await new Promise((r) => setTimeout(r)); };

// ================= settings =================
export async function renderSettings(boardId, keepScroll = false) {
  const scroll = keepScroll ? $('.main')?.scrollTop : 0;
  const [b, history] = await Promise.all([api('GET', `boards/${boardId}`), api('GET', `boards/${boardId}/config`)]);
  state.lastBoard = b.id;
  const live = b.fields.filter((f) => !f.retired);
  const retired = b.fields.filter((f) => f.retired);
  const main = shell(b.name, b.id, { links: '<a class="btn" href="#/settings">App settings</a>' });
  const updown = (i, n) => `<button class="iconbtn" data-act="up" ${i === 0 ? 'disabled' : ''} aria-label="Move up">${I.up}</button>
    <button class="iconbtn" data-act="down" ${i === n - 1 ? 'disabled' : ''} aria-label="Move down">${I.down}</button>`;
  const latest = history[0]?.version;

  main.innerHTML = `<div class="page">
    <section>
      <h2>Board</h2>
      <p class="hint">An MCP client reads the purpose and its rules first, before it adds or changes cards.</p>
      <form class="form" id="board-form">
        <label>Name<input class="input" name="name" value="${esc(b.name)}" maxlength="80" required></label>
        <label>Purpose<input class="input" name="purpose" value="${esc(b.purpose)}" maxlength="500" placeholder="One or two lines: what this board is for"></label>
        <label>Card size<select class="select" name="cardSize">${[['small', 'Small: compact, a small picture beside the title'], ['medium', 'Medium: a bigger picture, wider stages'], ['large', 'Large: the picture across the top of the card']].map(([v, t]) => `<option value="${v}"${b.cardSize === v ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
        <label>MCP client rules<textarea class="textarea" name="rules" rows="4" placeholder="How to use it: what a good card looks like, what not to add, how to name things">${esc(b.rules)}</textarea>
          <span class="muted small">Instructions for the MCP clients that use this board, not for the people using it.</span></label>
        <div class="actions"><button class="btn primary">Save</button></div>
      </form>
    </section>

    <section data-kind="stages">
      <h2>Stages</h2>
      <p class="hint">The states a card moves through, left to right: moving a card is a step from one to the next. Mark the finishing ones as done: that tells MCP clients which stages finish a card. A colour shows on the stage's title, as a bar across its top and as a faint wash behind it.</p>
      <ul class="items">${b.stages.map((x, i) => `<li data-id="${x.id}">
        <input class="input" value="${esc(x.name)}" maxlength="60" aria-label="Stage name">
        <label class="check small"><input type="checkbox" data-act="done"${x.done ? ' checked' : ''}> Done</label>
        ${stageSwatches(x)}
        ${updown(i, b.stages.length)}
        <button class="iconbtn" data-act="remove" aria-label="Remove stage"${b.stages.length === 1 ? ' disabled' : ''}>${I.trash}</button></li>`).join('')}</ul>
      <form class="addrow"><input class="input" name="name" placeholder="New stage" maxlength="60" required><button class="btn">${I.plus} Add stage</button></form>
    </section>

    <section data-kind="lanes">
      <h2>Lanes</h2>
      <p class="hint">Groups or kinds of card, in bands across the board (e.g. one per trip, or Warnings and Info). A card mostly stays in its lane. Every board has at least one; with only one, the board is a single band with no lane header. A new lane starts empty.</p>
      <ul class="items">${b.lanes.map((x, i) => `<li data-id="${x.id}">
        <input class="input" value="${esc(x.name)}" maxlength="60" aria-label="Lane name">
        ${updown(i, b.lanes.length)}
        <button class="iconbtn" data-act="remove" aria-label="Remove lane"${b.lanes.length === 1 ? ' disabled title="A board needs at least one lane"' : ''}>${I.trash}</button></li>`).join('')}</ul>
      <form class="addrow"><input class="input" name="name" placeholder="New lane" maxlength="60" required><button class="btn">${I.plus} Add lane</button></form>
    </section>

    <section data-kind="fields">
      <h2>Fields</h2>
      <p class="hint">What each card holds besides its title and description. Click a field to change it. A field's type can't change; retire it and add a new one. Retired fields keep their values and can be brought back.</p>
      ${live.length ? `<ul class="flist">${live.map((f, i) => fieldRow(f, i, live.length)).join('')}</ul>` : ''}
      <form class="addrow" id="add-field">
        <input class="input" name="name" placeholder="New field" maxlength="60" required>
        <select class="select" name="type">${Object.entries(TYPES).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>
        <input class="input" name="options" placeholder="Options, comma separated" hidden>
        <button class="btn">${I.plus} Add field</button>
      </form>
      ${retired.length ? `<details class="retired"${retiredOpen ? ' open' : ''}><summary>Retired fields (${retired.length})</summary>
        <ul class="items">${retired.map((f) => `<li data-id="${f.id}"><span class="rname">${esc(f.name)}</span><span class="type">${TYPES[f.type]}</span>
          <button class="btn small" data-act="unretire">Bring back</button><button class="btn small danger" data-act="delete">Delete</button></li>`).join('')}</ul></details>` : ''}
    </section>

    <section>
      <h2>Archived cards</h2>
      <p class="hint">Cards taken off the board: find one and bring it back, or tidy a stage by archiving its old cards.</p>
      <div class="form actions"><a class="btn" href="#/b/${b.id}/archive">Open the archive${state.view?.board?.id === b.id && state.view.archivedCards ? ` <span class="muted">${state.view.archivedCards}</span>` : ''}</a></div>
    </section>

    <section>
      <h2>History</h2>
      <p class="hint">Every change to the board's setup. Rolling back puts the name, purpose, rules, card size, stages, lanes and fields back as they were; cards stay where they are. The board password isn't part of the setup.</p>
      <ul class="items history">${history.slice(0, 30).map((h) => `<li>
        <span class="when">${when(h.at)}</span> ${actorHtml(h.actor)} <span>${esc(describe(h.change))}</span>
        ${h.version !== latest ? `<button class="btn small" data-rollback="${h.version}">Roll back to this</button>` : '<span class="small muted" style="margin-left:auto">current</span>'}</li>`).join('')}</ul>
    </section>

    <section>
      <h2>Export</h2>
      <p class="hint">The board as a JSON file. <b>Download with cards</b> is the whole board, as a backup: the setup plus every card (archived ones too) with its comments. <b>Download setup only</b> is a template for a new board like this one: name, purpose, rules, card size, stages, lanes and fields, no cards. Not included in either: the activity log, the setup history, images (only their addresses are stored).</p>
      <div class="form actions"><a class="btn" href="api/boards/${b.id}/export" download>Download with cards</a><a class="btn" href="api/boards/${b.id}/export?cards=0" download>Download setup only</a></div>
    </section>

    <section>
      <h2>Password</h2>
      <p class="hint">${b.locked ? 'This board has a password: each browser needs it once (after logging in), and locks it again after 30 minutes unused.' : 'Optional: a password that keeps this board shut inside a logged-in browser, e.g. on a shared screen.'}
        MCP tokens aren't affected: give an MCP client the board, or not, in its token. Over plain HTTP this keeps out casual eyes; it isn't strong security.</p>
      <form class="addrow" id="board-password">
        <input class="input" type="password" name="password" minlength="4" required placeholder="${b.locked ? 'New password' : 'Password (at least 4 characters)'}" autocomplete="new-password">
        <button class="btn">${b.locked ? 'Change password' : 'Set password'}</button>
        ${b.locked ? '<button type="button" class="btn danger" id="clear-password">Remove password</button>' : ''}
      </form>
    </section>

    <section>
      <h2>Archive or delete</h2>
      <p class="hint">An archived board is hidden from the list and kept. Deleting removes the board and all its cards.</p>
      <div class="form actions"><button class="btn" id="archive-board">Archive board</button><button class="btn danger" id="delete-board">Delete board</button></div>
    </section>
  </div>`;
  main.scrollTop = scroll;
  wireSettings(b, main);
}

function describe(c) {
  const what = (c.what || []).join(', ');
  switch (c.change) {
    case 'created': return 'created the board';
    case 'board.updated': return `changed ${(c.changed || []).join(', ')}`;
    case 'rollback': return `rolled back to an earlier setup${c.kept?.length ? ` (kept ${c.kept.join(', ')})` : ''}`;
    default: {
      const [kind, verb] = String(c.change).split('.');
      return `${kind} ${c.name ?? ''}: ${verb}${what ? ` (${what})` : ''}${c.movedTo ? `, cards moved to ${c.movedTo}` : ''}`;
    }
  }
}

function wireSettings(b, main) {
  const redo = () => clickDone().then(() => renderSettings(b.id, true)).catch(fail);
  const run = async (fn, msg) => { try { await fn(); if (msg) toast(msg); redo(); } catch (e) { fail(e); redo(); } };

  $('#board-form', main).onsubmit = (e) => {
    e.preventDefault();
    const f = e.target.elements;
    run(() => api('PATCH', `boards/${b.id}`, {
      name: f.name.value, purpose: f.purpose.value, rules: f.rules.value, cardSize: f.cardSize.value,
    }), 'Saved');
  };
  $('#board-password', main).onsubmit = (e) => {
    e.preventDefault();
    run(() => api('PUT', `boards/${b.id}/password`, { password: e.target.elements.password.value }), b.locked ? 'Password changed; other browsers are locked out again' : 'Password set');
  };
  const clear = $('#clear-password', main);
  if (clear) {
    clear.onclick = async () => {
      if (!(await confirmDialog('Remove the password?', 'Anyone logged in can then open this board.', 'Remove'))) return;
      run(() => api('PUT', `boards/${b.id}/password`, { password: null }), 'Password removed');
    };
  }

  for (const kind of ['stages', 'lanes', 'fields']) {
    const sec = $(`[data-kind=${kind}]`, main);
    const list = kind === 'stages' ? b.stages : kind === 'lanes' ? b.lanes : b.fields;
    const url = (id) => `boards/${b.id}/${kind}/${id}`;
    sec.querySelectorAll('.items > li, .flist > li').forEach((li) => {
      const id = Number(li.dataset.id);
      const item = list.find((x) => x.id === id);
      const name = $('.input', li);
      const rename = () => { if (name.value.trim() && name.value.trim() !== item.name) run(() => api('PATCH', url(id), { name: name.value })); };
      if (name) name.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); name.blur(); } };
      if (name) name.onblur = rename;
      li.addEventListener('change', (e) => {
        const act = e.target.dataset.act;
        if (act === 'done') run(() => api('PATCH', url(id), { done: e.target.checked }));
        if (act === 'required') run(() => api('PATCH', url(id), { required: e.target.checked }));
        if (act === 'face') run(() => api('PATCH', url(id), { onFace: e.target.checked }));
        if (act === 'options') changeOptions(item, splitOpts(e.target.value), url(id), run);
      });
      li.addEventListener('click', async (e) => {
        const btn = e.target.closest('button');
        const act = btn?.dataset.act;
        // Moves step over retired fields, which are listed apart.
        const shown = list.filter((x) => !x.retired);
        const beside = (step) => list.indexOf(shown[shown.indexOf(item) + step]);
        if (act === 'toggle') {
          openField = openField === id ? null : id;
          sec.querySelectorAll('.flist > li').forEach((row) => {
            const open = Number(row.dataset.id) === openField;
            row.classList.toggle('open', open);
            $('.frow', row).setAttribute('aria-expanded', open);
            $('.fedit', row).hidden = !open;
          });
        }
        if (act === 'stagecolour') run(() => api('PATCH', url(id), { colour: Number(btn.dataset.c) || null }));
        if (act === 'swatch') run(() => api('PATCH', url(id), { colourMode: btn.dataset.mode, ...(btn.dataset.c ? { fieldColour: Number(btn.dataset.c) } : {}) }));
        if (act === 'up') run(() => api('PATCH', url(id), { position: beside(-1) }));
        if (act === 'down') run(() => api('PATCH', url(id), { position: beside(1) }));
        if (act === 'retire') run(() => api('PATCH', url(id), { retired: true }), `${item.name} retired`);
        if (act === 'unretire') run(() => api('PATCH', url(id), { retired: false }));
        if (act === 'delete') {
          if (await confirmDialog(`Delete ${item.name}?`, 'Its value is removed from every card. This can’t be undone.')) {
            run(() => api('DELETE', `${url(id)}?confirm=1`), `${item.name} deleted`);
          }
        }
        if (act === 'remove') removeItem(kind, b, item, run);
      });
    });
    const folded = $('details.retired', sec);
    if (folded) folded.ontoggle = () => { retiredOpen = folded.open; };
    const add = $('.addrow', sec);
    if (kind === 'fields') {
      const type = add.elements.type;
      const opts = add.elements.options;
      type.onchange = () => { opts.hidden = !['select', 'multiselect'].includes(type.value); opts.required = !opts.hidden; };
    }
    add.onsubmit = (e) => {
      e.preventDefault();
      const f = add.elements;
      const body = { name: f.name.value };
      if (kind === 'fields') { body.type = f.type.value; if (!f.options.hidden) body.options = splitOpts(f.options.value); body.onFace = true; }
      run(() => api('POST', `boards/${b.id}/${kind}`, body));
    };
  }

  main.querySelectorAll('[data-rollback]').forEach((btn) => {
    btn.onclick = async () => {
      if (!(await confirmDialog('Roll back the board setup?', 'Name, purpose, rules, card size, stages, lanes and fields go back to how they were then. Stages and lanes added since are removed if empty; fields added since are retired.', 'Roll back'))) return;
      run(async () => {
        const r = await api('POST', `boards/${b.id}/config/${btn.dataset.rollback}/rollback`);
        if (r.kept.length) toast(`Rolled back; kept ${r.kept.join(', ')} because they hold cards`);
      }, 'Rolled back');
    };
  });

  $('#archive-board', main).onclick = async () => {
    if (!(await confirmDialog(`Archive ${b.name}?`, 'It leaves the board list and stays under Archived boards, from where you can restore it.', 'Archive'))) return;
    try { await api('POST', `boards/${b.id}/archive`); toast('Board archived'); go('#/'); } catch (e) { fail(e); }
  };
  $('#delete-board', main).onclick = () => deleteBoard(b, () => go('#/'));
}

// A select field's options. If options that cards hold are gone, ask per option: rename it to one of the new options
// (the cards follow) or clear it from the cards. An option edited in place is offered as the rename.
async function changeOptions(field, options, url, run) {
  try {
    await api('PATCH', url, { options });
    return run(async () => {});
  } catch (e) {
    if (!e.data?.inUse) return fail(e);
    const gone = Object.entries(e.data.inUse);
    const guess = (o) => { const n = options[field.options.indexOf(o)]; return n && !field.options.includes(n) ? n : ''; };
    const v = await dialog({
      title: `Options still on cards`, ok: 'Save options',
      text: 'Cards hold these options. Rename each one to a new option (the cards follow), or clear it from the cards.',
      body: gone.map(([o, n], i) => `<label>${esc(o)} <span class="muted small">(${n} card${n === 1 ? '' : 's'})</span>
        <select class="select" name="o${i}"><option value="">Clear it from the cards</option>
        ${options.map((x) => `<option${x === guess(o) ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select></label>`).join(''),
    });
    if (!v) return run(async () => {}); // cancelled: put the old options back on screen
    const renameOptions = Object.fromEntries(gone.map(([o], i) => [o, v[`o${i}`]]).filter(([, to]) => to));
    run(() => api('PATCH', url, { options, renameOptions, confirm: true }), 'Options saved');
  }
}

async function removeItem(kind, b, item, run) {
  const url = `boards/${b.id}/${kind}/${item.id}`;
  try {
    await api('DELETE', url);
    toast(`${item.name} removed`);
    return run(async () => {});
  } catch (e) {
    if (!e.data?.cards) return fail(e);
    const others = (kind === 'stages' ? b.stages : b.lanes).filter((x) => x.id !== item.id);
    const v = await dialog({
      title: `Remove ${item.name}?`, ok: 'Move and remove', danger: true,
      text: `It holds ${e.data.cards} card${e.data.cards === 1 ? '' : 's'} (archived ones included). Where should they go?`,
      body: `<label>Move them to<select class="select" name="to">${others.map((x) => `<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select></label>`,
    });
    if (v) run(() => api('DELETE', `${url}?moveTo=${v.to}`), `${item.name} removed`);
  }
}

// Asks for the login password, which the server checks; a wrong one asks again.
async function deleteBoard(b, then) {
  for (;;) {
    const v = await dialog({
      title: `Delete ${b.name}?`, ok: 'Delete board', danger: true,
      text: 'The board, its cards and their comments go for good. Enter your login password to confirm.',
      body: '<label>Your login password<input class="input" type="password" name="password" required autocomplete="current-password"></label>',
    });
    if (!v) return;
    try {
      await api('DELETE', `boards/${b.id}`, { password: v.password });
      toast('Board deleted');
      return then();
    } catch (e) {
      fail(e);
      if (e.status !== 403) return;
    }
  }
}

// ================= a board's archive =================
export async function renderArchive(boardId) {
  const b = await api('GET', `boards/${boardId}`);
  const main = shell(b.name, b.id);
  const where = (c) => {
    const stage = b.stages.find((x) => x.id === c.stageId)?.name ?? '';
    const lane = b.lanes.find((x) => x.id === c.laneId)?.name;
    return lane ? `${stage} · ${lane}` : stage;
  };
  main.innerHTML = `<div class="page">
    <section>
      <h2>Archived cards</h2>
      <p class="hint">Archived cards are off the board but kept here. Open one to read it, or restore it to where it was.</p>
      <label class="filter" style="width:100%;margin-bottom:10px">${I.search}<input type="search" id="q" placeholder="Search title, description, external id" style="width:100%"></label>
      <ul class="items arch" id="list"></ul>
      <button class="cellbtn more" id="more" hidden>Show more</button>
    </section>
    <section>
      <h2>Tidy a stage</h2>
      <p class="hint">Archive the cards in a stage that haven't changed for a while.</p>
      <form class="addrow" id="tidy">
        <select class="select" name="stage">${b.stages.map((x) => `<option value="${x.id}"${x.done ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select>
        <span style="align-self:center">not changed for</span>
        <input class="input" type="number" name="days" min="0" value="30" style="flex:0 0 80px">
        <span style="align-self:center">days</span>
        <button class="btn">Archive them</button>
      </form>
    </section>
  </div>`;

  let offset = 0;
  const list = $('#list', main);
  const more = $('#more', main);
  const q = $('#q', main);
  async function load(reset) {
    if (reset) { offset = 0; list.innerHTML = ''; }
    const page = await api('GET', `boards/${b.id}/cards?archived=1&limit=25&offset=${offset}${q.value ? `&text=${encodeURIComponent(q.value)}` : ''}`);
    offset += page.cards.length;
    list.insertAdjacentHTML('beforeend', page.cards.map((c) => `<li data-id="${c.id}"><span class="t">${esc(c.title)}</span>
      <span class="small muted">${esc(where(c))} · archived ${when(c.updatedAt)}</span>
      <button class="btn small" data-act="restore">Restore</button></li>`).join(''));
    if (!offset) list.innerHTML = `<li class="muted">${q.value ? 'Nothing archived matches that.' : 'Nothing archived yet.'}</li>`;
    more.hidden = offset >= page.total;
    more.textContent = `Show more (${page.total - offset} left)`;
  }
  let timer;
  q.oninput = () => { clearTimeout(timer); timer = setTimeout(() => load(true).catch(fail), 200); };
  more.onclick = () => load(false).catch(fail);
  list.onclick = async (e) => {
    const li = e.target.closest('li[data-id]');
    if (!li) return;
    if (e.target.closest('[data-act=restore]')) {
      try { await api('POST', `cards/${li.dataset.id}/restore`); toast('Restored to the board'); li.remove(); } catch (err) { fail(err); }
    } else if (e.target.closest('.t')) openCard(Number(li.dataset.id));
  };
  $('#tidy', main).onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target.elements;
    const stage = b.stages.find((x) => x.id === Number(f.stage.value));
    if (!(await confirmDialog(`Archive old cards in ${stage.name}?`, `Every card in ${esc(stage.name)} not changed for ${Number(f.days.value)} days moves to the archive.`, 'Archive them'))) return;
    try {
      const r = await api('POST', `boards/${b.id}/stages/${stage.id}/archive-older`, { days: Number(f.days.value) });
      toast(`${r.archived} card${r.archived === 1 ? '' : 's'} archived`);
      load(true);
    } catch (err) { fail(err); }
  };
  await load(true);
}

// ================= archived boards =================
export async function renderArchivedBoards(main) {
  const boards = await api('GET', 'boards?archived=1');
  main.innerHTML = `<div class="page"><section>
    <h2>Archived boards</h2>
    <p class="hint">Hidden from the board list, with their cards kept.</p>
    <ul class="items arch">${boards.length ? boards.map((b) => `<li data-id="${b.id}"><span><b>${esc(b.name)}</b> <span class="small muted">${b.cards} cards</span></span>
      <button class="btn small" data-act="restore">Restore</button><button class="btn small danger" data-act="delete">Delete</button></li>`).join('')
      : '<li class="muted">No archived boards.</li>'}</ul>
  </section></div>`;
  main.onclick = async (e) => {
    const li = e.target.closest('li[data-id]');
    const act = e.target.closest('button')?.dataset.act;
    if (!li || !act) return;
    const b = boards.find((x) => x.id === Number(li.dataset.id));
    if (act === 'restore') {
      try { await api('POST', `boards/${b.id}/restore`); toast(`${b.name} restored`); go(boardHash(b.id)); } catch (err) { fail(err); }
    }
    if (act === 'delete') deleteBoard(b, () => { state.boards = state.boards.filter((x) => x.id !== b.id); go('#/archived'); });
  };
}
