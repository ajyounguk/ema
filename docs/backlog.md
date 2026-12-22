# Backlog

Open items, next first. Remove an item when it's done (log it in `changelogs/`).

Build plan (agreed 18 Dec 2026, [design.md](design.md) → Build plan): M0 mockups + scaffold → M1 board app by hand,
first deploy → M2 MCP + scoped tokens → M3 automations, live updates (passwords done in 0.8.0) → M4 real boards + first clients.

- **Next:** update the MCP clients' instructions to the 0.8 names (film-tv first: a session is suggested); they can
  also set `colour_mode` / `field_colour` (0.9.0) and stage colours (0.10.0); from 0.11 there are no stage/lane labels
  (film-tv set the lane label "Kind") and every board has a lane; from 0.12 no `rollback_board` or `get_board_history`.

- **Refactor order (22 Dec):** 1. split `src/core.js` (done), then merge the stage and lane
  code; 2. browser tests; 3. split `public/js/app.js`; 4. the settings
  sidebar, splitting `pages.js` as part of it. The browser tests come before any UI split, as nothing else runs the
  UI. Left alone: `src/mcp.js` (look again if M3 adds many tools), `src/app.js`, `card.js`, `auth.js`, `tokens.js`.

- **1. Next: one shared implementation for stages and lanes** in `src/core/stages-lanes.js`: their add / update / remove
  are near copies. Its own commit. (The split of `src/core.js` into `src/core/` is done, 22 Dec.)
- **2. Then, own branch (20 Dec): browser tests** (Playwright, a dev dependency; Chromium download locally and in CI).
  Today's UI bugs (lead select ignoring its colour, Grey doing nothing on it, quick add always failing on a board with
  a required field) passed all the core/REST/MCP tests because nothing runs the browser. Start with a few journeys
  on the demo seed: log in; add a card on a board with a required field (new-card panel); set a field's colour and
  check the chip; the lead-select stripe; add a lane.
- **3. Then, own branch (22 Dec): split `public/js/app.js`**, no behaviour change: state, router, page frame, board view
  and drag and drop in their own modules, so imports go one way (today `card.js`, `pages.js` and `tokens.js` import from
  `app.js` while it imports them, directly or through `auth.js`). Share the `$` helper and the palette constants, which
  are copied between files.

- **4. Then (UI, 20 Dec): board settings get a sidebar**, with `pages.js` split into a module per section. The settings page is one long scroll (board, labels, stages, lanes,
  fields, password, history, archive/delete) and is getting hard to find your way round. Andrew likes the BirdNET-Go
  settings design (his screenshots, open and folded: `docs/local/references/`): a collapsible left sidebar (`«` folds
  it to a narrow rail of icons only, active one on a tinted square, `»` opens it again), groups that expand, Settings
  opening into one entry per section, each with a line icon (General, Interface, Audio… there), a thin guide line down
  the open group, the open group outlined in the accent colour, the version at the foot. One section shown at a time.
  **Phone:** as BirdNET-Go does it, the sidebar is hidden behind a burger menu at the left of the top bar, beside the
  page title, and slides in over the page; the folded rail is desktop only. For Ema: Board → General (name, purpose,
  rules, card size, labels), Stages, Lanes, Fields, Archived cards (moved off the board header, 21 Dec), Export, Password, Recent changes, Archive & delete; App → Account, Tokens. Mock
  it up first. Keep deep links (`#/b/3/settings/fields`). One entry point since 21 Dec: the cog at the right of the top bar (board
  settings on a board, app settings elsewhere); the sidebar's nav then picks board or app settings.

- **From the data model review (19 Dec):**
  - `list_cards` can't filter by a field's value (e.g. a select or a date before X); clients page through all cards.
  - M3: automations point at stages; settle what removing a stage does to its automations.

- **Then M3:** automations (webhook, instruction, with `list_instructions` / `ack_instruction` over MCP),
  live updates (board passwords shipped early, in 0.8.0).
- **Next after export (19 Dec): `import_board`** over MCP and in the UI, reading the export format
  ([design.md](design.md) → Export). Settle first: new board vs into an existing one, cards matched on external id
  (cards without one: added, or skipped?), what happens to fields and stages the target lacks, comments and their
  actors, a dry run that says what would change. Design it against real exports.
- **Nice to have (UI, 21 Dec, from film-tv): drag and drop to reorder stages and lanes** in board settings (a grip at
  the row's left), keeping the up/down arrows for keyboard and phone. Fields too (a grip on each
  field's line; Move up / Move down stay in its editor).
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
- **Later:** drop the unused `board_config` table (setup versions, not written since 0.12) in a migration, once nobody
  needs the old versions.
- **Later: HTTPS** via a reverse proxy, if ever needed.
