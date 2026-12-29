// How a card looks on the board: its stripe, chips, picture and text; and the colours they use.
import { esc, I, day } from './util.js';

const COLOURS = 7; // lanes and options: --c1 … --c7, then round again
export const PALETTE = 6; // a field's or stage's own colour: --c1 … --c6 (--c7, grey, is no colour)
export const colour = (i) => `var(--c${(i % COLOURS) + 1})`;

// Whether cards of this size show a field ("any": whether cards of some size do).
const shows = (f, size) => !f.retired && (size === 'any' ? f.showOn.length > 0 : f.showOn.includes(size));
// The card size in a stage: its own, or the board's.
export const sizeIn = (board, stage) => stage.cardSize ?? board.cardSize;
// Small cards with nothing but the title and at most one short field are a list: one line each.
function oneLine(board, size) {
  if (size !== 'small') return false;
  const on = board.fields.filter((f) => shows(f, size));
  return on.length < 2 && !on.some((f) => f.type === 'image' || f.type === 'longtext');
}

export function stripeFor(board) {
  if (board.lanes.length > 1) return { lane: (laneId) => colour(board.lanes.findIndex((l) => l.id === laneId)) };
  const f = board.fields.find((x) => shows(x, 'any') && x.type === 'select');
  // The lead select follows its colour mode: the field's colour, a colour per option, or none (a plain stripe and label).
  const of = (v) => (f.colourMode === 'field' ? colour((f.fieldColour ?? 1) - 1) : f.colourMode === 'option' ? colour(f.options.indexOf(v)) : null);
  return f ? { field: f, of: (card) => (card.fields[f.id] != null ? of(card.fields[f.id]) : null) } : {};
}

// One card's stripe colour, or nothing (a grey stripe).
export const stripeOf = (stripe, card) => (stripe.lane ? stripe.lane(card.laneId) : stripe.of?.(card));

// The card's picture: the first image field its size shows that has a value, as big as that field says. The browser loads
// it straight from its address (Ema stores no files), without sending a referrer.
const thumbField = (board, card, size) => board.fields.find((f) => f.type === 'image' && shows(f, size) && card.fields[f.id] != null);
export const imgHtml = (src, cls) => `<img class="${cls}" src="${esc(src)}" alt="" loading="lazy" referrerpolicy="no-referrer" draggable="false">`;

// An option chip: tinted with the field's one colour, or its option's colour by its place in the list, or grey.
export function chip(f, v) {
  const i = f.colourMode === 'field' ? (f.fieldColour ?? 1) - 1 : f.colourMode === 'option' ? f.options.indexOf(v) : -1;
  return i < 0 ? `<span class="chip">${esc(v)}</span>` : `<span class="chip tint" style="--chip:${colour(i)}">${esc(v)}</span>`;
}

// A short field: a chip or a few words, in a line with the ones next to it.
function shortHtml(f, v, stripe) {
  switch (f.type) {
    case 'select': return stripe.field?.id === f.id ? `<span class="chip lead">${esc(v)}</span>` : chip(f, v);
    case 'multiselect': return v.map((x) => chip(f, x)).join('');
    case 'number': return `<span class="meta">${esc(f.name)} <b>${esc(v)}</b></span>`;
    case 'date': return `<span class="meta">${esc(f.name)} <b>${day(v)}</b></span>`;
    case 'checkbox': return v ? `<span class="meta">✓ ${esc(f.name)}</span>` : '';
    case 'checklist': { const n = v.filter((x) => x.done).length; return `<span class="meta${n === v.length ? ' alldone' : ''}" title="${esc(f.name)}">☑ <b>${n}/${v.length}</b></span>`; }
    case 'link': { let host = v; try { host = new URL(v).hostname; } catch { /* keep */ } return `<span class="meta">${I.link} ${esc(host)}</span>`; }
    default: return `<span class="meta">${esc(String(v).length > 60 ? `${String(v).slice(0, 60)}…` : v)}</span>`;
  }
}

// Long text on the card face: a paragraph of its own, Markdown dropped, cut to a few lines (CSS);
// the whole text shows on hover.
const plainText = (src) => String(src ?? '')
  .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
  .replace(/^\s{0,3}(#{1,6}\s+|>\s?|[-*+]\s+|\d+[.)]\s+)/gm, '')
  .replace(/(^|\W)(\*\*|__|\*|_|~~|`)(?=\S)([^]*?\S)\2(?!\w)/g, '$1$3')
  .replace(/\s+/g, ' ')
  .trim();
function blurbHtml(v) {
  const t = plainText(v);
  return t ? `<p class="blurb" title="${esc(t)}">${esc(t)}</p>` : '';
}

// A card's fields in the board's order. Short ones share a line until a long text comes between them.
function faceHtml(board, card, stripe, size) {
  let html = '', line = '';
  const endLine = () => { if (line) html += `<div class="face">${line}</div>`; line = ''; };
  for (const f of board.fields) {
    const v = card.fields[f.id];
    if (!shows(f, size) || f.type === 'image' || v == null) continue;
    if (f.type !== 'longtext') { line += shortHtml(f, v, stripe); continue; }
    const blurb = blurbHtml(v);
    if (blurb) { endLine(); html += blurb; }
  }
  endLine();
  return html;
}

export function cardHtml(board, card, stripe, size) {
  const c = stripeOf(stripe, card);
  const thumb = thumbField(board, card, size);
  return `<article class="card${oneLine(board, size) ? ' line' : ''}${thumb ? ` withthumb pic-${thumb.pictureSize}` : ''}" tabindex="0" data-id="${card.id}" data-version="${card.version}"${c ? ` style="--stripe:${c}"` : ''}>
    ${thumb ? imgHtml(card.fields[thumb.id], 'thumb') : ''}
    <div class="cardtext">
      <h3 class="title">${esc(card.title)}</h3>
      ${card.clientCardId ? `<code class="xid">${esc(card.clientCardId)}</code>` : ''}
      ${faceHtml(board, card, stripe, size)}
      ${card.comments ? `<div class="foot"><span>${I.comment} ${card.comments}</span></div>` : ''}
    </div>
  </article>`;
}

// What the filter looks through: everything a card shows at any size, so it finds the same cards whatever size they are.
const texts = new WeakMap(); // card → its text, worked out once
export function cardText(board, card) {
  if (!texts.has(card)) {
    const t = document.createElement('template');
    t.innerHTML = cardHtml(board, card, {}, 'any');
    texts.set(card, t.content.textContent.toLowerCase());
  }
  return texts.get(card);
}
