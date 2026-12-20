# Backlog

Open items, next first. Remove an item when it's done (log it in `changelogs/`).

Build plan (agreed 18 Dec 2026, [design.md](design.md) → Build plan): M0 mockups + scaffold → M1 board app by hand,
first deploy → M2 MCP + scoped tokens → M3 automations, live updates (passwords done in 0.8.0) → M4 real boards + first clients.

- **Next:** update the MCP clients' instructions to the 0.8 names (film-tv first: a session is suggested), and retake
  the README screenshots (stages wording, the login, tokens now in app settings). 0.8.2 (long text on the card face)
  released and deployed 20 Dec.

- **Do next, 1 of 2 (20 Dec): a colour per field, so each field's chips are always the same colour.** What Andrew meant by
  colours: every chip of one field shares that field's colour (Streaming: Netflix, Prime, iPlayer all red; Genre all
  blue), so you can tell at a glance which field a chip belongs to without reading it. What 0.7.0 built instead (the
  `colour` switch on a select field) gives each **option** its own colour by its place in the list. Keep both, as a
  colour mode on select and multi-select fields:
  - **Field** (new): one palette colour for all the field's chips. Picked in the field settings from the palette (no
    free hex, so chips stay readable in light and dark); a new field gets the next colour not used by another field
    on the board.
  - **Per option** (today's behaviour), and **none** (grey chips, the default).
  - Worth a thought while in there: the per-option mode's colours come from the option's place (7 colours, repeat past
    7, move on a reorder). Leave as is unless Andrew wants it.
  - Other field types on the face (text, number, date, checklist) could take a field colour too; settle when building.
  - Storage: a new migration (`010-…`): the switch becomes a mode plus a colour index on the field; fields with the
    switch on today become "per option", so nothing changes on upgrade. Part of the setup (versioned, rolled back), in
    `get_board`, exports and `add_field` / `update_field` over MCP (`film-tv` can set them). Rehearse on a copy of
    the live DB.

- **Do next, 2 of 2 (UI, 20 Dec): board settings get a sidebar.** The settings page is one long scroll (board, labels, stages, lanes,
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

- **Small (20 Dec): showing the external id on the card face is a per-board choice.** Today every card with an
  external id shows it under the title; on a films board, ids like `tt1234567-s1` are clutter. Add a board setting
  (e.g. `show_external_id`, off by default) like card size: a new migration, versioned and rolled back with the setup,
  in exports and `get_board`, settable in board settings and over MCP (`create_board` / `update_board`). The id stays
  editable in the card panel either way. Keep the board Filter matching it when hidden (it matches the card's visible
  text today, so carry the id in a data attribute).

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
