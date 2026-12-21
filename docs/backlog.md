# Backlog

Open items, next first. Remove an item when it's done (log it in `changelogs/`).

Build plan (agreed 18 Dec 2026, [design.md](design.md) → Build plan): M0 mockups + scaffold → M1 board app by hand,
first deploy → M2 MCP + scoped tokens → M3 automations, live updates (passwords done in 0.8.0) → M4 real boards + first clients.

- **Next:** update the MCP clients' instructions to the 0.8 names (film-tv first: a session is suggested); they can
  also set `colour_mode` / `field_colour` (0.9.0) and stage colours (0.10.0); from 0.11 there are no stage/lane labels
  (film-tv set the lane label "Kind") and every board has a lane. A screenshot script in the repo (headless
  browser over CDP; written as a throwaway three times, 20-21 Dec): one command to retake `docs/screenshots/` from the
  demo seed.

- **Review (21 Dec, from film-tv): board history and rollback are too fine-grained; rethink or drop.** Every single
  UI edit is its own version and rollback point (one real board: 78 versions in 3 days; dragging one field up four slots
  = four versions; a rename and its undo = two). The list is noise and picking a point is guesswork. Options to weigh:
  (a) group changes into one entry per sitting (same actor, gap under ~10 min, or one MCP call batch), rollback only
  to those; (b) collapse no-ops and moves (a rename undone, a field moved several times nets to one); (c) drop
  rollback from the UI and keep a plain history log, with recovery from an export once `import_board` lands (MCP
  `rollback_board` could go too; film-tv's `CLAUDE.md` names it as the undo for config changes, so tell it). Also
  stale: the History help text still says rollback restores "labels" (gone in 0.11).

- **UI (21 Dec, from film-tv): Fields settings are too busy.** Every field shows everything at once (name, type,
  Required, On card, arrows, Retire, and for selects the options box and colour swatches on their own rows), so with
  13 fields it's hard to tell which options and colours belong to which field. Ideas, mock up first: one compact row
  per field (grip, name, type badge, small summary such as "On card · 8 options" and its colour dot), collapsed by
  default; click to open that field's editor (options, colour, Required, On card, Retire), one open at a time; each
  field visibly its own block (border or tint) so nothing floats between rows; Retire into the open editor or a ⋯ menu.
  Fits the settings sidebar item below (Fields as its own section). Drag to reorder from the item further down.

- **Next, own branch (21 Dec): split `src/core.js` into modules.** At 1,309 lines it's
  the one file that has outgrown itself (everything else is under 420). A pure move, no behaviour change: `src/core/`
  with shared helpers (errors, validation, statements, log), boards + stages + lanes, fields, config history and
  rollback, cards, export, auth (tokens, login, board passwords), and `index.js` composing `createCore()`. REST, MCP and
  the tests stay as they are and prove it.
- **Then, own branch (20 Dec): browser tests** (Playwright, a dev dependency; Chromium download locally and in CI).
  Today's UI bugs (lead select ignoring its colour, Grey doing nothing on it, quick add always failing on a board with
  a required field) passed all the core/REST/MCP tests because nothing runs the browser. Start with a few journeys
  on the demo seed: log in; add a card on a board with a required field (new-card panel); set a field's colour and
  check the chip; the lead-select stripe; add a lane.

- **Do next (UI, 20 Dec): board settings get a sidebar.** The settings page is one long scroll (board, labels, stages, lanes,
  fields, password, history, archive/delete) and is getting hard to find your way round. Andrew likes the BirdNET-Go
  settings design (his screenshots, open and folded: `docs/local/references/`): a collapsible left sidebar (`«` folds
  it to a narrow rail of icons only, active one on a tinted square, `»` opens it again), groups that expand, Settings
  opening into one entry per section, each with a line icon (General, Interface, Audio… there), a thin guide line down
  the open group, the open group outlined in the accent colour, the version at the foot. One section shown at a time.
  **Phone:** as BirdNET-Go does it, the sidebar is hidden behind a burger menu at the left of the top bar, beside the
  page title, and slides in over the page; the folded rail is desktop only. For Ema: Board → General (name, purpose,
  rules, card size, labels), Stages, Lanes, Fields, Archived cards (moved off the board header, 21 Dec), Export, Password, History, Archive & delete; App → Account, Tokens. Mock
  it up first. Keep deep links (`#/b/3/settings/fields`). One entry point since 21 Dec: the cog at the right of the top bar (board
  settings on a board, app settings elsewhere); the sidebar's nav then picks board or app settings.

- **From the data model review (19 Dec):**
  - `list_cards` can't filter by a field's value (e.g. a select or a date before X); clients page through all cards.
  - M3: automations point at stages, but rollback doesn't cover them; settle what a rollback that removes a
    stage does to its automations.

- **Then M3:** automations (webhook, instruction, with `list_instructions` / `ack_instruction` over MCP),
  live updates (board passwords shipped early, in 0.8.0).
- **Next after export (19 Dec): `import_board`** over MCP and in the UI, reading the export format
  ([design.md](design.md) → Export). Settle first: new board vs into an existing one, cards matched on external id
  (cards without one: added, or skipped?), what happens to fields and stages the target lacks, comments and their
  actors, a dry run that says what would change. Design it against real exports.
- **Nice to have (UI, 21 Dec, from film-tv): drag and drop to reorder stages and lanes** in board settings (a grip at
  the row's left), keeping the up/down arrows for keyboard and phone. Fields too (same arrow rows; see the Fields
  settings item).
  One drop = one config version (ties in with the history/rollback review above: today a move of four slots is four).
- **Small, from M1 (18 Dec):** dragging works with a mouse only (on a phone, move a card with the stage/lane pickers in
  its panel); no keyboard move yet. The board filter covers the loaded cards only (25 per cell until "show more").

- **Later (19 Dec): users and sharing** ([design.md](design.md) → Users and sharing): logins, each user owns
  boards, the owner shares and takes back, a receiver works the cards but can't change the board's setup or share it
  on, and can leave it. The model is in place (migration 004) and the one user has a login (0.8.0); still to build:
  more users, the sharing UI and the per-user checks in the core.

- **Later (18 Dec): email action.** A third automation next to webhook and instruction (card enters a stage → fixed
  message to a fixed address). Own SMTP credentials in the container environment, revocable on their own.

- **Later (18 Dec): TMDB lookup for Film & TV.** Poster, year, genres, runtime, UK "where to watch" (JustWatch data via
  TMDB), from a free API key in the container's environment. Plain cards in v1. Check it against the dumb-boards
  principle first: the lookup could be done by the client over MCP instead.
- **Later (18 Dec): Christmas presents board.** Password-locked (board passwords are in 0.8.0). Decide how it relates to the existing gift workflow
  and its Trello board (replace, import, or keep separate) before building anything.
- **Later (18 Dec): card housekeeping automations.** Set a completed date, recurring tasks (recreate on Done),
  auto-archive after N days in a stage, move to another board. Out of v1 under the dumb-boards principle; revisit
  when reviewing it.
- **Parked (18 Dec): shared ticket types.** v1 has one field list per board (plus export/import as a template).
  Revisit only if keeping copies in step becomes a chore.
- **Parked (18 Dec): access from outside the LAN for non-Claude-Code clients** (e.g. claude.ai or the phone app needs a
  public HTTPS endpoint with OAuth). Decided against for v1: no new attack surface.
- **Later: HTTPS** via a reverse proxy, if ever needed.
