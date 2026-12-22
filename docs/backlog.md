# Backlog

Open items, next first. Remove an item when it's done (log it in `changelogs/`).

Build plan (agreed 18 Dec 2026, [design.md](design.md) → Build plan): M0 mockups + scaffold → M1 board app by hand,
first deploy → M2 MCP + scoped tokens → M3 automations, live updates (passwords done in 0.8.0) → M4 real boards + first clients.

- **Next (UI, 22 Dec): move a card by touch.** Dragging uses the browser's own drag and drop, which is mouse only, so on a phone
  a card only moves with the stage and lane pickers in its panel. Rewrite `drag.js` with pointer events, as the settings' lists
  have (`sortable` in `settings/parts.js`): press and hold to pick a card up (a quick swipe still scrolls), and scroll to
  the next stage when held at the screen's edge. A browser test with touch.
- **Then (UI, 22 Dec): a card opens to be read**, not as an edit form. Today a photo's address shows above the photo and
  notes show raw Markdown (`**early**`). Click a part to edit it. Changes everyday use: mock it up first.
- **Then (UI, 22 Dec): a shorter header on a phone.** Title, purpose, lane, view and filter take a quarter of the screen: fold
  the last three behind one button.

- **README rewrite (22 Dec): for people first, MCP as the extra.** It should serve both people who only want a board and people who
  use it with an AI assistant. Lead with what Ema is: a simple, fully configurable kanban-style board, for anything, run
  locally. Then present MCP as a standout feature, not the main purpose, and say plainly that Ema is complete without it.
  Sell that part with a simple workflow diagram (Mermaid), along the lines of: an AI assistant adds tasks over Ema's MCP →
  you review them on the board → you or the assistant do them → done (the order is open). Check the GitHub description and the guide's
  opening say the same.
  **Make the links to the docs hard to miss:** a short row near the top (User guide, Install, Connect an AI assistant,
  Changelog), and again where each topic comes up. Today the guide is one line about 80 lines down. The app has no link to
  the guide at all: consider a Help link in the settings.

- **From the data model review (19 Dec):**
  - `list_cards` can't filter by a field's value (e.g. a select or a date before X); clients page through all cards.
  - M3: automations point at stages; settle what removing a stage does to its automations.

- **Then M3:** automations (webhook, instruction, with `list_instructions` / `ack_instruction` over MCP),
  live updates (board passwords shipped early, in 0.8.0). Look at splitting `src/mcp.js` if it adds many tools.
- **Next after export (19 Dec): `import_board`** over MCP and in the UI, reading the export format
  ([design.md](design.md) → Export). Settle first: new board vs into an existing one, cards matched on external id
  (cards without one: added, or skipped?), what happens to fields and stages the target lacks, comments and their
  actors, a dry run that says what would change. Design it against real exports.
- **Small, from M1 (18 Dec):** no keyboard move yet. The board filter covers the loaded cards only (25 per cell until "show more").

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
