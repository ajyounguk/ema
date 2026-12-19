# Backlog

Open items, next first. Remove an item when it's done (log it in `changelogs/`).

Build plan (agreed 18 Dec 2026, [design.md](design.md) → Build plan): M0 mockups + scaffold → M1 board app by hand,
first deploy → M2 MCP + scoped tokens → M3 passwords, automations, live updates → M4 real boards + first clients.

- **Small (18 Dec):** the image workflow warns that `docker/metadata-action@v5` targets Node 20 (deprecated on GitHub
  runners); move to its next major when there is one.

- **From the data model review (19 Dec):**
  - Re-sending an external id that belongs to an archived card updates it and leaves it archived (the reply says
    `archived: true`). Queued (19 Dec), decide later: say so in the spec and the MCP instructions (the
    client restores it; recommended, dumb boards), or restore it.
  - `list_cards` can't filter by a field's value (e.g. a select or a date before X); clients page through all cards.
  - M3: automations point at columns, but rollback doesn't cover them; settle what a rollback that removes a
    column does to its automations.

- **Next: M3:** passwords, automations (webhook, instruction, with `list_instructions` / `ack_instruction` over MCP),
  live updates.
- **Later (19 Dec): `export_board` / `import_board`** over MCP and in the UI: a board's setup as a JSON template,
  optionally with cards (in the spec's draft tool list; left out of M2). A client wants it with cards as a data baseline
  that survives an alpha upgrade: an export `formatVersion` independent of the DB schema, cards matched on external id.
- **Idea (19 Dec): images on cards**, e.g. a film poster. Light version: a URL field that the card face renders as an
  image (the link only, so Ema stores no files). From a films-board client.
- **Small, from M1 (18 Dec):** dragging works with a mouse only (on a phone, move a card with the column/row pickers in
  its panel); no keyboard move yet. The board filter covers the loaded cards only (25 per cell until "show more").

- **Later (19 Dec): users and sharing** ([design.md](design.md) → Users and sharing): logins, each user owns
  boards, the owner shares and takes back, a receiver works the cards but can't change the board's setup or share it
  on, and can leave it. The model is in place (migration 004, one default user); still to build: logins, the sharing
  UI and the per-user checks in the core. Open: whether M3's board passwords are still worth building.

- **Later (18 Dec): email action.** A third automation next to webhook and instruction (card enters a column → fixed
  message to a fixed address). Own SMTP credentials in the container environment, revocable on their own.

- **Later (18 Dec): TMDB lookup for Film & TV.** Poster, year, genres, runtime, UK "where to watch" (JustWatch data via
  TMDB), from a free API key in the container's environment. Plain cards in v1. Check it against the dumb-boards
  principle first: the lookup could be done by the client over MCP instead.
- **Later (18 Dec): Christmas presents board.** Password-locked. Decide how it relates to the existing gift workflow
  and its Trello board (replace, import, or keep separate) before building anything.
- **Later (18 Dec): card housekeeping automations.** Set a completed date, recurring tasks (recreate on Done),
  auto-archive after N days in a column, move to another board. Out of v1 under the dumb-boards principle; revisit
  when reviewing it.
- **Parked (18 Dec): shared ticket types.** v1 has one field list per board (plus export/import as a template).
  Revisit only if keeping copies in step becomes a chore.
- **Parked (18 Dec): access from outside the LAN for non-Claude-Code clients** (e.g. claude.ai or the phone app needs a
  public HTTPS endpoint with OAuth). Decided against for v1: no new attack surface.
- **Later: HTTPS** via a reverse proxy, if ever needed.
