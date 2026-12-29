// The core: every rule lives here. The REST API (for the UI) and the MCP server are thin adapters over it.
// Every call takes the actor first: the client ("ui", or the name of the MCP token making the call), alone or as
// { client, userId } with the user it acts for (the default user when left out). Writes are logged with both.
// This file puts the parts in core/ together. Imports go one way: rules → checks, secrets → context → the parts, which
// never import each other.
import { createContext } from './core/context.js';
import { boardsApi } from './core/boards.js';
import { stagesLanesApi } from './core/stages-lanes.js';
import { fieldsApi } from './core/fields.js';
import { cardsApi } from './core/cards.js';
import { exportApi } from './core/export.js';
import { authApi } from './core/auth.js';
import { adminApi } from './core/admin.js';
import { historyApi } from './core/history.js';
import { liveApi } from './core/live.js';

export {
  CoreError, DEFAULT_USER, FIELD_TYPES, CARD_SIZES, CARDS_PER_ROW, PICTURE_SIZES, CHECKLIST_MAX, EXPORT_FORMAT, EXPORT_ALL_FORMAT, EXPORT_VERSION, COLOUR_MODES,
  PALETTE, PAGE, DEFAULT_LANE, ACCESS, SESSION_DAYS, LOGIN_MIN, BOARD_PASSWORD_MIN,
} from './core/rules.js';
export { hashPassword, checkPassword } from './core/secrets.js';
export { withVersion } from './core/export.js';

export function createCore({ db, now = () => new Date() }) {
  const ctx = createContext({ db, now });
  return {
    ...boardsApi(ctx),
    ...stagesLanesApi(ctx),
    ...fieldsApi(ctx),
    ...cardsApi(ctx),
    ...exportApi(ctx),
    ...authApi(ctx),
    ...adminApi(ctx),
    ...historyApi(ctx),
    ...liveApi(ctx),
  };
}
