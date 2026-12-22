# Backlog

Open items, next first. Remove an item when it's done (log it in `changelogs/`).

Build plan (agreed 18 Dec 2026, [design.md](design.md) → Build plan): M0 mockups + scaffold → M1 board app by hand,
first deploy → M2 MCP + scoped tokens → M3 automations, live updates (passwords done in 0.8.0) → M4 real boards + first clients.

- **Next (UI, 22 Dec): a shorter header on a phone.** Title, purpose, lane, view and filter take a quarter of the screen: fold
  the last three behind one button.

- **README: small sketches that show the ideas (22 Dec).** "Make it yours" explains board, stage, lane, field and card in
  words only. Add a simple sketch or two (small pictures, not screenshots) that show what each one looks like: a board
  with its stages as columns, a lane as a band across them, and a card with its fields pointed out. Then go through the
  rest of the README and add one wherever a picture explains it faster. Likely places: the sticky-notes wall in the
  intro, one mini board per use in "What you can use it for", and "How it runs" (one computer runs Ema, the other
  devices open it in a browser). They must read well in light and dark, and on a phone. Try a mockup first.

- **A Help link in the app (22 Dec):** nothing in the app links to the [guide](guide.md). Consider one in the settings.

- **From the data model review (19 Dec):**
  - `list_cards` can't filter by a field's value (e.g. a select or a date before X); clients page through all cards.
  - M3: automations point at stages; settle what removing a stage does to its automations.

- **Then M3:** automations (webhook, instruction, with `list_instructions` / `ack_instruction` over MCP),
  live updates (board passwords shipped early, in 0.8.0). Look at splitting `src/mcp.js` if it adds many tools.
- **Next after export (19 Dec): `import_board`** over MCP and in the UI, reading the export format
  ([design.md](design.md) → Export). Settle first: new board vs into an existing one, cards matched on `client_card_id`
  (cards without one: added, or skipped?), what happens to fields and stages the target lacks, comments and their
  actors, a dry run that says what would change. Design it against real exports.
- **Small, from M1 (18 Dec):** no keyboard move yet. The board filter covers the loaded cards only (25 per cell until "show more").

- **Later (19 Dec): users and sharing** ([design.md](design.md) → Users and sharing): logins, each user owns
  boards, the owner shares and takes back, a receiver works the cards but can't change the board's settings or share it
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
