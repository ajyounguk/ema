# Backlog

Open items, next first. Remove an item when it's done (log it in `changelogs/`).

Build plan (agreed 18 Dec 2026, [design.md](design.md) → Build plan): M0 mockups + scaffold → M1 board app by hand,
first deploy → M2 MCP + scoped tokens → M3 passwords, automations, live updates → M4 real boards + first clients.

- **Next: finish M1.** Merged to `main` (18 Dec). Left: create the GitHub repo, tag `v0.2.0` (the image workflow runs
  the tests, then builds and pushes to GHCR), first deploy. The image contents were checked without Docker (prod install
  of exactly what the Dockerfile copies, then `/health`, the page and the API); the first real build is the workflow's.

- **M2: MCP server + named, scoped tokens.** The core already takes an actor and accepts column, row and field names.
- **Small, from M1 (18 Dec):** dragging works with a mouse only (on a phone, move a card with the column/row pickers in
  its panel); no keyboard move yet. The board filter covers the loaded cards only (25 per cell until "show more").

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
