// The card panel. A card opens to be read; stage, lane, ticks and comments work from there and save straight away. Edit
// turns it into a form, where nothing changes until Save. A new card is that form, and is only made when it's saved.
// Every save sends the card's version; if someone else changed the card since it was opened, the save is refused and
// the panel offers a reload. A card being read follows changes made elsewhere by itself (refreshCard, called by board.js).
import { $, api, esc, I, md, when, day, actorHtml, historyText, toast, fail, confirmDialog } from './util.js';
import { state, visit } from './state.js';
import { go, boardHash, settingsHash } from './nav.js';
import { imgHtml, chip, stripeFor, stripeOf } from './face.js';

let card = null; // the card as last loaded or saved
let board = null;
let editing = false; // the form is open (always, for a new card)
let home = '#/'; // where closing the card goes: the board, or the archive
export const editingCard = () => !!card && editing;
const changed = () => dispatchEvent(new Event('ema:card-changed')); // board.js redraws the board

export async function openCard(id) {
  const still = visit();
  try {
    const c = await api('GET', `cards/${id}`);
    const b = state.view?.board?.id === c.boardId ? state.view.board : await api('GET', `boards/${c.boardId}`);
    if (!still()) return; // gone to another page meanwhile
    card = c;
    board = b;
    home = c.archived ? settingsHash(b.id, 'archived') : boardHash(b.id);
    editing = false;
    render();
  } catch (e) {
    if (!still()) return;
    fail(e);
    go(boardHash(state.route.board));
  }
}
// A new card: the panel opens empty in the stage and lane it was added from; Save makes it.
export function newCard(b, { stage, lane, index }) {
  board = b;
  home = boardHash(b.id);
  card = { isNew: true, id: null, boardId: b.id, title: '', description: '', clientCardId: null, fields: {}, stageId: stage,
    laneId: lane ?? b.lanes[0].id, index, archived: false, version: 0, commentList: [], history: [] };
  editing = true;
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
const discard = async () => !dirty() || confirmDialog('Discard changes?', 'Your edits to this card haven’t been saved.', 'Discard');
async function close() {
  if (!(await discard())) return;
  closeCard();
  go(home);
}

// ---------- live updates ----------
// A save is on its way (and loads the card again itself): a refresh has to wait, or it would put the old card back.
let saving = 0;
let missed = false;
async function hold(fn) {
  saving++;
  try { return await fn(); } finally { if (!--saving && missed) { missed = false; refreshCard(); } }
}
// Something on the board changed: brings the card up to date if it was this one. A form is left as it is, but says so.
export async function refreshCard() {
  if (!card || card.isNew) return;
  const { id } = card;
  let c = null;
  if (!saving) {
    try { c = await api('GET', `cards/${id}?live=1`); } catch (e) {
      if (e.status !== 404 || card?.id !== id || editing || saving) return;
      toast('This card has been deleted');
      closeCard();
      return go(home);
    }
  }
  if (saving) { missed = true; return; }
  if (card?.id !== id || c.version < card.version) return;
  if (editing) { if (c.version !== card.version) conflict(); return; }
  const b = state.view?.board.id === c.boardId ? state.view.board : board;
  if (JSON.stringify([c, b]) === JSON.stringify([card, board])) return;
  card = c;
  board = b;
  render();
}

addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !card || !document.querySelector('.drawer') || document.querySelector('dialog[open]')) return;
  e.preventDefault(); // or the same key press also dismisses the question it opens
  if (editing && !card.isNew) leaveForm(); else close();
});
function edit() {
  editing = true;
  render();
  if (matchMedia('(hover: hover)').matches) $('.drawer .dtitle').focus(); // not on a phone: the keyboard would cover the form
}
function read() { // back from the form to the card
  editing = false;
  render();
  $('.drawer [data-act=edit]').focus();
}
function cancel() { read(); refreshCard(); } // it may have changed while the form was open
async function leaveForm() { if (await discard()) cancel(); }

// ---------- field inputs ----------
function input(f, v) {
  const name = `f${f.id}`;
  const val = v ?? '';
  switch (f.type) {
    case 'longtext': return `<textarea class="textarea" id="${name}" name="${name}" rows="3">${esc(val)}</textarea>`;
    case 'number': return `<input class="input" type="number" step="any" id="${name}" name="${name}" value="${esc(val)}">`;
    case 'date': return `<input class="input" type="date" id="${name}" name="${name}" value="${esc(val)}">`;
    case 'link': return `<input class="input" type="url" id="${name}" name="${name}" value="${esc(val)}" placeholder="https://">`;
    case 'image': return `<div class="imgfield"><input class="input" type="url" id="${name}" name="${name}" value="${esc(val)}" placeholder="https://… (a picture's web address)" data-img>
      ${imgHtml(val, 'dimg')}</div>`;
    case 'checkbox': return `<label class="check"><input type="checkbox" id="${name}" name="${name}"${v ? ' checked' : ''}> Yes</label>`;
    case 'checklist': return `<div class="cl" data-cl="${f.id}"><ul class="clitems">${clItems(v)}</ul>
      <input class="input cladd" id="${name}" placeholder="Add an item (Enter)" maxlength="300" aria-label="Add an item to ${esc(f.name)}"></div>`;
    case 'select': {
      const opts = [...f.options, ...(v != null && !f.options.includes(v) ? [v] : [])];
      return `<select class="select" id="${name}" name="${name}"><option value="">–</option>${opts.map((o) => `<option${o === v ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
    }
    case 'multiselect': return `<div class="ms" data-ms="${f.id}">${f.options.map((o) => `<label class="check"><input type="checkbox" value="${esc(o)}"${(v || []).includes(o) ? ' checked' : ''}>${chip(f, o)}</label>`).join('')}</div>`;
    default: return `<input class="input" id="${name}" name="${name}" value="${esc(val)}" maxlength="1000">`;
  }
}
// A checklist in the form: each item a tick, its text, move up / down and remove.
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
  if (!d || !card || !editing) return {};
  const out = {};
  const title = $('.dtitle', d).value.trim();
  if (title !== card.title) out.title = title;
  const desc = $('[name=description]', d).value;
  if (desc.trim() !== card.description) out.description = desc;
  const fields = {};
  for (const f of live()) {
    const v = readField(f);
    if (!same(card.fields[f.id], v)) fields[f.id] = f.type === 'checkbox' && !v ? null : v;
  }
  if (Object.keys(fields).length) out.fields = fields;
  return out;
}
// The stage and lane picked in the form, if they differ from where the card is.
function placed() {
  const out = {};
  if (!editing || card.isNew) return out; // a new card is placed when it's made
  for (const k of ['stage', 'lane']) {
    const el = $(`.drawer [name=${k}]`);
    if (el && Number(el.value) !== card[`${k}Id`]) out[k] = Number(el.value);
  }
  return out;
}
const dirty = () => Object.keys(changes()).length > 0 || Object.keys(placed()).length > 0;

// ---------- render ----------
// Stage or lane: a pill showing its name, with the real picker laid over it, unseen, so one click opens the list.
const pillStyle = (x) => (x.colour ? `--pc:var(--c${x.colour})` : '');
function pill(name, label, list, sel) {
  const now = list.find((x) => x.id === sel) ?? list[0];
  return `<span class="pill ${name}" style="${pillStyle(now)}"><span>${esc(now.name)}</span>${I.caret}
    <select name="${name}" aria-label="${label}" title="${label}"${card.archived ? ' disabled' : ''}>${list.map((x) => `<option value="${x.id}"${x.id === sel ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select></span>`;
}
const places = () => `<div class="places">${pill('stage', 'Stage', board.stages, card.stageId)}
  ${board.lanes.length > 1 ? pill('lane', 'Lane', board.lanes, card.laneId) : ''}</div>`;
const isLong = (f) => f.type === 'longtext' || f.type === 'checklist'; // under a heading of its own, the full width

// The card as a form.
function formHtml() {
  const c = card;
  const short = live().filter((f) => !isLong(f));
  const label = (f) => `<label class="${f.required ? 'req' : ''}" for="f${f.id}">${esc(f.name)}</label>`;
  return `<label class="dlabel req" for="dtitle">Title</label>
    <textarea class="dtitle" id="dtitle" rows="1" maxlength="300" placeholder="Card title">${esc(c.title)}</textarea>
    ${places()}
    ${short.length ? `<div class="dfields">${short.map((f) => `${label(f)}<div>${input(f, c.fields[f.id])}</div>`).join('')}</div>` : ''}
    ${live().filter(isLong).map((f) => `<h4>${label(f)}</h4>${input(f, c.fields[f.id])}`).join('')}
    <h4><label for="ddesc">Description</label></h4>
    <textarea class="textarea" id="ddesc" name="description" rows="5" placeholder="Markdown: **bold**, *italic*, - lists, [links](https://…)">${esc(c.description)}</textarea>`;
}

// The card to read: only what's filled in (and checkboxes, which can be ticked here).
function linkHtml(v) {
  return /^https?:\/\//i.test(v) ? `<a href="${esc(v)}" target="_blank" rel="noopener noreferrer">${esc(v.replace(/^https?:\/\//i, '').replace(/\/$/, ''))}</a>` : esc(v);
}
function valueHtml(f, v) {
  switch (f.type) {
    case 'select': return chip(f, v);
    case 'multiselect': return v.map((o) => chip(f, o)).join(' ');
    case 'date': return day(v);
    case 'checkbox': return f.retired ? 'Yes' : `<label class="check"><input type="checkbox" data-yes="${f.id}"${v ? ' checked' : ''} aria-label="${esc(f.name)}"> Yes</label>`;
    case 'checklist': return `${v.filter((x) => x.done).length}/${v.length} done`;
    case 'link': case 'image': return linkHtml(v);
    default: return esc(v);
  }
}
function longHtml(f, v) {
  if (f.type === 'longtext') return `<h4>${esc(f.name)}</h4><div class="md">${md(v)}</div>`;
  return `<h4>${esc(f.name)} <span class="n">${v.filter((x) => x.done).length}/${v.length}</span></h4>
    <ul class="ticklines">${v.map((it, i) => `<li><label${it.done ? ' class="done"' : ''}><input type="checkbox" data-tick="${f.id}" data-i="${i}"${it.done ? ' checked' : ''}> <span>${esc(it.text)}</span></label></li>`).join('')}</ul>`;
}
function readHtml() {
  const c = card;
  const has = (f) => !empty(c.fields[f.id]);
  const fields = live();
  const short = fields.filter((f) => !isLong(f) && f.type !== 'image' && (has(f) || f.type === 'checkbox'));
  const retired = board.fields.filter((f) => f.retired && has(f));
  return `<h2 class="ctitle">${esc(c.title)}</h2>
    ${places()}
    ${fields.filter((f) => f.type === 'image' && has(f)).map((f) => imgHtml(c.fields[f.id], 'cpic')).join('')}
    ${short.length + retired.length ? `<dl class="vals">
      ${short.map((f) => `<dt>${esc(f.name)}</dt><dd>${valueHtml(f, c.fields[f.id])}</dd>`).join('')}
      ${retired.map((f) => `<dt>${esc(f.name)} (retired)</dt><dd class="muted">${valueHtml(f, c.fields[f.id])}</dd>`).join('')}
    </dl>` : ''}
    ${fields.filter((f) => isLong(f) && has(f)).map((f) => longHtml(f, c.fields[f.id])).join('')}
    ${c.description ? `<h4>Description</h4><div class="md">${md(c.description)}</div>` : ''}
    <h4>Comments</h4>
    <ul class="list comments">${c.commentList.map((m) => `<li>${actorHtml(m.actor)} <span class="when">${when(m.at)}</span><p>${esc(m.body)}</p></li>`).join('')}</ul>
    <textarea class="textarea" name="comment" rows="1" placeholder="Add a comment" aria-label="Add a comment"></textarea>
    <div style="margin-top:6px"><button class="btn small" data-act="comment">Comment</button></div>
    <details class="more"><summary>History and details</summary>
      <ul class="list historylines">${c.history.map((a) => `<li><span class="when">${when(a.at)}</span> ${actorHtml(a.actor)} ${historyText(a)}</li>`).join('')}</ul>
      ${c.clientCardId ? `<p class="dmeta">MCP client’s id for this card: <code>${esc(c.clientCardId)}</code></p>` : ''}
      <p class="dmeta">Created ${when(c.createdAt)} · updated ${when(c.updatedAt)}</p>
    </details>`;
}

function render() {
  // Redrawing the card being read (a tick, a move, a comment) keeps the place, the focus, an open history and a half-typed comment.
  const was = $('.drawer');
  const controls = (el) => [...el.querySelectorAll('input, select, textarea, button, summary')];
  const keep = was && !editing && $('.ctitle', was) && Number(was.dataset.id) === card.id
    ? { top: $('.dscroll', was).scrollTop, open: $('details.more', was).open, comment: $('[name=comment]', was).value,
      focus: controls(was).indexOf(document.activeElement) } : null;
  removePanel();
  const c = card;
  const stripe = stripeOf(stripeFor(board), c); // the line down its left: the card's own colour
  const foot = c.isNew ? `<button class="btn primary" data-act="save">Add card</button>
      <button class="btn" data-act="close">Cancel</button>`
    : editing ? `<button class="btn primary" data-act="save" disabled>Save</button>
      <button class="btn" data-act="cancel">Cancel</button>`
    : `<button class="btn primary" data-act="edit">Edit</button>
      <span class="spacer"></span>
      ${c.archived ? '<button class="btn" data-act="restore">Restore</button>' : '<button class="btn" data-act="archive">Archive</button>'}
      <button class="iconbtn" data-act="delete" title="Delete card" aria-label="Delete card">${I.trash}</button>`;
  document.body.insertAdjacentHTML('beforeend', `<div class="scrim"></div>
  <aside class="drawer${was ? ' still' : ''}" aria-label="Card" data-id="${c.id ?? ''}"${stripe ? ` style="--stripe:${stripe}"` : ''}>
    <div class="dscroll">
      <div class="dhead"><span>${esc(board.name)}${c.archived ? ' · <b>archived</b>' : ''}${c.isNew ? ' · <b>new card</b>' : ''}</span>
        <button class="iconbtn" data-act="close" aria-label="Close">${I.close}</button></div>
      <div class="conflict"></div>
      ${editing ? formHtml() : readHtml()}
    </div>
    <div class="dfoot">${foot}</div>
  </aside>`);
  if (keep) {
    $('.drawer details.more').open = keep.open;
    $('.drawer [name=comment]').value = keep.comment;
    controls($('.drawer'))[keep.focus]?.focus({ preventScroll: true });
    $('.drawer .dscroll').scrollTop = keep.top;
  }
  wire();
}

function wire() {
  const d = $('.drawer');
  $('.scrim').onclick = close;
  d.addEventListener('click', onAction);
  if (editing) wireForm(d); else wireRead(d);
}

function wireRead(d) {
  d.addEventListener('change', (e) => {
    const { yes, tick, i } = e.target.dataset;
    if (e.target.name === 'stage' || e.target.name === 'lane') {
      now(() => api('POST', `cards/${card.id}/move`, { [e.target.name]: Number(e.target.value), version: card.version }));
    } else if (yes) saveField(yes, e.target.checked || null);
    else if (tick) saveField(tick, card.fields[tick].map((it, n) => (n === Number(i) ? { ...it, done: e.target.checked } : it)));
  });
}
// A change made while reading saves straight away; one that's refused is put back as it was.
async function now(call) {
  try {
    await hold(async () => { await call(); card = await api('GET', `cards/${card.id}`); });
    render();
    if (!card.archived) changed();
  } catch (err) {
    render();
    if (err.status !== 409) return fail(err);
    toast('This card had just changed, so that wasn’t saved. Here it is now.', { error: true });
    refreshCard();
  }
}
const saveField = (id, value) => now(() => api('PATCH', `cards/${card.id}`, { fields: { [id]: value }, version: card.version }));

function wireForm(d) {
  const title = $('.dtitle', d);
  const fit = () => { title.style.height = 'auto'; title.style.height = `${title.scrollHeight + title.offsetHeight - title.clientHeight}px`; };
  fit();
  title.addEventListener('input', fit);
  title.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } });
  const update = () => { if (!card.isNew) $('[data-act=save]', d).disabled = !dirty(); }; // Add card stays clickable: it says what's missing
  d.addEventListener('input', update);
  d.addEventListener('change', (e) => {
    const el = e.target;
    if (el.matches('[data-img]')) el.nextElementSibling.src = /^https?:\/\//.test(el.value.trim()) ? el.value.trim() : ''; // the preview follows the address
    if (el.matches('[data-cl-tick]')) el.nextElementSibling.classList.toggle('done', el.checked);
    if (el.name === 'stage' || el.name === 'lane') {
      const to = board[`${el.name}s`].find((x) => x.id === Number(el.value));
      el.parentElement.style = pillStyle(to);
      el.parentElement.firstElementChild.textContent = to.name;
      if (card.isNew) { card[`${el.name}Id`] = to.id; card.index = undefined; }
    }
    update();
  });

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
}

async function onAction(e) {
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (!act) return;
  if (act === 'close') return close();
  if (act === 'edit') return edit();
  if (act === 'cancel') return cancel();
  if (act === 'save') return save();
  if (act === 'comment') return comment();
  try {
    if (act === 'archive') {
      await api('POST', `cards/${card.id}/archive`, { version: card.version });
      toast('Card archived');
      closeCard();
      go(home);
      return changed();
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
      closeCard();
      go(home);
    }
  } catch (err) { handle(err); }
}

async function save() {
  const body = changes();
  if (card.isNew) return create(body);
  const to = placed();
  if (!dirty()) return;
  try {
    await hold(async () => {
      let { version } = card;
      if (Object.keys(body).length) ({ version } = await api('PATCH', `cards/${card.id}`, { ...body, version }));
      if (Object.keys(to).length) await api('POST', `cards/${card.id}/move`, { ...to, version });
      card = await api('GET', `cards/${card.id}`);
    });
    read();
    toast('Saved');
    if (!card.archived) changed();
  } catch (err) { handle(err); }
}

const empty = (v) => v == null || v === false || v === '' || (Array.isArray(v) && !v.length);
async function create(body) {
  const d = $('.drawer');
  d.querySelectorAll('.missing').forEach((el) => el.classList.remove('missing'));
  const missing = live().filter((f) => f.required && empty(readField(f)));
  if (!body.title) { $('.dtitle', d).classList.add('missing'); $('.dlabel', d).classList.add('missing'); }
  missing.forEach((f) => d.querySelector(`label[for="f${f.id}"]`)?.classList.add('missing'));
  if (!body.title || missing.length) {
    toast(`Still needed: ${[...(body.title ? [] : ['a title']), ...missing.map((f) => f.name)].join(', ')}`);
    return (d.querySelector('.missing') ?? $('.dtitle', d)).scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
  const fields = Object.fromEntries(Object.entries(body.fields ?? {}).filter(([, v]) => v != null));
  try {
    await api('POST', `boards/${card.boardId}/cards`, {
      title: body.title, stage: card.stageId, lane: card.laneId ?? undefined, description: body.description,
      fields, index: card.index,
    });
    toast('Card added');
    closeCard();
    go(home);
    changed();
  } catch (err) { fail(err); }
}

async function comment() {
  const el = $('.drawer [name=comment]');
  const text = el.value.trim();
  if (!text) return el.focus();
  try {
    await hold(async () => { card = await api('POST', `cards/${card.id}/comments`, { body: text }); });
    el.value = '';
    render();
    if (!card.archived) changed();
  } catch (err) { handle(err); }
}

function handle(err) {
  if (err.status === 409) conflict(); else fail(err);
}
function conflict() {
  $('.drawer .conflict').innerHTML = `<div class="banner" role="alert">This card changed since you opened it.
    <button class="btn small" data-act="reload">Reload it</button></div>`;
  $('.drawer [data-act=reload]').onclick = () => openCard(card.id);
}
