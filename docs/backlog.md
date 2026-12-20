# Backlog

Open items, next first. Remove an item when it's done (log it in `changelogs/`).

Build plan (agreed 18 Dec 2026, [design.md](design.md) → Build plan): M0 mockups + scaffold → M1 board app by hand,
first deploy → M2 MCP + scoped tokens → M3 automations, live updates (passwords done in 0.8.0) → M4 real boards + first clients.

- **Top, from Andrew using the Films & TV board (20 Dec, evening).** Not yet designed; settle each before building.
  1. **Quick switch between lanes:** a shortcut (and a control in the board header) to jump to a lane rather than
     scroll the page to it.
  2. **Quick switch for card size:** a shortcut / header control to flip small / medium / large without going into
     settings. Settle whether it stays board-wide (today's setting, for everyone) or becomes a per-viewer view choice.
  3. **Hide the external id on the card face** (was "Small (20 Dec)", folded in here): it means nothing to a human.
     A board setting (e.g. `show_external_id`, off by default) like card size: a new migration, versioned and rolled
     back with the setup, in exports and `get_board`, settable in board settings and over MCP (`create_board` /
     `update_board`). The id stays editable in the card panel either way. Keep the board Filter matching it when
     hidden (it matches the card's visible text today, so carry the id in a data attribute).
  4. **Board header text is clunky:** the purpose runs on beside the board name and wraps back under it
     (screenshot of Films & TV, 20 Dec), which looks nasty. Tidy the layout: e.g. the purpose on its own line under
     the name, muted and clamped to a line or two, full text on hover or in settings.
  5. **"Rules for clients" too prominent:** it sits on the main board page but is for MCP clients, not people, and
     shows raw Markdown (`**To Watch**`, `- ` bullets). Move it off the board view (settings, or a small collapsed
     link at most); if it stays visible anywhere, render the Markdown.

- **Next:** update the MCP clients' instructions to the 0.8 names (film-tv first: a session is suggested). 0.9.0 (colour per field, new cards in the panel) released and deployed 20 Dec (migration
  010 rehearsed on a copy of the live DB first); film-tv can now set `colour_mode` / `field_colour`. 0.9.1 (stage
  panels, UI only) released and deployed 20 Dec.

- **Do next, own branch after `colour-per-field` merges (20 Dec): a board always has at least one lane.** Andrew found
  "no lanes" confusing in use: adding the first lane silently pulls every card into it, and a new lane lands far down
  the page under it. Agreed: every board has one lane or more; **while there's only one, its header is hidden** (the
  board looks as a lane-less one does today); a second lane is a new empty band, nothing moves, and the first lane's
  header appears (default name "Main", renamable). Removing the last lane is refused. Migration `011-…`: each
  lane-less board gets a "Main" lane holding its cards, and `card.lane_id` becomes NOT NULL (table rebuild);
  rehearse on a copy of the live DB. Drops the null-lane cases in the core, REST (`lane=none`), MCP, export and UI.
  MCP: `lane` stays optional on `create_card` (first lane), `create_board` makes "Main" when given no lanes. The
  lead-select stripe applies on a one-lane board, lane colours from two lanes. **Add a card** at the bottom of every
  lane, not only the first. Update design.md (lanes were optional) and film-tv's notes if its board has no lanes.
- **Then, own branch after `always-one-lane` merges (20 Dec): a colour per stage** (Andrew, after Jira's board, where
  each status title has its own colour). Picked per stage in Settings → Stages with the same swatch row as fields
  (grey = none, the default, plus the 6 field colours); shown as the stage title in that colour and a thin bar of it
  along the top edge of the stage panel (stage panels: `stage-panels` branch), in every lane. Done stages keep their
  quieter panel. Part of the setup: a migration (`012-…`, after lanes' 011; numbers can't have gaps), versioned and
  rolled back, in `get_board`, exports and `add_/update_stage` over MCP (`colour` 1-6 or none). Rehearse on a copy of
  the live DB like every schema change.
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
  rules, card size, labels), Stages, Lanes, Fields, Password, History, Archive & delete; App → Account, Tokens. Mock
  it up first. Keep deep links (`#/b/3/settings/fields`).

- **From the data model review (19 Dec):**
  - `list_cards` can't filter by a field's value (e.g. a select or a date before X); clients page through all cards.
  - M3: automations point at stages, but rollback doesn't cover them; settle what a rollback that removes a
    stage does to its automations.

- **To revisit (20 Dec): done stages are muted** (quieter panel tint, grey title, cards at 80% opacity). Andrew asked
  why Watched and Not for us looked grey; kept as is for now, to reconsider later: muted keeps the active stages in
  front, but finished cards may deserve equal weight. Options then: show them like any other stage, or a per-board
  choice.

- **Then M3:** automations (webhook, instruction, with `list_instructions` / `ack_instruction` over MCP),
  live updates (board passwords shipped early, in 0.8.0).
- **Next after export (19 Dec): `import_board`** over MCP and in the UI, reading the export format
  ([design.md](design.md) → Export). Settle first: new board vs into an existing one, cards matched on external id
  (cards without one: added, or skipped?), what happens to fields and stages the target lacks, comments and their
  actors, a dry run that says what would change. Design it against real exports.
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
