// The card panel: add, edit, move, comment, archive, delete. Every save sends the card's version; if someone else
// changed the card since it was opened, the save is refused and the panel offers a reload. A new card is only made
// when it's saved, so its required fields can be filled in first.
import { api, esc, I, md, when, day, actorHtml, activityText, toast, fail, confirmDialog } from './util.js';
import { state, go, boardHash, loadBoard, imgHtml } from './app.js';

const $ = (s, el = document) => el.querySelector(s);
let card = null; // the card as last loaded or saved
let board = null;
let editingDesc = false;

export async function openCard(id) {
  try {
    card = await api('GET', `cards/${id}`);
    board = state.view?.board?.id === card.boardId ? state.view.board : await api('GET', `boards/${card.boardId}`);
    editingDesc = false;
    render();
  } catch (e) {
    fail(e);
    go(boardHash(state.route.board));
  }
}
// A new card: the panel opens empty in the stage and lane it was added from; Save makes it.
export function newCard(b, { stage, lane, index }) {
  board = b;
  card = { isNew: true, id: null, boardId: b.id, title: '', description: '', externalId: null, fields: {}, stageId: stage,
    laneId: lane ?? b.lanes[0]?.id ?? null, index, archived: false, version: 0, commentList: [], activity: [] };
  editingDesc = true;
  render();
  $('.drawer .dtitle').focus();
}
function removePanel() {
  document.querySelector('.scrim')?.remove();
  document.querySelector('.drawer')?.remove();
}
export function closeCard() {
  removePanel();
  card = null;
}
async function close() {
  if (dirty() && !(await confirmDialog('Discard changes?', 'Your edits to this card haven’t been saved.', 'Discard'))) return;
  const back = card?.archived ? `#/b/${card.boardId}/archive` : boardHash(card?.boardId ?? state.route.board);
  closeCard();
  go(back);
}

addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && card && document.querySelector('.drawer') && !document.querySelector('dialog[open]')) close();
});

// ---------- field inputs ----------
function input(f, v) {
  const name = `f${f.id}`;
  const val = v ?? '';
  switch (f.type) {
    case 'longtext': return `<textarea class="textarea" name="${name}" rows="3">${esc(val)}</textarea>`;
    case 'number': return `<input class="input" type="number" step="any" name="${name}" value="${esc(val)}">`;
    case 'date': return `<input class="input" type="date" name="${name}" value="${esc(val)}">`;
    case 'url': return `<input class="input" type="url" name="${name}" value="${esc(val)}" placeholder="https://">`;
    case 'image': return `<div class="imgfield"><input class="input" type="url" name="${name}" value="${esc(val)}" placeholder="https://… (a picture's web address)" data-img>
      ${imgHtml(val, 'dimg')}</div>`;
    case 'checkbox': return `<label class="check"><input type="checkbox" name="${name}"${v ? ' checked' : ''}> Yes</label>`;
    case 'checklist': return `<div class="cl" data-cl="${f.id}"><ul class="clitems">${clItems(v)}</ul>
      <input class="input cladd" placeholder="Add an item (Enter)" maxlength="300" aria-label="Add an item to ${esc(f.name)}"></div>`;
    case 'select': {
      const opts = [...f.options, ...(v != null && !f.options.includes(v) ? [v] : [])];
      return `<select class="select" name="${name}"><option value="">–</option>${opts.map((o) => `<option${o === v ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
    }
    case 'multiselect': return `<div class="ms" data-ms="${f.id}">${f.options.map((o) => `<label class="check"><input type="checkbox" value="${esc(o)}"${(v || []).includes(o) ? ' checked' : ''}> ${esc(o)}</label>`).join('')}</div>`;
    default: return `<input class="input" name="${name}" value="${esc(val)}" maxlength="1000">`;
  }
}
// A checklist: each item a tick (saved straight away), its text, move up / down and remove (saved with Save).
const clItem = (it) => `<li><input type="checkbox" data-cl-tick${it.done ? ' checked' : ''} aria-label="Done">
  <input class="input clt${it.done ? ' done' : ''}" value="${esc(it.text)}" maxlength="300" aria-label="Item">
  <button class="iconbtn" data-clb="up" title="Move up">${I.up}</button><button class="iconbtn" data-clb="down" title="Move down">${I.down}</button>
  <button class="iconbtn" data-clb="del" title="Remove">${I.close}</button></li>`;
const clItems = (v) => (v || []).map(clItem).join('');
function readField(f) {
  const d = $('.drawer');
  if (f.type === 'checklist') { // a half-typed new item counts too, so Save doesn't lose it
    const box = d.querySelector(`[data-cl="${f.id}"]`);
    const items = [...box.querySelectorAll('.clitems li')].map((li) => ({ text: li.querySelector('.clt').value.trim(), done: li.querySelector('[data-cl-tick]').checked }));
    const extra = box.querySelector('.cladd').value.trim();
    if (extra) items.push({ text: extra, done: false });
    return items.filter((it) => it.text);
  }
  if (f.type === 'multiselect') return [...d.querySelectorAll(`[data-ms="${f.id}"] input:checked`)].map((x) => x.value);
  const el = d.querySelector(`[name="f${f.id}"]`);
  if (f.type === 'checkbox') return el.checked;
  if (f.type === 'number') return el.value === '' ? null : Number(el.value);
  return el.value === '' ? null : el.value;
}
const live = () => board.fields.filter((f) => !f.retired);
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null) || ((a == null || (Array.isArray(a) && !a.length)) && (b == null || b === false || (Array.isArray(b) && !b.length)));

// What's changed in the form compared with the card as loaded.
function changes() {
  const d = $('.drawer');
  if (!d || !card) return {};
  const out = {};
  const title = $('.dtitle', d).value.trim();
  if (title !== card.title) out.title = title;
  const desc = $('[name=description]', d);
  if (desc && desc.value.trim() !== card.description) out.description = desc.value;
  const xid = $('[name=externalId]', d).value.trim();
  if (xid !== (card.externalId ?? '')) out.externalId = xid || null;
  const fields = {};
  for (const f of live()) {
    const v = readField(f);
    if (!same(card.fields[f.id], v)) fields[f.id] = f.type === 'checkbox' && !v ? null : v;
  }
  if (Object.keys(fields).length) out.fields = fields;
  return out;
}
const dirty = () => Object.keys(changes()).length > 0;

// ---------- render ----------
function render() {
  removePanel();
  const c = card;
  const opt = (list, sel) => list.map((x) => `<option value="${x.id}"${x.id === sel ? ' selected' : ''}>${esc(x.name)}</option>`).join('');
  const retiredWithValues = board.fields.filter((f) => f.retired && c.fields[f.id] != null);
  const show = (f, v) => (f.type === 'date' ? day(v) : f.type === 'checklist' ? `${v.filter((x) => x.done).length}/${v.length} done`
    : Array.isArray(v) ? v.join(', ') : String(v));
  document.body.insertAdjacentHTML('beforeend', `<div class="scrim"></div>
  <aside class="drawer" aria-label="Card">
    <div class="dscroll">
      <div class="dhead"><span>${esc(board.name)}${c.archived ? ' · <b>archived</b>' : ''}${c.isNew ? ' · <b>new card</b>' : ''}</span>
        <button class="iconbtn" data-act="close" aria-label="Close">${I.close}</button></div>
      <div class="conflict"></div>
      <label class="dlabel req" for="dtitle">Title</label>
      <textarea class="dtitle" id="dtitle" rows="1" maxlength="300" placeholder="Card title">${esc(c.title)}</textarea>
      <div class="dplace">
        <label>${esc(board.stageLabel || 'Stage')} <select class="select" name="stage"${c.archived ? ' disabled' : ''}>${opt(board.stages, c.stageId)}</select></label>
        ${board.lanes.length ? `<label>${esc(board.laneLabel || 'Lane')} <select class="select" name="lane"${c.archived ? ' disabled' : ''}>${opt(board.lanes, c.laneId)}</select></label>` : ''}
      </div>
      <div class="dfields">
        ${live().map((f) => `<label class="${f.required ? 'req' : ''}" for="f${f.id}">${esc(f.name)}</label><div>${input(f, c.fields[f.id])}</div>`).join('')}
        <label>External id</label><div><input class="input" name="externalId" value="${esc(c.externalId ?? '')}" placeholder="optional: an MCP client's own key" style="font-family:var(--mono)"></div>
        ${retiredWithValues.map((f) => `<label class="muted">${esc(f.name)} (retired)</label><div class="muted">${esc(show(f, c.fields[f.id]))}</div>`).join('')}
      </div>
      <h4>Description ${editingDesc ? '' : '<button class="btn small" data-act="edit-desc">Edit</button>'}</h4>
      ${editingDesc
        ? `<textarea class="textarea" name="description" rows="6" placeholder="Markdown: **bold**, *italic*, - lists, [links](https://…)">${esc(c.description)}</textarea>`
        : `<div class="md">${c.description ? md(c.description) : '<p class="muted">No description.</p>'}</div>`}
      ${c.isNew ? '' : `<h4>Comments</h4>
      <ul class="list comments">${c.commentList.map((m) => `<li>${actorHtml(m.actor)} <span class="when">${when(m.at)}</span><p>${esc(m.body)}</p></li>`).join('')}</ul>
      <textarea class="textarea" name="comment" rows="2" placeholder="Add a comment"></textarea>
      <div style="margin-top:6px"><button class="btn small" data-act="comment">Comment</button></div>
      <h4>Activity</h4>
      <ul class="list activity">${c.activity.map((a) => `<li><span class="when">${when(a.at)}</span> ${actorHtml(a.actor)} ${activityText(a)}</li>`).join('')}</ul>
      <p class="dmeta">Version ${c.version} · created ${when(c.createdAt)} · updated ${when(c.updatedAt)}</p>`}
    </div>
    <div class="dfoot">${c.isNew ? `
      <button class="btn primary" data-act="save">Add card</button>
      <button class="btn" data-act="close">Cancel</button>` : `
      <button class="btn primary" data-act="save" disabled>Save</button>
      <button class="btn" data-act="revert" disabled>Undo changes</button>
      <span class="spacer"></span>
      ${c.archived ? '<button class="btn" data-act="restore">Restore</button>' : '<button class="btn" data-act="archive">Archive</button>'}
      <button class="iconbtn" data-act="delete" title="Delete card" aria-label="Delete card">${I.trash}</button>`}
    </div>
  </aside>`);
  wire();
}

function wire() {
  const d = $('.drawer');
  const title = $('.dtitle', d);
  const fit = () => { title.style.height = 'auto'; title.style.height = `${title.scrollHeight + title.offsetHeight - title.clientHeight}px`; };
  fit();
  title.addEventListener('input', fit);
  title.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } });
  const update = () => {
    if (card.isNew) return; // Add card stays clickable: it says what's missing
    const on = dirty();
    $('[data-act=save]', d).disabled = !on;
    const revert = $('[data-act=revert]', d);
    if (revert) revert.disabled = !on;
  };
  d.addEventListener('input', (e) => { if (e.target.name !== 'comment') update(); });
  d.addEventListener('change', (e) => { // an image field's preview follows its address
    if (e.target.matches('[data-img]')) e.target.nextElementSibling.src = /^https?:\/\//.test(e.target.value.trim()) ? e.target.value.trim() : '';
  });
  d.addEventListener('change', update);
  $('.scrim').onclick = close;

  d.addEventListener('keydown', (e) => { // Enter in "add an item" adds it to the list
    if (e.key !== 'Enter' || !e.target.matches('.cladd')) return;
    e.preventDefault();
    const text = e.target.value.trim();
    if (!text) return;
    e.target.previousElementSibling.insertAdjacentHTML('beforeend', clItem({ text, done: false }));
    e.target.value = '';
    update();
  });
  d.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-clb]');
    if (!btn) return;
    const li = btn.closest('li');
    if (btn.dataset.clb === 'del') li.remove();
    else if (btn.dataset.clb === 'up' && li.previousElementSibling) li.previousElementSibling.before(li);
    else if (btn.dataset.clb === 'down' && li.nextElementSibling) li.nextElementSibling.after(li);
    update();
  });
  d.addEventListener('change', (e) => {
    if (!e.target.matches('[data-cl-tick]')) return;
    e.target.nextElementSibling.classList.toggle('done', e.target.checked);
    if (card.isNew) return update(); // saved with the new card
    tick(board.fields.find((f) => f.id === Number(e.target.closest('.cl').dataset.cl)));
  });

  d.addEventListener('click', async (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (!act) return;
    if (act === 'close') return close();
    if (act === 'save') return save();
    if (act === 'revert') return render();
    if (act === 'edit-desc') {
      const keep = changes();
      editingDesc = true;
      render();
      restore(keep);
      return $('[name=description]').focus();
    }
    if (act === 'comment') return comment();
    try {
      if (act === 'archive') {
        await api('POST', `cards/${card.id}/archive`, { version: card.version });
        toast('Card archived');
        const back = boardHash(card.boardId);
        closeCard();
        go(back);
        return loadBoard().catch(() => {});
      }
      if (act === 'restore') {
        card = await api('POST', `cards/${card.id}/restore`);
        toast('Card restored to the board');
        return openCard(card.id);
      }
      if (act === 'delete') {
        if (!(await confirmDialog('Delete this card?', `<b>${esc(card.title)}</b> and its comments go for good. Archive it instead to keep it.`))) return;
        await api('DELETE', `cards/${card.id}?confirm=1`);
        toast('Card deleted');
        const back = card.archived ? `#/b/${card.boardId}/archive` : boardHash(card.boardId);
        closeCard();
        go(back);
      }
    } catch (err) { handle(err); }
  });

  for (const sel of ['stage', 'lane']) {
    const el = $(`[name=${sel}]`, d);
    if (!el) continue;
    el.onchange = async () => {
      if (card.isNew) { card[`${sel}Id`] = Number(el.value); card.index = undefined; return; } // placed when it's made
      const keep = changes();
      try {
        const moved = await api('POST', `cards/${card.id}/move`, { [sel]: Number(el.value), version: card.version });
        card = await api('GET', `cards/${moved.id}`);
        render();
        restore(keep);
        loadBoard().catch(() => {});
      } catch (err) { handle(err); }
    };
  }
}

// Put unsaved edits back after a re-render (e.g. after a move or opening the description editor).
function restore(keep) {
  const d = $('.drawer');
  if (keep.title !== undefined) $('.dtitle', d).value = keep.title;
  if (keep.externalId !== undefined) $('[name=externalId]', d).value = keep.externalId ?? '';
  if (keep.description !== undefined && $('[name=description]', d)) $('[name=description]', d).value = keep.description;
  for (const [fid, v] of Object.entries(keep.fields ?? {})) {
    const f = board.fields.find((x) => x.id === Number(fid));
    if (f.type === 'multiselect') d.querySelectorAll(`[data-ms="${f.id}"] input`).forEach((x) => { x.checked = (v || []).includes(x.value); });
    else if (f.type === 'checkbox') d.querySelector(`[name="f${f.id}"]`).checked = !!v;
    else if (f.type === 'checklist') d.querySelector(`[data-cl="${f.id}"] .clitems`).innerHTML = clItems(v);
    else d.querySelector(`[name="f${f.id}"]`).value = v ?? '';
  }
  d.dispatchEvent(new Event('change'));
}

async function save() {
  const body = changes();
  if (card.isNew) return create(body);
  if (!Object.keys(body).length) return;
  try {
    await api('PATCH', `cards/${card.id}`, { ...body, version: card.version });
    card = await api('GET', `cards/${card.id}`);
    editingDesc = false;
    render();
    toast('Saved');
    if (!card.archived) loadBoard().catch(() => {});
  } catch (err) { handle(err); }
}

const empty = (v) => v == null || v === false || v === '' || (Array.isArray(v) && !v.length);
async function create(body) {
  const d = $('.drawer');
  d.querySelectorAll('.missing').forEach((el) => el.classList.remove('missing'));
  const missing = live().filter((f) => f.required && empty(readField(f)));
  if (!body.title) { $('.dtitle', d).classList.add('missing'); $('.dlabel', d).classList.add('missing'); }
  missing.forEach((f) => d.querySelector(`.dfields label[for="f${f.id}"]`)?.classList.add('missing'));
  if (!body.title || missing.length) {
    toast(`Still needed: ${[...(body.title ? [] : ['a title']), ...missing.map((f) => f.name)].join(', ')}`);
    return (d.querySelector('.missing') ?? $('.dtitle', d)).scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
  const fields = Object.fromEntries(Object.entries(body.fields ?? {}).filter(([, v]) => v != null));
  try {
    const made = await api('POST', `boards/${card.boardId}/cards`, {
      title: body.title, stage: card.stageId, lane: card.laneId ?? undefined, description: body.description,
      externalId: body.externalId ?? undefined, fields, index: card.index,
    });
    toast(made.upserted ? 'A card with that external id was already on the board: updated it instead' : 'Card added');
    const back = boardHash(card.boardId);
    closeCard();
    go(back);
    loadBoard().catch(() => {});
  } catch (err) { fail(err); }
}

// Ticking a checklist item saves that checklist straight away (as it stands in the panel); other edits stay unsaved.
async function tick(f) {
  const keep = changes();
  const value = readField(f);
  if (keep.fields) { delete keep.fields[f.id]; if (!Object.keys(keep.fields).length) delete keep.fields; }
  try {
    await api('PATCH', `cards/${card.id}`, { fields: { [f.id]: value.length ? value : null }, version: card.version });
    card = await api('GET', `cards/${card.id}`);
    render();
    restore(keep);
    if (!card.archived) loadBoard().catch(() => {});
  } catch (err) { handle(err); }
}

async function comment() {
  const el = $('.drawer [name=comment]');
  const text = el.value.trim();
  if (!text) return el.focus();
  const keep = changes();
  try {
    card = await api('POST', `cards/${card.id}/comments`, { body: text });
    render();
    restore(keep);
    if (!card.archived) loadBoard().catch(() => {});
  } catch (err) { handle(err); }
}

function handle(err) {
  if (err.status !== 409) return fail(err);
  $('.drawer .conflict').innerHTML = `<div class="banner" role="alert">This card changed since you opened it.
    <button class="btn small" data-act="reload">Reload it</button></div>`;
  $('.drawer [data-act=reload]').onclick = () => openCard(card.id);
}
