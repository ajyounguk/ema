# Ema: design

Agreed 18 Dec 2026 in a design interview, then a grilling the same day. This is the v1 spec. The name: an *ema*
(絵馬) is a small wooden plaque people write a wish on and hang on a board at a shrine.

## What it is

A self-hosted kanban board for any kind of ticket: films and TV to watch, jobs around the house, findings from
monitoring jobs that need a look, and later others. Each board is configured for the kind of ticket it holds: its
columns, rows, fields, rules and automations. A built-in MCP server lets AI assistants and scheduled agents read and
work the boards, e.g. a conversation about films ends with the picks on the films board.

## Why build it

The self-hosted kanban apps (Planka, Vikunja, Kanboard, WeKan, Focalboard) cover columns, labels and some custom
fields, and several have community MCP servers bolted on. None lets a board describe its own purpose and rules to an
AI client, or fire instructions for one, and none is designed around MCP as the main way in. That is the point of Ema.

## Principles

**The boards are dumb.** Ema stores and shows; it doesn't think. Boards, columns, rows, cards, fields, comments, an
activity log, and each board's purpose and rules as plain text. The only things it *does* are mechanical: fire a
webhook when a card enters a column, and hand stored instructions to whoever asks.

**The intelligence lives outside**, in the clients that call Ema over MCP: assistant sessions, scheduled agents,
monitoring jobs. Deciding what to recommend, de-duplicating findings, closing a finding when it clears, reminding
about due dates, asking for a rating after a film is watched: all client work. Ema gives them what they need: the
board's rules, an external id per card, create-or-update by that id, and an activity log to see what changed.

**Ema doesn't care who calls or when.** Interactive or scheduled is the calling project's concern. A card moved by
dragging it, by an assistant, by a scheduled job or by a script is treated the same: the same automations fire and the
activity log names the actor.

These are reviewed over time; until then a feature that needs Ema to make a judgement belongs outside it.

## Platform and hosting

| Decision | Choice | Why |
|---|---|---|
| Platform | One Docker container: web UI + MCP server, on a home server | One thing to run; one database |
| Access | LAN + VPN only, **no port forward** | No new attack surface; MCP clients are on the LAN/VPN |
| Transport | Plain HTTP for now | HTTPS can come later from a reverse proxy without a rewrite |
| Users | Single user, no login for now; **optional password per board** | See Passwords. **Several users with logins later** (see Users and sharing): the model is in place, with one default user for now |
| Stack | Node + Express, SQLite (`better-sqlite3`), MCP TypeScript SDK (`@modelcontextprotocol/sdk`), plain HTML/JS/CSS frontend, no build step | JS throughout; small container, easy to hack on |
| Data | One SQLite file in the `/data` volume; WAL checkpointed on stop | A stopped-container copy is consistent. Backups are the host's job (its container-data backup) |
| Schema | **Numbered migrations** (`migrations/001-init.sql`, …) applied in order at start-up and recorded in the DB; a database newer than the code is refused | Real data from the first release on; every later release keeps it |
| Repo | Public GitHub repo, code only | See Public repo |
| Image | GitHub Action builds to GHCR on a version tag | Repeatable, roll back by changing the tag |
| Deploy | Pinned tag + digest, bumped by hand. Never `:latest` | Updates are deliberate |
| Monitoring | `/health` (Docker healthcheck, returns the version) | Plugs into any uptime monitor |

Defaults: dates dd/mm, timezone Europe/London (`TZ`).

## Architecture

```text
 browser ──► REST /api (private to the UI) ─┐
                                            ├─► core ──► SQLite
 clients ──► MCP /mcp (token) ──────────────┘     │
                                                  ├─► activity log
                                                  ├─► automations (webhook, instruction)
                                                  └─► live events (SSE) ──► open boards
```

- **One core, two thin front doors.** Every rule lives in the core: validation, version checks, field retire/delete,
  activity logging, firing automations, live events. The REST API (for the UI) and the MCP server are adapters over it
  with no logic of their own.
- **Every core call carries an actor**: `ui`, or the name of the MCP token. From the first milestone, before MCP
  exists, so nothing changes shape when it arrives.
- **MCP is the only interface for anything outside Ema.** The REST API is the UI's private API: not documented as a
  contract, free to change.

## Model

### Board

- **Name, purpose, rules.** Purpose = one or two lines on what the board is for. Rules = free text on how to use it
  (what a good card looks like, what not to add, how to name things). MCP returns both first, so the board itself says
  how it should be used; nothing board-specific is hard-coded in the MCP server.
- **Columns** (the stages, e.g. To do → Doing → Done): add, rename, reorder, remove. At least one. Removing a column
  that still has cards asks where they go. A column can be marked **done** (Done, Watched, Won't fix): shown muted, and
  it tells clients which columns finish a card.
- **Rows** (swimlanes, e.g. Warnings / Info / Recommendations): none, one or several; add, rename, reorder, remove.
  A board with no rows is a plain kanban. A row is a property of the card, set by whoever creates or moves it (new
  cards default to the first row); it is not worked out from a field. Adding the first row puts every card in it;
  removing the last takes them out again; removing any other row with cards asks where they go.
- **Fields**: the board's ticket type. One kind of ticket per board; a field list per board rather than shared ticket
  types (a board can be exported as a template to reuse its setup).
- **Card size** (19 Dec 2026, migration 006): small, medium or large, for everyone who opens the board. Small is the
  compact look (a 40px thumbnail beside the title); medium has a 72px thumbnail and wider columns (at least 280px);
  large puts the image across the top of the card (a poster wall) with columns of at least 320px. Part of the setup:
  versioned, rolled back and exported with it.
- **Automations**, **password**: see below.
- Archive a board (hidden, kept) or delete it (asks first). Board config changes are versioned and can be rolled back:
  the name, purpose, rules, columns, rows and fields go back as they were; columns and rows added since are removed if
  empty and kept if they hold cards; fields added since are retired; cards stay where they are.
- Columns, rows and fields can be named by id or by name in calls (names are case-insensitive), so clients needn't
  look ids up first.

### Fields

- Types: text, long text (Markdown), number, date, select (fixed options), multi-select / tags, URL, image, checkbox,
  checklist.
  Each field: name, type, required or not, options (selects), shown on the card face or only in the card detail.
- **Image** (19 Dec 2026, migration 005): a picture's web address (http/https), e.g. a film poster. On the card face
  the first image field with a value is a portrait thumbnail (its size follows the board's card size); the card panel shows a preview.
  Ema stores the address only, never the file; the browser loads it directly, with no referrer. Getting the address
  (e.g. from a film database) is the client's job.
- **Checklist** (20 Dec 2026, migration 007): a list of items to tick, each with its text (up to 300 characters) and
  done or not; up to 100 items. Stored on the card as `[{text, done}]`; a client may send a plain string for an item
  not done. On the card face it shows done/total (e.g. ☑ 2/5). In the card panel ticking an item saves it straight
  away; adding, editing, reordering and removing items are saved with the card. Over MCP the whole list is sent
  (ticking one = sending it back changed, with the card's version), so there are no per-item tools or ids.
- **Colour** (20 Dec 2026, migration 008): a switch on a select or multi-select field. When on, each option's chip on
  the card face is tinted with a palette colour by its place in the option list (rename keeps the colour; reordering
  options changes it). Off by default. The lead select (stripe, see Web UI) keeps its own look. Part of the setup.
- **Changing fields on a board with cards** (same rules as the targets in Tickweek): rename freely (fields have a stable
  internal id); delete = **retire** first (hidden, values kept, can be brought back), then delete a retired field
  (asks; values gone); a field's **type is fixed once created** (retire it and add a new one). Over MCP, deleting a
  field needs an explicit confirm.
- **Select options** are stored on cards as the option text, so the cards follow option changes: a **rename** (old →
  new, in place or into another option to merge two) rewrites every card holding it, archived ones too; dropping an
  option that cards hold needs a confirm and clears it from them. Rollback keeps an option that cards still hold.

### Card

- Title (always), description (Markdown), the board's fields.
- Column, row (if the board has rows), position in its cell (drag to reorder; new cards go to the top).
- **External id** (optional, unique per board): a client's own key, e.g. a finding id. Creating a card with an
  external id that exists updates that card instead, so clients can re-send without duplicates.
- **Version**: goes up on every change. A change made from an older version is refused ("this card changed since you
  opened it, reload"), for the UI and MCP alike, so nobody overwrites anybody.
- Comments, created / updated times, archived flag. Links and image addresses only, no attachments or uploads.
- Delete a card (asks first; over MCP needs an explicit confirm). Archiving is the usual way to put one away.

### Long columns and the archive

- A column shows its first 25 cards and "show 25 more (n left)". Nothing moves.
- **Archive per board:** archived cards leave the board but stay in the board's archive view (search, restore).
  Archiving is done by hand (a card, or "archive cards in this column older than N days" as a button) or by a client
  over MCP. Ema never archives by itself.

### Activity log

Every change is logged with its actor: card created, edited, moved (from → to), commented, archived; board config
changed; automation fired (with its result). Clients ask "what changed since X".

## Export

A board as one JSON document (19 Dec 2026): over MCP (`export_board`, read access) and as a download in board
settings (with cards, or the setup only as a template).

- `format: "ema-board"`, `formatVersion` (the export's own, independent of the database schema; changes only when
  the export's shape does), `emaVersion`, `exportedAt`.
- `board`: name, purpose, rules, columns (with done), rows, fields (type, options, required, onFace, retired).
- `cards` (unless the setup only): every card, archived ones flagged, in board order (column, row, position;
  archived last): id, title, column, row, description, fields **by name**, external id, created / updated / archived
  times, comments. A retired field that shares a live field's name is exported as `Name (retired)`.
- Not in it: the activity log, the setup history, card versions, tokens, image files (only their addresses).
- **Import** comes later (backlog), designed against real exports: cards matched on external id.

## Passwords

- Any board can have a password, set and cleared in the UI only (never over MCP). Stored as a salted `scrypt` hash
  (`node:crypto`).
- Entering it unlocks that board for the browser session (cookie, idle timeout). A locked board shows only its name in
  the board list.
- MCP tokens are scoped by board instead (below), so a client can be given a locked board.
- Over plain HTTP on the LAN this keeps out casual eyes. It is not real security.

## Users and sharing

The model is in place; logins and sharing are not built yet, so there is **one default user** (19 Dec 2026).

- **Several users, each with a login**, each owning a set of boards.
- **The owner shares a board** with other users and can take it back at any time. A user a board is shared with
  **works its cards** (add, edit, move, comment, archive) but **can't change the board itself** (name, purpose, rules,
  columns, rows, fields, history, rollback, archive, delete) or share it on, and can **leave** it.
- **Model (migration 004):** a `user` table (name, login and `scrypt` hash, both empty until logins exist; users are
  disabled, never deleted); `board.owner_id`; `board_member` (board, user, the member's own order, who shared it,
  when; goes with its board); `token.user_id`. The default user (id 1) owns every board and token, through the column
  defaults, until the core sets them.
- **Still to build:** logins and sessions; a sharing UI; the core taking the calling user and checking it (a member
  gets the card tools only; a token never sees more than its user's boards, owned or shared, within its own scope);
  board lists per user (the owner's order is `board.position`, a member's is in `board_member`); board names resolved
  within what the caller can see; the activity actor as user plus client (e.g. a user via the `films` token), with a
  migration giving the existing log to the default user.
- Board passwords (below) would mostly be overtaken by logins.

## MCP tokens

- **Named tokens, one per client** (e.g. `films`, `monitoring`), created, changed and revoked on the Tokens page (UI
  only; the core refuses any other actor). The secret (`ema_` + 32 random bytes) is shown once at creation, with a
  ready `.mcp.json` snippet; Ema stores its SHA-256 and the last 4 characters as a hint. One live token per name; a
  revoked name can be reused (same client, new secret).
- Each token is **scoped**: which boards (every board, or a list) and an access level: **read** (boards, cards,
  activity), **write** (also cards: add, edit, move, comment, archive, delete) or **config** (also boards: create,
  change, archive, columns, rows, fields, history and rollback). A token only gets the tools its level allows, and
  boards outside its list answer "not found". A board created by a list-scoped config token joins its list.
- The activity log names the token, so it shows which client did what. "Last used" is noted at most once a minute.
- Ids are never reused (`AUTOINCREMENT`, migration 002), so a deleted board's id can't pass its history, or a token's
  scope, to a new board.

## Automations

A trigger is **a card entering a column** (optionally only in a given row); creating a card in a column counts as
entering it. Whoever moved the card, the same automations fire.

| Action | What happens |
|---|---|
| **Webhook** | `POST` the event as JSON (`event`, board, card with its fields, `from`, `to`, actor, time) to a URL from the board config, e.g. a home-automation webhook that notifies a phone. One attempt, 5 s timeout, result in the activity log. No retries, no templating |
| **Instruction** | Stored text for the clients, e.g. "moved to Watched: ask for a rating and a one-line verdict". Ema records a pending instruction against the card; MCP lists pending instructions (also with `get_board` / `list_cards`) until a client acknowledges one with a note. A client acknowledges only what it actually did; which client can do what is up to the clients |

Later (backlog): email as a third action; card housekeeping (completed dates, recurring tasks, moves); no date
triggers, since reminders are a client's job.

## Live updates

An open board listens on Server-Sent Events: when anyone changes it (another browser, an MCP client), the change shows
within a second. Together with card versions, nothing is silently overwritten.

## MCP server (`/mcp`, Streamable HTTP, token in `Authorization: Bearer …`)

Stateless (a fresh server per request, JSON responses, POST only), so nothing to resume or expire. The server's
instructions tell the client to read `get_board` (purpose and rules) before writing, to use external ids, and to send
card versions; they end with the token's own name, access and boards. Boards are named by id or name; columns, rows
and fields too; card fields are read and written **by name** (Ema stores them by field id).

| Access | Tools |
|---|---|
| read | `list_boards` (purpose, counts), `get_board` (purpose, rules, columns with done flags and counts, rows, fields), `list_cards` (column, row, text, updated since, archived; paged), `get_card` (with comments and recent activity), `get_activity` (per board or across its boards, since a time), `export_board` (above) |
| write | `create_card` (with an external id already on the board: updates, and moves if a column or row is given), `update_card` (needs the version), `move_card`, `comment_card`, `archive_card`, `restore_card`, `delete_card` (needs `confirm: true`) |
| config | `create_board`, `update_board` (name, purpose, rules, card size), `archive_board`, `restore_board`, `add_/update_/remove_column`, `add_/update_/remove_row`, `add_field`, `update_field` (incl. retire, `rename_options`), `delete_field` (retired only, `confirm: true`), `get_board_history`, `rollback_board` |

Not over MCP: tokens, passwords, deleting a board. Still to come: `list_instructions` / `ack_instruction` (with
automations, M3) and `import_board` (backlog).

## Web UI

- Board view with columns across and rows down (no rows = one band); cards show the title and the fields marked for the
  card face; drag and drop between cells; quick add per column; filter on the board.
- Switching boards: the board title is a dropdown listing the boards (locked ones with a lock), plus New board and
  Archived boards. No board tabs or sidebar.
- Card detail: a side panel with column and row pickers, fields, description, comments, activity (actor on each line)
  and any pending instruction.
- Board settings: purpose, card size, rules, columns, rows, fields, export, automations, password. Tokens page.
- Archive view per board. Works on a phone (one column per screen, swipe between them), light and dark.
- **Look: compact** (picked from three mockups, 18 Dec 2026). A thin top bar (name, Tokens, light/dark), then the board
  header (title dropdown, purpose, filter, Archive, Settings). Column titles bold and in sentence case with a count;
  thin column dividers; cards with a 1px border, square-ish corners and a 3px colour stripe on the left (the card's row
  on a board with rows, otherwise a select field such as Film / TV). **On a board with rows**, each row has its own
  header line (row name, then the column titles with that row's counts), which stays at the top while you scroll
  through that row; rows are separated by a thick divider. Done columns are muted. System font, one blue accent.

## Public repo

Code only. No real board data in any tracked file, screenshot or test: the database, exports and anything with real
cards are git-ignored. Examples stay generic: a "Films & TV to watch" or "Tasks" board is fine as a shape (columns,
rows, fields), but demo and screenshot data uses made-up titles and tasks, never real ones.

## Example boards

Shapes only. The real boards are set up after the first deploy, in the UI or over MCP, and are not in the code.

| Board | Columns | Rows | Fields | Automations |
|---|---|---|---|---|
| Films & TV to watch | Suggested → Want to watch → Watching → Watched · Not for us | none | kind (Film / TV), year, where to watch, recommended by, why, rating, verdict | Watched → instruction: ask for a rating and a verdict |
| Tasks | To do → This week → Doing → Done | none | area, due, effort (S / M / L), notes | none |
| Monitoring findings | New → Looking at it → Waiting → Resolved · Won't fix | Warnings · Info · Recommendations | source, area, finding id (= external id), report link, first seen, last seen, times seen | none |

## Build plan

UI first, with MCP soon after (the core is built for it from the start):

| Step | Contents |
|---|---|
| M0 | Mockups (2–3 looks, a films board and a findings board) → pick one. Scaffold: repo, Express, migrations, core with actors, `/health`, Dockerfile |
| M1 | The board app by hand: boards, columns, rows, fields, cards, comments, pagination, archive, activity log. GitHub repo + GHCR action; **first deploy** |
| M2 | MCP server + named, scoped tokens (done 19 Dec 2026, v0.3.0) |
| M3 | Passwords, automations (webhook, instruction), live updates + card versions in the UI |
| M4 | Real boards set up; first clients connected |
