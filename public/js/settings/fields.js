// Card fields: one line each, opening its editor underneath, one at a time, with retired fields folded away below them.
// Then what cards show: which fields at each card size.
import { $, api, esc, I, fail, dialog, confirmDialog } from '../util.js';
import { chip } from '../face.js';
import { panel, field, action, grip, sortable, saver, swatch, COLOURS, SIZE_NAMES } from './parts.js';

const TYPES = { text: 'Text', longtext: 'Long text', number: 'Number', date: 'Date', select: 'Select', multiselect: 'Multi-select', link: 'Link', image: 'Image', checkbox: 'Checkbox', checklist: 'Checklist' };
const splitOpts = (s) => s.split(',').map((x) => x.trim()).filter(Boolean);

let openField = null; // the open field's id: kept while the page redraws after each save
let retiredOpen = false;

// How a select field's chips are coloured, in one row: grey (none), one of the six field colours, or each option its own
// colour (the striped swatch).
const colourPicker = (f) => {
  const sw = (mode, label, c) => swatch({ label, colour: c, kind: mode === 'field' ? '' : mode,
    on: f.colourMode === mode && (mode !== 'field' || f.fieldColour === c), attrs: `data-act="colour" data-mode="${mode}"${c ? ` data-c="${c}"` : ''}` });
  return `<span class="swatches" role="group" aria-label="Chip colour">${sw('none', 'Grey: no colour')}${
    COLOURS.map((c) => sw('field', `Every chip in colour ${c}`, c)).join('')}${sw('option', 'Each option its own colour')}</span>`;
};
const dot = (f) => {
  if (!f.options) return '<span class="dot"></span>';
  return f.colourMode === 'field' ? `<span class="dot" style="background:var(--c${f.fieldColour ?? 1})"></span>` : `<span class="dot ${f.colourMode}"></span>`;
};
const summary = (f) => [f.required && 'Required',
  f.options && `${f.options.length} option${f.options.length === 1 ? '' : 's'}`].filter(Boolean).join(' · ');
const tick = (act, label, on, help) => `<label class="check"><input type="checkbox" data-act="${act}"${on ? ' checked' : ''}> ${label}</label><span class="help">${help}</span>`;

// A row per field, a column per card size, a tick where that size shows the field.
const showTable = (fields) => `<table class="shows"><thead><tr><td></td>${Object.values(SIZE_NAMES).map((t) => `<th scope="col">${t}</th>`).join('')}</tr></thead>
  <tbody>${fields.map((f) => `<tr data-id="${f.id}"><th scope="row">${esc(f.name)}</th>${Object.entries(SIZE_NAMES).map(([v, t]) => `<td><label><input type="checkbox" value="${v}" aria-label="${esc(f.name)} on ${t.toLowerCase()} cards"${f.showOn.includes(v) ? ' checked' : ''}></label></td>`).join('')}</tr>`).join('')}</tbody></table>`;

const fieldRow = (f, i, n) => {
  const open = f.id === openField;
  return `<li data-id="${f.id}" class="${open ? 'open' : ''}">
    <div class="fline">${grip(n)}<button type="button" class="frow" data-act="toggle" aria-expanded="${open}" aria-controls="field-${f.id}">
      ${dot(f)}<span class="fname">${esc(f.name)}</span><span class="type">${TYPES[f.type]}</span>
      <span class="fsum">${summary(f)}</span><span class="chev">${I.caret}</span></button></div>
    <div class="fedit" id="field-${f.id}"${open ? '' : ' hidden'}>
      ${field('Name', `<input class="input" data-act="name" value="${esc(f.name)}" maxlength="60">`)}
      ${f.options ? `${field('Options', `<input class="input" data-act="options" value="${esc(f.options.join(', '))}">`, 'Separate them with commas.')}
      <div class="line"><b>Colour</b>${colourPicker(f)}</div>
      <div class="line chips"><b>Preview</b>${f.options.map((o) => chip(f, o)).join('')}</div>` : ''}
      ${f.type === 'image' ? field('Picture size', `<select class="select" data-act="picture">${Object.entries(SIZE_NAMES).map(([v, t]) => `<option value="${v}"${f.pictureSize === v ? ' selected' : ''}>${t}</option>`).join('')}</select>`, 'On every card that shows it: 40 pixels wide, 72, or up to half the card (160 at most).') : ''}
      <div class="ticklist">${tick('required', 'Required', f.required, 'New cards can’t be added without it.')}</div>
      <div class="line"><button type="button" class="btn small" data-act="up"${i === 0 ? ' disabled' : ''}>Move up</button>
        <button type="button" class="btn small" data-act="down"${i === n - 1 ? ' disabled' : ''}>Move down</button></div>
      ${action('<button type="button" class="btn small danger" data-act="retire">Retire field</button>', 'Hides the field but keeps its values. You can bring it back.')}
    </div></li>`;
};

export function renderFields(main, { b, redraw }) {
  const live = b.fields.filter((f) => !f.retired);
  const retired = b.fields.filter((f) => f.retired);
  main.innerHTML = panel('Card fields', 'What each card holds besides its title and description, such as a priority or a due date. Click a field to change it.',
    `${live.length ? `<ul class="flist">${live.map((f, i) => fieldRow(f, i, live.length)).join('')}</ul>` : ''}
    <form class="addrow" id="add-field">
      <input class="input" name="name" placeholder="New field" maxlength="60" required>
      <label>Type <select class="select" name="type">${Object.entries(TYPES).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
      <input class="input" name="options" placeholder="Options, separated by commas" hidden>
      <button class="btn">${I.plus} Add field</button>
    </form>
    <p class="help">A field’s type is fixed once it’s added. To change it, retire the field and add a new one.</p>
    ${retired.length ? `<details class="retired"${retiredOpen ? ' open' : ''}><summary>Retired fields (${retired.length})</summary>
      <p class="help">Hidden, with their values kept. Deleting one removes its values from every card.</p>
      <ul class="items">${retired.map((f) => `<li data-id="${f.id}"><span class="rname">${esc(f.name)}</span><span class="type">${TYPES[f.type]}</span>
        <button class="btn small" data-act="unretire">Bring back</button><button class="btn small danger" data-act="delete">Delete</button></li>`).join('')}</ul></details>` : ''}`, 'data-kind="fields"')
    + (live.length ? panel('What cards show', ['Tick the fields to show on the board at each card size. The title always shows, and opening a card shows everything.',
      'Cards show their fields in the order above, with any picture beside the title.',
      'When Small has one short field or none, small cards are a list: one line each.'], showTable(live), 'data-kind="shows"') : '');

  const run = saver(redraw);
  const url = (f) => `boards/${b.id}/fields/${f.id}`;
  const patch = (f, body, msg) => run(() => api('PATCH', url(f), body), msg);
  const of = (el) => b.fields.find((f) => f.id === Number(el.closest('li')?.dataset.id));
  // A place among the fields shown, as one among all of them: the retired ones are listed apart.
  const place = (f, to) => patch(f, { position: b.fields.indexOf(live[to]) });
  const list = $('.flist', main);
  if (list) sortable(list, (li, to) => place(of(li), to));

  const section = $('section', main);
  section.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.closest('.fedit') && e.target.matches('.input')) { e.preventDefault(); e.target.blur(); } });
  section.addEventListener('focusout', (e) => {
    if (e.target.dataset.act !== 'name') return;
    const f = of(e.target), name = e.target.value.trim();
    if (!name) e.target.value = f.name;
    else if (name !== f.name) patch(f, { name });
  });
  section.addEventListener('change', (e) => {
    const f = of(e.target), act = e.target.dataset.act;
    if (act === 'required') patch(f, { required: e.target.checked });
    if (act === 'picture') patch(f, { pictureSize: e.target.value });
    if (act === 'options') changeOptions(f, splitOpts(e.target.value), url(f), run);
  });
  section.addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-act]');
    if (!btn) return;
    const f = of(btn), act = btn.dataset.act;
    if (act === 'toggle') {
      openField = openField === f.id ? null : f.id;
      for (const row of list.children) {
        const open = Number(row.dataset.id) === openField;
        row.classList.toggle('open', open);
        $('.frow', row).setAttribute('aria-expanded', open);
        $('.fedit', row).hidden = !open;
      }
    }
    if (act === 'colour') patch(f, { colourMode: btn.dataset.mode, ...(btn.dataset.c ? { fieldColour: Number(btn.dataset.c) } : {}) });
    if (act === 'up') place(f, live.indexOf(f) - 1);
    if (act === 'down') place(f, live.indexOf(f) + 1);
    if (act === 'retire') patch(f, { retired: true }, `${f.name} retired`);
    if (act === 'unretire') patch(f, { retired: false });
    if (act === 'delete' && await confirmDialog(`Delete ${f.name}?`, 'Its value is removed from every card. This can’t be undone.')) {
      run(() => api('DELETE', `${url(f)}?confirm=1`), `${f.name} deleted`);
    }
  });
  const shows = $('.shows', main);
  if (shows) {
    shows.onchange = (e) => {
      const row = e.target.closest('tr');
      const at = `tr[data-id="${row.dataset.id}"] [value="${e.target.value}"]`;
      patch(b.fields.find((f) => f.id === Number(row.dataset.id)), { showOn: [...row.querySelectorAll(':checked')].map((x) => x.value) })
        .then(() => { if (document.activeElement === document.body) $(at, main)?.focus({ preventScroll: true }); }); // redrawn: carry on from the same tick
    };
  }
  const folded = $('details.retired', main);
  if (folded) folded.ontoggle = () => { retiredOpen = folded.open; };

  const add = $('#add-field', main).elements;
  add.type.onchange = () => { add.options.hidden = !['select', 'multiselect'].includes(add.type.value); add.options.required = !add.options.hidden; };
  $('#add-field', main).onsubmit = (e) => {
    e.preventDefault();
    run(() => api('POST', `boards/${b.id}/fields`, { name: add.name.value, type: add.type.value, ...(add.options.hidden ? {} : { options: splitOpts(add.options.value) }) }));
  };
}

// A select field's options. If options that cards hold are gone, ask per option: rename it to one of the new options
// (the cards follow) or clear it from the cards. An option edited in place is offered as the rename.
async function changeOptions(f, options, url, run) {
  try {
    await api('PATCH', url, { options });
    return run(async () => {});
  } catch (e) {
    if (!e.data?.inUse) return fail(e);
    const gone = Object.entries(e.data.inUse);
    const guess = (o) => { const n = options[f.options.indexOf(o)]; return n && !f.options.includes(n) ? n : ''; };
    const v = await dialog({
      title: 'Options still on cards', ok: 'Save options',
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
