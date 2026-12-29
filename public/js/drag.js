// Dragging a card to another place on the board: with a mouse, drag it; with a finger or a pen, press and hold to pick it
// up (a swipe still scrolls). Held at an edge, the board scrolls. Esc gives up. `reload` redraws the board after a drop.
import { api, fail } from './util.js';

const HOLD = 350;      // ms a finger rests on a card before it's picked up: less than the browser's own long press
const EDGE = 40;       // px from the board's edge where it starts to scroll
const STEP_FIRST = 450, STEP_NEXT = 900; // ms at the edge before the next stage comes in on a phone, then between stages

export function wireDrag(board, reload) {
  const main = board.closest('.main');
  const line = document.createElement('div');
  line.className = 'dropline';
  let press = null;    // a button or finger is down on a card: { card, id, x0, y0, x, y, timer }
  let drag = null;     // that card is being dragged: { ghost, target: { cell, index }, away, stepAt }
  let dropped = false; // a drag has just ended: the click that follows it isn't one

  board.addEventListener('pointerdown', (e) => {
    if (!e.isPrimary) return;
    dropped = false;
    const card = e.target.closest('.card');
    if (!card || press || e.button !== 0 || e.ctrlKey) return;
    press = { card, id: e.pointerId, mouse: e.pointerType === 'mouse', x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY };
    if (!press.mouse) press.timer = setTimeout(start, HOLD);
    for (const [type, fn] of Object.entries(on)) addEventListener(type, fn, true);
  });
  // Once a card is picked up, the finger moves it, not the page. (Has to be here before the touch starts.)
  board.addEventListener('touchmove', (e) => { if (drag && e.cancelable) e.preventDefault(); }, { passive: false });
  board.addEventListener('contextmenu', (e) => { if (press) e.preventDefault(); }); // a long press opens one on Android
  board.addEventListener('click', (e) => {
    if (dropped && e.detail) { e.stopPropagation(); e.preventDefault(); } // detail 0: from the keyboard
    dropped = false;
  }, true);

  const mine = (fn) => (e) => { if (e.pointerId === press.id) fn(e); };
  const on = {
    pointermove: mine((e) => {
      press.x = e.clientX;
      press.y = e.clientY;
      const far = Math.hypot(press.x - press.x0, press.y - press.y0);
      if (!drag) {
        if (press.mouse && far > 5) start();
        else if (!press.mouse && far > 10) end(false); // a swipe: leave it to the browser
      }
      if (!drag) return;
      if (far > 10) drag.away = true;
      follow();
    }),
    pointerup: mine((e) => {
      if (drag) { press.x = e.clientX; press.y = e.clientY; follow(); }
      end(true);
    }),
    pointercancel: mine(() => end(false)),
    keydown: (e) => { // the board's own keys would redraw it under the card
      if (!drag) return;
      e.stopPropagation();
      if (e.key === 'Escape') { e.preventDefault(); end(false); }
    },
  };

  function start() {
    const { card, id, x0, y0 } = press;
    const box = card.getBoundingClientRect();
    const ghost = card.cloneNode(true); // what follows the pointer
    for (const a of ['tabindex', 'data-id', 'data-version']) ghost.removeAttribute(a);
    ghost.setAttribute('aria-hidden', 'true');
    ghost.classList.add('ghost');
    Object.assign(ghost.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px`, transformOrigin: `${x0 - box.left}px ${y0 - box.top}px` });
    board.append(ghost);
    card.classList.add('dragging');
    try { card.setPointerCapture(id); } catch { /* the pointer has just gone: its pointerup or pointercancel ends this */ }
    drag = { ghost, target: null, away: false, stepAt: 0 };
    follow();
    requestAnimationFrame(tick);
  }

  // Puts the ghost under the pointer, and the line where the card would land.
  function follow() {
    drag.ghost.style.translate = `${press.x - press.x0}px ${press.y - press.y0}px`;
    const cell = document.elementFromPoint(press.x, press.y)?.closest('.cell') ?? null;
    if (drag.target?.cell !== cell) {
      drag.target?.cell.classList.remove('drop');
      cell?.classList.add('drop');
    }
    if (!cell || !board.contains(cell)) { drag.target = null; line.remove(); return; }
    const all = [...cell.querySelectorAll('.card')].filter((c) => c !== press.card);
    const shown = all.filter((c) => !c.hidden); // the text filter hides cards, which still count in the order
    // One card per row: above its middle. Side by side: in a row further down, or in this one and left of its middle.
    const across = getComputedStyle(cell).gridTemplateColumns.split(' ').length > 1;
    const next = shown.find((c) => {
      const r = c.getBoundingClientRect();
      return across ? press.y < r.top || (press.y < r.bottom && press.x < r.left + r.width / 2) : press.y < r.top + r.height / 2;
    });
    drag.target = { cell, index: next ? all.indexOf(next) : all.indexOf(shown.at(-1)) + 1 };
    line.classList.toggle('between', across);
    if (across) { between(cell, shown[shown.indexOf(next) - 1] ?? (next ? null : shown.at(-1)), next); return; }
    line.removeAttribute('style');
    line.hidden = false;
    const before = next ?? cell.querySelector('.cellbtn');
    if (line.parentNode !== cell || line.nextElementSibling !== before) cell.insertBefore(line, before);
  }

  // The upright line between two cards side by side: left of the next one, or right of the one before if the pointer is
  // still in that one's row.
  function between(cell, prev, next) {
    if (line.parentNode !== cell) cell.append(line);
    const box = cell.getBoundingClientRect();
    const at = next?.getBoundingClientRect(), was = prev?.getBoundingClientRect();
    const r = at && (!was || press.y >= at.top) ? at : was;
    line.hidden = !r; // no other card in the stage
    if (!r) return;
    const x = r === at ? r.left - 4.5 : r.right + 1.5; // in the middle of the gap
    Object.assign(line.style, { left: `${x - box.left - cell.clientLeft}px`, top: `${r.top - box.top - cell.clientTop}px`, height: `${r.height}px` });
  }

  // Each frame of a drag: scrolls the board while the card is held at an edge.
  function tick(now) {
    if (!drag) return;
    if (!board.isConnected) { end(false); return; }
    const box = main.getBoundingClientRect();
    const side = (at, from, to) => (at < from + EDGE ? -1 : at > to - EDGE ? 1 : 0);
    const dx = drag.away ? side(press.x, box.left, box.right) : 0; // not where it was picked up, however near an edge
    const dy = drag.away ? side(press.y, box.top, box.bottom) : 0;
    const snaps = getComputedStyle(main).scrollSnapType !== 'none'; // a phone: one stage per screen
    if (!dx) drag.stepAt = now + STEP_FIRST;
    if (dx && !snaps) main.scrollLeft += dx * 12;
    else if (dx && now >= drag.stepAt) {
      const [a, b] = board.querySelector('.cells').children;
      const smooth = !matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (b) main.scrollBy({ left: dx * (b.offsetLeft - a.offsetLeft), behavior: smooth ? 'smooth' : 'auto' });
      drag.stepAt = now + STEP_NEXT;
    }
    if (dy && !(dx && snaps)) main.scrollTop += dy * 10; // would cut a step to the next stage short
    follow();
    requestAnimationFrame(tick);
  }

  async function end(drop) {
    const { card, timer } = press;
    const target = drag?.target;
    clearTimeout(timer);
    for (const [type, fn] of Object.entries(on)) removeEventListener(type, fn, true);
    press = null;
    if (!drag) return;
    drag.ghost.remove();
    drag = null;
    dropped = true;
    line.remove();
    target?.cell.classList.remove('drop');
    card.classList.remove('dragging');
    if (!drop || !target) return;
    const { cell, index } = target;
    if (cell === card.parentNode && index === [...cell.querySelectorAll('.card')].indexOf(card)) return; // back where it was
    try {
      await api('POST', `cards/${card.dataset.id}/move`, { stage: Number(cell.dataset.stage), lane: Number(cell.dataset.lane), index, version: Number(card.dataset.version) });
    } catch (err) {
      fail(err.status === 409 ? new Error('That card changed since the board loaded: reloaded it') : err);
    }
    reload();
  }
}
