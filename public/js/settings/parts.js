// What the settings pages share: their building blocks (card, field, action), icons, saving, and reordering a list by dragging.
import { esc, toast, fail, dialog } from '../util.js';
import { PALETTE } from '../face.js';

// ---------- building blocks ----------
// A titled card: what it's for (one or more lines), then its controls. `hint` and `body` are HTML.
export const panel = (title, hint, body, attrs = '') => `<section${attrs ? ` ${attrs}` : ''}><h2>${title}</h2>${[].concat(hint || []).map((p) => `<p class="hint">${p}</p>`).join('')}${body}</section>`;
// An input with its name above and, if it needs one, a line of help below.
export const field = (name, control, help = '') => `<label><b>${name}</b>${control}${help ? `<span class="help">${help}</span>` : ''}</label>`;
// A button (or a link) with what it does beside it.
export const action = (control, help) => `<div class="action">${control}<span class="help">${help}</span></div>`;

const svg = (d) => `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
export const icons = {
  sliders: svg('<path d="M2 4.5h7M12 4.5h2M2 11.5h2M7 11.5h7"/><circle cx="10.5" cy="4.5" r="1.5"/><circle cx="5.5" cy="11.5" r="1.5"/>'),
  stages: svg('<rect x="2" y="2.5" width="3.2" height="11" rx=".8"/><rect x="6.4" y="2.5" width="3.2" height="8" rx=".8"/><rect x="10.8" y="2.5" width="3.2" height="5" rx=".8"/>'),
  lanes: svg('<rect x="2" y="2.5" width="12" height="4" rx=".8"/><rect x="2" y="9.5" width="12" height="4" rx=".8"/>'),
  fields: svg('<path d="M6 4h8M6 8h8M6 12h8M2.5 4h.1M2.5 8h.1M2.5 12h.1"/>'),
  box: svg('<path d="M2.5 5.5h11v8h-11zM1.5 2.5h13v3h-13zM6.5 8h3"/>'),
  lock: svg('<rect x="3.5" y="7" width="9" height="6.5" rx="1"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2"/>'),
  clock: svg('<circle cx="8" cy="8" r="6"/><path d="M8 4.5V8l2.5 1.5"/>'),
  trash: svg('<path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.7 9h5.6l.7-9"/>'),
  user: svg('<circle cx="8" cy="5.5" r="2.5"/><path d="M3 13.5c.8-2.4 2.7-3.5 5-3.5s4.2 1.1 5 3.5"/>'),
  chat: svg('<path d="M2 3h12v8H7l-3 2.5V11H2zM5 6h6M5 8.3h4"/>'),
  key: svg('<circle cx="5.5" cy="10.5" r="3"/><path d="M7.7 8.3 13.5 2.5M11.5 4.5l1.5 1.5M10 6l1.2 1.2"/>'),
  save: svg('<path d="M8 2.5v7M5 6.8l3 3 3-3M2.5 10.5v3h11v-3"/>'),
  help: svg('<circle cx="8" cy="8" r="6"/><path d="M6.2 6.3a1.9 1.9 0 1 1 2.6 1.8c-.6.3-.8.6-.8 1.2M8 11.4h.1"/>'),
};

// The colour swatches: grey (none), then the palette. `attrs(c)` are a swatch's data attributes, `on` the one picked.
export const COLOURS = Array.from({ length: PALETTE }, (_, i) => i + 1);
export const swatch = ({ label, on, attrs, kind = '', colour }) => `<button type="button" class="swatch${kind ? ` ${kind}` : ''}" ${attrs}${colour ? ` style="--sw:var(--c${colour})"` : ''} title="${esc(label)}" aria-label="${esc(label)}" aria-pressed="${on}"></button>`;

// ---------- saving ----------
// Leaving an edited box by clicking something else saves it, and the save redraws the page. Wait for the click to
// finish first, or the redraw takes away the button being clicked.
let pointerDown = false;
for (const [type, down] of [['pointerdown', true], ['pointerup', false], ['pointercancel', false]]) addEventListener(type, () => { pointerDown = down; }, true);
export const clickDone = async () => { while (pointerDown) await new Promise((r) => { setTimeout(r, 20); }); await new Promise((r) => { setTimeout(r); }); };

// Runs a change that saves at once, then redraws the page; after an error too, to put the old value back on screen.
export const saver = (redraw) => async (fn, msg) => {
  try { await fn(); if (msg) toast(msg); } catch (e) { fail(e); }
  return redraw();
};
// Asks for the login password and runs `fn` with it. The server checks it; a wrong one asks again.
export async function withPassword(ask, fn) {
  for (;;) {
    const v = await dialog({ ...ask, body: `${ask.body ?? ''}<label>Your login password<input class="input" type="password" name="password" required autocomplete="current-password"></label>` });
    if (!v) return;
    try { return await fn(v.password); } catch (e) {
      fail(e);
      if (e.status !== 403) return;
    }
  }
}
// A form with a Save button (marked data-save, so leaving with unsaved edits asks first). An error keeps what was typed.
export function saveForm(form, save, then) {
  form.onsubmit = async (e) => {
    e.preventDefault();
    try { await save(form.elements); } catch (err) { fail(err); return; }
    toast('Saved');
    then();
  };
}
const plain = (s) => s.replace(/\r\n?/g, '\n'); // a box always reads back with \n
export const edited = (form) => [...form.elements].some((el) => (el.options
  ? [...el.options].some((o) => o.selected !== o.defaultSelected)
  : 'defaultValue' in el && el.value !== plain(el.defaultValue)));

// ---------- reordering by dragging ----------
export const grip = (n) => (n > 1 ? `<span class="grip" title="Drag to reorder">${svg('<path d="M6 4h.1M10 4h.1M6 8h.1M10 8h.1M6 12h.1M10 12h.1" stroke-width="2"/>')}</span>` : '');

// Drags an item of `list` by its grip, with a mouse, a finger or a pen; Esc gives up. `moved(li, to)` gets the item and
// its new place among the items (from 0). The arrow buttons do the same from the keyboard.
export function sortable(list, moved) {
  list.addEventListener('pointerdown', (e) => {
    const handle = e.target.closest('.grip');
    const li = handle?.closest('li');
    if (!li || e.button !== 0) return;
    e.preventDefault();
    const items = [...list.children];
    const from = items.indexOf(li);
    const scroller = list.closest('.main');
    let to = from;
    handle.setPointerCapture(e.pointerId);
    li.classList.add('dragging');
    const mark = () => items.forEach((x, i) => {
      x.classList.toggle('dropbefore', to < from && i === to);
      x.classList.toggle('dropafter', to > from && i === to);
    });
    const move = (ev) => {
      const box = scroller.getBoundingClientRect();
      if (ev.clientY > box.bottom - 30) scroller.scrollTop += 12;
      if (ev.clientY < box.top + 30) scroller.scrollTop -= 12;
      // Its place: how many of the other items have their middle above the pointer.
      to = items.filter((x) => { const r = x.getBoundingClientRect(); return x !== li && r.top + r.height / 2 < ev.clientY; }).length;
      mark();
    };
    const end = (drop) => {
      for (const [type, fn] of Object.entries(on)) handle.removeEventListener(type, fn);
      removeEventListener('keydown', key, true);
      li.classList.remove('dragging');
      const place = to;
      to = from;
      mark();
      if (drop && place !== from) moved(li, place);
    };
    const on = { pointermove: move, pointerup: () => end(true), pointercancel: () => end(false) };
    const key = (ev) => { if (ev.key === 'Escape') { ev.stopPropagation(); end(false); } };
    for (const [type, fn] of Object.entries(on)) handle.addEventListener(type, fn);
    addEventListener('keydown', key, true);
  });
}
