// The core's error type, its limits and the values a board can use. Imports nothing.
export class CoreError extends Error {
  constructor(code, message, extra) {
    super(message);
    this.code = code; // invalid | not_found | conflict
    if (extra) Object.assign(this, extra);
  }
}

export const invalid = (msg) => new CoreError('invalid', msg);
export const notFound = (msg) => new CoreError('not_found', msg);

export const ACTOR = /^(ui|[a-z0-9][a-z0-9-]{0,39})$/;
export const DEFAULT_STAGES = ['To do', 'Doing', 'Done'];
export const DEFAULT_USER = 1;
export const FIELD_TYPES = ['text', 'longtext', 'number', 'date', 'select', 'multiselect', 'link', 'image', 'checkbox', 'checklist'];
export const CARD_SIZES = ['small', 'medium', 'large']; // board-wide: how big cards and their thumbnails are
export const CHECKLIST_MAX = 100;
export const EXPORT_FORMAT = 'ema-board';
export const EXPORT_ALL_FORMAT = 'ema-boards'; // every board in one document, each in the same shape
export const EXPORT_VERSION = 4; // the export's own format version, independent of the database schema (2: stages and lanes; 3: colour modes; 4: clientCardId, finished, onCard, link)
export const COLOUR_MODES = ['none', 'option', 'field']; // a select field's chips: grey, a colour per option, or the field's one colour
export const PALETTE = 6; // a field's colours, 1-6 (--c1 … --c6 in the UI); --c7 is grey, which is colour mode none
export const PAGE = 25;
export const DEFAULT_LANE = 'Main'; // a new board's lane, when it's given none
export const ACCESS = ['read', 'write', 'settings']; // a token's access; each level includes the ones before
export const SESSION_DAYS = 30; // a login lasts this long, and is pushed on while in use
export const LOGIN_MIN = 8; // the login password's minimum length
export const BOARD_PASSWORD_MIN = 4; // a board password's: it only keeps a board shut inside a logged-in browser
