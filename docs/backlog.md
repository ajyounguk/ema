# Backlog

Open items, next first. Remove an item when it's done (log it in `changelogs/`).

Build plan (agreed 18 Dec 2026, [design.md](design.md) → Build plan): M0 mockups + scaffold → M1 board app by hand,
first deploy → M2 MCP + scoped tokens → M3 automations, live updates (passwords done in 0.8.0) → M4 real boards + first clients.

- **From the data model review (19 Dec):** M3: automations point at stages; settle what removing a stage does to its automations.

- **Then M3:** automations (webhook, instruction, with `list_instructions` / `ack_instruction` over MCP).
  Live updates are built (22 Dec), and board passwords shipped early, in 0.8.0. Look at splitting `src/mcp.js` if it adds many tools.
- **Small, over MCP (22 Dec):** no search across boards; `list_cards` has no sort order, and sorting a stage is in the UI only; one card per call. Add one when an MCP client needs it.
- **Small, from M1 (18 Dec):** no keyboard move yet. The board filter covers the loaded cards only (60 per cell until "show more").
- **Bug, small (23 Dec):** search the archived cards, open a result and close it: the search is cleared, because closing the card draws the page again.
- **Bug, small (29 Dec):** on a phone, scrolled right on a board with lanes, cards show beside the lane's name as they scroll under it: the
  heading is only as wide as the stages are on a computer (`--minw` in `style.css`).
- **Small (29 Dec): create a new board from Settings.** Today **New board** is only in the board title dropdown. Add it to Settings too, for
  example beside the board picker or under App settings, opening the same form.

- **Later (19 Dec): users and sharing** ([design.md](design.md) → Users and sharing): logins, each user owns
  boards, the owner shares and takes back, a receiver works the cards but can't change the board's settings or share it
  on, and can leave it. The model is in place and the one user has a login (0.8.0); still to build:
  more users, the sharing UI and the per-user checks in the core. Backups become the admin's; settle the export per user, and look at board import again.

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
- **Later (29 Dec): calendar integration.** Get cards with a date into a calendar, for example an iCal feed per board or an .ics file per card.
  To settle: which date field counts, which stages are included, and how a feed is protected.
- **Parked (18 Dec): shared ticket types.** v1 has one field list per board (plus export/import as a template).
  Revisit only if keeping copies in step becomes a chore.
- **Parked (18 Dec): access from outside the LAN for non-Claude-Code clients** (e.g. claude.ai or the phone app needs a
  public HTTPS endpoint with OAuth). Decided against for v1: no new attack surface.
- **Later:** drop the unused `board_config` table (setup versions, not written since 0.12) in a migration, once nobody
  needs the old versions.
- **Later: HTTPS** via a reverse proxy, if ever needed.
