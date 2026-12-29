// Input checks that need no database: each returns the clean value or throws `invalid`.
import { invalid, ACTOR, DEFAULT_USER, FIELD_TYPES, CARD_SIZES, CARDS_PER_ROW, MEDIUM_FIELDS, PICTURE_SIZES, DEFAULT_PICTURE_SIZE, CHECKLIST_MAX, COLOUR_MODES, PALETTE } from './rules.js';

// The actor as { client, userId }: a bare client name acts for the default user.
export function who(actor) {
  const client = actor && typeof actor === 'object' ? actor.client : actor;
  if (typeof client !== 'string' || !ACTOR.test(client)) {
    throw invalid('every core call needs an actor: "ui" or a token name (a-z, 0-9, -)');
  }
  const userId = actor && typeof actor === 'object' && actor.userId != null ? Number(actor.userId) : DEFAULT_USER;
  return { client, userId };
}
export const checkActor = (actor) => { who(actor); };
export function checkUi(actor, what = 'tokens are') {
  if (who(actor).client !== 'ui') throw invalid(`${what} managed in the web UI only`);
}

export function text(value, what, { required = false, max = 200 } = {}) {
  if (value == null) value = '';
  if (typeof value !== 'string') throw invalid(`${what} must be text`);
  value = value.trim();
  if (required && !value) throw invalid(`${what} is required`);
  if (value.length > max) throw invalid(`${what} is longer than ${max} characters`);
  return value;
}
export function cardSize(value) {
  if (!CARD_SIZES.includes(value)) throw invalid(`card size must be one of ${CARD_SIZES.join(', ')}`);
  return value;
}
export function names(list, what, { min = 0 } = {}) {
  if (!Array.isArray(list)) throw invalid(`${what} must be a list of names`);
  const out = list.map((n, i) => text(n, `${what} ${i + 1}`, { required: true, max: 60 }));
  if (out.length < min) throw invalid(`a board needs at least ${min} ${what.toLowerCase().replace(/s$/, '')}`);
  if (new Set(out.map((n) => n.toLowerCase())).size !== out.length) throw invalid(`${what} names must be different`);
  return out;
}

// A stage's colour: 1-6 from the palette, or null / 0 / "none" for none.
export function stageColour(v) {
  if (v == null || v === 0 || v === 'none') return null;
  if (!Number.isInteger(v) || v < 1 || v > PALETTE) throw invalid(`stage colour must be a palette colour from 1 to ${PALETTE}, or none`);
  return v;
}

// A stage's own card size, or null / "board" to follow the board's.
export const stageCardSize = (v) => (v == null || v === 'board' ? null : cardSize(v));

// How many cards a stage shows side by side, at most.
export function cardsPerRow(v = 1) {
  if (!Number.isInteger(v) || v < 1 || v > CARDS_PER_ROW) throw invalid(`cards per row must be a whole number from 1 to ${CARDS_PER_ROW}`);
  return v;
}

// ---------- fields ----------
export function checkFieldDef(input, existing) {
  const out = {};
  if (!existing || input.name !== undefined) out.name = text(input.name, 'Field name', { required: true, max: 60 });
  const type = existing ? existing.type : input.type;
  if (!existing && !FIELD_TYPES.includes(type)) throw invalid(`field type must be one of ${FIELD_TYPES.join(', ')}`);
  if (existing && input.type !== undefined && input.type !== existing.type) {
    throw invalid("a field's type can't change: retire it and add a new field");
  }
  if (!existing) out.type = type;
  if (input.required !== undefined) out.required = input.required ? 1 : 0;
  if (input.showOn !== undefined) {
    if (!Array.isArray(input.showOn)) throw invalid(`showOn must be a list of card sizes: ${CARD_SIZES.join(', ')}`);
    const sizes = input.showOn.map(cardSize);
    out.show_on = JSON.stringify(CARD_SIZES.filter((s) => sizes.includes(s)));
  }
  if (input.pictureSize != null) {
    if (type !== 'image') throw invalid('only image fields have a picture size');
    if (!PICTURE_SIZES.includes(input.pictureSize)) throw invalid(`picture size must be one of ${PICTURE_SIZES.join(', ')}`);
    out.picture_size = input.pictureSize;
  } else if (!existing && type === 'image') out.picture_size = DEFAULT_PICTURE_SIZE;
  if (type === 'select' || type === 'multiselect') {
    if (!existing || input.options !== undefined) {
      const opts = names(input.options ?? [], 'Options');
      if (!opts.length) throw invalid('a select field needs at least one option');
      out.options = JSON.stringify(opts);
    }
  } else if (input.options != null && input.options.length) {
    throw invalid('only select fields have options');
  }
  const select = type === 'select' || type === 'multiselect';
  const mode = input.colourMode; // how its chips are coloured
  if (mode !== undefined) {
    if (!COLOUR_MODES.includes(mode)) throw invalid(`colour mode must be one of ${COLOUR_MODES.join(', ')}`);
    if (mode !== 'none' && !select) throw invalid('only select fields can colour their chips');
    out.colour_mode = mode;
  }
  if (input.fieldColour != null) {
    if (!select) throw invalid('only select fields have a field colour');
    if (!Number.isInteger(input.fieldColour) || input.fieldColour < 1 || input.fieldColour > PALETTE) {
      throw invalid(`field colour must be a palette colour from 1 to ${PALETTE}`);
    }
    out.field_colour = input.fieldColour;
  }
  return out;
}
// The card sizes a new field shows on, unless told, by the live fields already there: large shows them all, medium the
// first few, and small the first short one (not a picture or a paragraph), which makes small cards a list.
const isShort = (f) => f.type !== 'image' && f.type !== 'longtext';
export function defaultShowOn(field, before) {
  return JSON.stringify([
    ...(isShort(field) && !before.some(isShort) ? ['small'] : []),
    ...(before.length < MEDIUM_FIELDS ? ['medium'] : []),
    'large']);
}
// A new select field's colour: the first palette colour no other live field on the board has, or round again.
export const isSelect = (f) => f.type === 'select' || f.type === 'multiselect';
export function nextColour(used) {
  for (let c = 1; c <= PALETTE; c++) if (!used.includes(c)) return c;
  return (used.length % PALETTE) + 1;
}

export function fieldValue(f, v) {
  if (v == null || v === '' || (Array.isArray(v) && !v.length)) return null; // clears the value
  const bad = (why) => invalid(`${f.name}: ${why}`);
  switch (f.type) {
    case 'text': return text(v, f.name, { max: 1000 });
    case 'longtext': return text(v, f.name, { max: 20000 });
    case 'number': {
      const n = typeof v === 'string' ? Number(v.trim()) : v;
      if (typeof n !== 'number' || !Number.isFinite(n)) throw bad('must be a number');
      return n;
    }
    case 'date': {
      if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw bad('must be a date like 2026-12-18');
      const d = new Date(`${v}T00:00:00Z`);
      if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) throw bad('is not a real date');
      return v;
    }
    case 'select': {
      const opts = JSON.parse(f.options);
      if (!opts.includes(v)) throw bad(`must be one of ${opts.join(', ')}`);
      return v;
    }
    case 'multiselect': {
      const opts = JSON.parse(f.options);
      const list = Array.isArray(v) ? v : [v];
      for (const x of list) if (!opts.includes(x)) throw bad(`"${x}" is not one of ${opts.join(', ')}`);
      return [...new Set(list)];
    }
    case 'link':
    case 'image': { // an image is a picture's web address (e.g. a photo); Ema never stores the file
      let u;
      try { u = new URL(String(v).trim()); } catch { throw bad('must be a web address'); }
      if (!['http:', 'https:'].includes(u.protocol)) throw bad('must start with http:// or https://');
      return u.href;
    }
    case 'checkbox':
      if (typeof v !== 'boolean') throw bad('must be true or false');
      return v;
    case 'checklist': { // a list of items, each {text, done}; a plain string is an item not yet done
      if (!Array.isArray(v)) throw bad('must be a list of items, e.g. [{"text": "Buy hinges", "done": false}]');
      if (v.length > CHECKLIST_MAX) throw bad(`can have at most ${CHECKLIST_MAX} items`);
      return v.map((x, i) => {
        const item = typeof x === 'string' ? { text: x } : x;
        if (item == null || typeof item !== 'object' || Array.isArray(item)) throw bad(`item ${i + 1} must be text or {text, done}`);
        if (item.done !== undefined && typeof item.done !== 'boolean') throw bad(`item ${i + 1}: done must be true or false`);
        return { text: text(item.text, `${f.name} item ${i + 1}`, { required: true, max: 300 }), done: item.done === true };
      });
    }
    default: throw bad('unknown type');
  }
}
