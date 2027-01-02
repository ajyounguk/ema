# Ema: design

Agreed 18 Dec 2026 in a design interview, then a grilling the same day. This is the v1 spec. The name: an *ema*
(絵馬) is a small wooden plaque people write a wish on and hang on a board at a shrine.

## What it is

A self-hosted kanban board for any kind of ticket: films and TV to watch, jobs around the house, findings from
monitoring jobs that need a look, and later others. Each board is configured for the kind of ticket it holds: its
stages, lanes, fields, rules and automations. A built-in MCP server lets AI assistants and scheduled agents read and
work the boards, e.g. a conversation about films ends with the picks on the films board.

## Why build it

The self-hosted kanban apps (Planka, Vikunja, Kanboard, WeKan, Focalboard) cover columns, labels and some custom
fields, and several have community MCP servers bolted on. None lets a board describe its own purpose and rules to an
MCP client, or fire instructions for one, and none is designed around MCP as the main way in. That is the point of Ema.

## Principles

**The boards are dumb.** Ema stores and shows; it doesn't think. Boards, stages, lanes, cards, fields, comments, an
history, and each board's purpose and rules as plain text. The only things it *does* are mechanical: fire a
webhook when a card enters a stage, and hand stored instructions to whoever asks.

**The intelligence lives outside**, in the MCP clients that call Ema over MCP: assistant sessions, scheduled agents,
monitoring jobs. Deciding what to recommend, de-duplicating findings, closing a finding when it clears, reminding
about due dates, asking for a rating after a film is watched: all MCP client work. Ema gives them what they need: the
board's rules, a client's own id per card, create-or-update by that id, and a history to see what changed.

**Ema doesn't care who calls or when.** Interactive or scheduled is the calling project's concern. A card moved by
dragging it, by an assistant, by a scheduled job or by a script is treated the same: the same automations fire and the
history names the actor.

These are reviewed over time; until then a feature that needs Ema to make a judgement belongs outside it.

## Platform and hosting

| Decision | Choice | Why |
|---|---|---|
| Platform | One Docker container: web UI + MCP server, on a home server | One thing to run; one database |
| Access | LAN + VPN only, **no port forward** | No new attack surface; MCP clients are on the LAN/VPN |
| Transport | Plain HTTP for now | HTTPS can come later from a reverse proxy without a rewrite |
| Users | **App login** (one user, *arr-style; 20 Dec 2026, for an open-source release) plus an **optional password per board** | See Login and passwords. **Several users and sharing later** (see Users and sharing): the model is in place, with one default user for now |
| Stack | Node + Express, SQLite (`better-sqlite3`), MCP TypeScript SDK (`@modelcontextprotocol/sdk`), plain HTML/JS/CSS frontend, no build step | JS throughout; small container, easy to hack on |
| Data | One SQLite file in the `/data` volume; WAL checkpointed on stop | A stopped-container copy is consistent. Ema also backs itself up (22 Dec 2026; see Backup and restore): people who host it can't be counted on to do it |
| Schema | **Numbered migrations** from a **baseline**: `migrations/013-baseline.sql` is the whole schema as of 0.14.0 (squashed 22 Dec 2026); later changes are `014-…` and on, applied in order at start-up and recorded in the DB. A database newer than the code is refused; one older than 0.14.0 must be opened by 0.15.0 first | Real data from the baseline on: every later release keeps it, never edits a shipped migration, and upgrades in place |
| Repo | Public GitHub repo, code only | See Public repo |
| Image | GitHub Action builds to GHCR on a version tag | Repeatable, roll back by changing the tag |
| Deploy | Pinned tag + digest, bumped by hand. Never `:latest` | Updates are deliberate |
| Monitoring | `/health` (Docker healthcheck, returns the version) | Plugs into any uptime monitor |

Defaults: dates dd/mm/yyyy, always with the year (2 Jan 2027: it used to be left out for the current year), timezone Europe/London (`TZ`).

## Architecture

```mermaid
flowchart LR
  browser[Browser UI] -->|REST /api, private to the UI| core
  clients[MCP clients] -->|MCP /mcp, token| core
  core[Core] --> db[(SQLite)]
  core --> log[History]
  core --> auto[Automations: webhook, instruction]
  core --> live[Live events, SSE] --> boards[Open boards]
```

- **One core, two thin front doors.** Every rule lives in the core: validation, version checks, field retire/delete,
  the history, firing automations, live events. The REST API (for the UI) and the MCP server are adapters over it
  with no logic of their own.
- **Every core call carries an actor**: the client (`ui`, or the name of the MCP token) and the user (the logged-in
  user, or the token's user). From the first milestone, before MCP exists, so nothing changes shape when it arrives.
- **MCP is the only interface for anything outside Ema.** The REST API is the UI's private API: not documented as a
  contract, free to change.

## Model

### Board

- **Name, purpose, rules.** Purpose = one or two lines on what the board is for. Rules = free text on how to use it
  (what a good card looks like, what not to add, how to name things). MCP returns both first, so the board itself says
  how it should be used; nothing board-specific is hard-coded in the MCP server.
- **Stages and lanes** (20 Dec 2026; were columns and rows, renamed everywhere: UI, REST, MCP, export,
  database). The two directions of a board mean different things:
  - a **stage** is a card's **state**, and moving it to another stage is a **transition** (To do → Doing → Done,
    Suggested → Watched). Shown as columns, left to right;
  - a **lane** is a **group or kind** of card that it mostly keeps (Film / TV, Warnings / Info). Shown as bands across.
  
  The test for a board's settings: if a card changes it often, it's a stage; if rarely, a lane; if it's only a label to
  read or filter on, a select field.
- **Stages**: add, rename, reorder, remove. At least one. Removing a stage that still has cards asks where they go. A
  stage can be marked **finished** (Done, Watched, Won't fix; called `done` before 0.14): shown like any other stage, and it tells MCP clients where work ends.
  A stage can have a **colour** (0.10.0): none (the default) or one of the six palette colours, shown as
  its title in that colour, a bar of it across the top, a faint wash behind its heading and a fainter one behind its
  cards, in every lane (uncoloured stages get a grey bar). Part of the settings, in `get_board` and exports (`colour`, left out when none) and set with `add_/update_stage` (`colour`
  1-6 or `"none"`).
- **Lanes**: one or several (0.11.0: every board has at least one; until then a board could have
  none, which turned out confusing: adding the first lane pulled every card into it). A new board gets one called
  **Main** unless given lanes. **While a board has only one lane, no lane header is shown**: it looks and works as a
  plain kanban. Add, rename, reorder, remove: a new lane starts empty, removing a lane with cards asks where they go,
  and the last lane can't be removed (rename it instead). A lane is a property of the card, set by whoever creates or
  moves it (new cards default to the first lane); it is not worked out from a field.
- **No labels for the axes** (dropped in 0.11.0): it's always **Stage** and **Lane**. Until then a board
  could rename them ("Status", "Kind"), which put a second word for the same thing on screen; the stage and lane names
  already say what they are, and the purpose and rules say the rest.
- **Fields**: the board's ticket type. One kind of ticket per board; a field list per board rather than shared ticket
  types (a board can be exported as a template to reuse its settings).
- **Card size** (19 Dec 2026; reworked 29 Dec 2026): small, medium (the default) or large, for everyone who opens the board. A size is
  **which fields a card shows**, picked per board in one table (**What cards show**: a row per field, a column per size), and nothing
  else: it doesn't change how wide stages are or how big text is. The title always shows.
  - **A stage can have its own card size**, or follow the board's: a long Watched or Done stage in small cards, the rest in medium.
  - **Small cards with one short field or none are a list**, one line each (short: not a picture or long text). That is a rule, not a
    fourth size: a separate List size and the **View: Cards | List** switch per browser were both dropped for it.
  - **A new field** shows on large cards, on medium if it is one of the first three, and on small if it is the first short one.
  - The text filter looks through every field that shows at some size, so it finds the same cards whatever size they are.
  - Sizes per lane were left out: something would have to say which wins where a stage and a lane differ.
  - Until then a size was how big cards, pictures and stages were, for the whole board, and each field had one "show on card" tick. The
    upgrade shows those fields at every size, and moves small boards to medium so that none turns into a list by surprise.
- **Cards per row** (29 Dec 2026): how many cards a stage shows side by side, 1 (the default) to 5, for everyone who opens the board. It's for
  a long stage, such as Watched or Done, on a wide screen.
  - **The stage gets wider**: it takes that many shares of the board's width, so cards stay about as wide in every stage. A stage is never
    narrower than one card, and keeps its width when it's empty.
  - **It's a maximum**: a stage shows fewer before the board has to scroll sideways. The phone layout (760px and under) always shows 1.
  - Cards read left to right, then down, and the cards in a row are as tall as the tallest, so the order stays plain.
  - Set on stages only: a default for the board was left out, as it would widen every stage alike. "Cards per stage" was avoided as a name: on a
    kanban board that is a limit on how many cards a stage may hold.
  - The board loads 60 cards per stage and lane at a time (25 before), which fills whole rows at 1 to 5.
- **Automations**, **password**: see below (Login and passwords).
- Archive a board (hidden, kept) or delete it (UI only; asks for the user's login password,
  checked on the server, wrong guesses slowed).
- **No versions or rollback of a board's settings** (dropped 21 Dec 2026, for 0.12). Every edit used to save a snapshot to
  roll back to: far too fine-grained, and it couldn't bring back card values that a settings change had cleared. Undo is a
  backup's job: an MCP client saves an `export_board` before a change that loses data or a rework of the board, not
  before every small edit (the server's instructions and the tools that lose data say so); a person presses **Back up now**. Settings changes are still logged with who made them (**History** in settings), with the old
  text when the purpose or rules change. The `board_config` table stays, unused, so an upgrade deletes nothing.
- Stages, lanes and fields can be named by id or by name in calls (names are case-insensitive), so MCP clients needn't
  look ids up first.

### Fields

- Types: text, long text (Markdown), number, date, select (fixed options), multi-select / tags, link, image, checkbox,
  checklist.
  Each field: name, type, required or not, options (selects), the card sizes that show it (none: only when the card is opened).
- **Long text on the card face** (20 Dec 2026): a paragraph of its own, Markdown dropped, cut to 3 lines,
  with the whole text on hover (e.g. a film's synopsis).
- **Order on the card face** (29 Dec 2026): the fields follow the board's field order, long text included: short fields share a line until a
  long text comes between them. The picture stays beside the title. An open card groups them instead: short fields first, then long
  text and checklists, each group in the board's order.
- **Image** (19 Dec 2026): a picture's web address (http/https), e.g. a film poster. On the card face
  the first image field with a value is a portrait picture beside the title. Its **picture size** is the field's own setting (29 Dec 2026), the
  same at every card size: small (40px wide), medium (72px, the default) or large (half the card, at most 160px). An open card shows the whole picture.
  Ema stores the address only, never the file; the browser loads it directly, with no referrer. Getting the address
  (e.g. from a film database) is the MCP client's job.
- **Checklist** (20 Dec 2026): a list of items to tick, each with its text (up to 300 characters) and
  done or not; up to 100 items. Stored on the card as `[{text, done}]`; an MCP client may send a plain string for an item
  not done. On the card face it shows done/total (e.g. ☑ 2/5). On an open card ticking an item saves it straight
  away; adding, editing, reordering and removing items are done in the card's form. Over MCP the whole list is sent
  (ticking one = sending it back changed, with the card's version), so there are no per-item tools or ids.
- **Chip colours** (20 Dec 2026): a select or multi-select field has a colour
  mode for its chips on the card face. **None** (grey, the default); **per option** (each option a palette colour by
  its place in the option list: rename keeps the colour, reordering options changes it); **field** (every chip of the
  field in the field's one palette colour, so you can tell at a glance which field a chip belongs to, e.g. all
  streaming services red, all genres blue). Every select field holds a palette colour (1-6, the palette only, no free
  hex, so chips stay readable in light and dark), used in field mode; a new one gets the first colour no other live
  field on the board has, round again past 6. Other field types have no colour: they show their name on the face.
  The lead select (stripe, see Web UI) follows its mode too: the field's colour, a colour per option, or none (a
  plain stripe and label). Before 0.9 it was always per option, so the upgrade set existing lead selects to per
  option. Part of the settings.
- **Changing fields on a board with cards** (same rules as the targets in Tickweek): rename freely (fields have a stable
  internal id); delete = **retire** first (hidden, values kept, can be brought back), then delete a retired field
  (asks; values gone); a field's **type is fixed once created** (retire it and add a new one). Over MCP, deleting a
  field needs an explicit confirm.
- **Select options** are stored on cards as the option text, so the cards follow option changes: a **rename** (old →
  new, in place or into another option to merge two) rewrites every card holding it, archived ones too; dropping an
  option that cards hold needs a confirm and clears it from them.

### Card

- Title (always), description (Markdown), the board's fields.
- Stage, lane, position in its cell (drag to reorder; new cards go to the top).
- **Sorting a stage** (2 Jan 2027): a tool that puts the cards of one stage, in one lane, in order **once**, by title, date added, or a text, number,
  date or select field. The order by hand stays the only order a board has. Blanks go last either way, equal cards keep their order, selects follow their
  option order. Only positions change: no new card versions, nothing in the history. Undo is offered in the message, until a card moves.
  - A lasting sort order per stage was considered and left out: a card couldn't be dragged up or down in a sorted stage, and the board would
    need to show which stages those are.
  - UI only: an MCP client can already put cards in order with `move_card`.
- **MCP client's id for a card** (`client_card_id`, called external id before 0.14; optional, unique per board): an MCP client's own key, one it can work out again without storing a
  mapping (an IMDb id, a finding id), so not a random GUID. Set by the MCP client; a card made in the UI has none,
  and the UI only shows it (22 Dec 2026: changing one by hand could make the client's next re-send a duplicate); a client can add
  one to a hand-made card with `update_card`. Creating a card with one that exists updates that card instead, so MCP clients can re-send without
  duplicates. **An archived card stays archived** when its id is re-sent (20 Dec 2026): it is updated, the reply says
  `archived: true`, and a given stage or lane is not applied; restoring it is the MCP client's call (a returning finding
  should come back, a film already put away shouldn't). Matching cards that have none (e.g. by title) is
  the MCP client's job too. Never shown on the card face (since 0.9.3; it's for MCP clients), only under an open card's history; the filter still matches it.
- **Version**: goes up on every change. A change made from an older version is refused ("this card changed since you
  opened it, reload"), for the UI and MCP alike, so nobody overwrites anybody.
- Comments, created / updated times, archived flag. Links and image addresses only, no attachments or uploads.
- Delete a card (asks first; over MCP needs an explicit confirm). Archiving is the usual way to put one away.

### Long stages and the archive

- A stage shows its first 60 cards and "show 60 more (n left)". Nothing moves.
- **Archive per board:** archived cards leave the board but stay in the board's archive view (search, restore).
  Archiving is done by hand (a card, or "archive cards in this stage older than N days" as a button) or by an MCP client
  over MCP. Ema never archives by itself.

### History

Every change is logged with its actor: card created, edited, moved (from → to), commented, archived; board settings
changed; automation fired (with its result). MCP clients ask "what changed since X".

## Export

A board as one JSON document (19 Dec 2026): over MCP (`export_board`, read access; with cards, or the
settings only as a template). In the UI there is one export, of everything, on the Backup & restore page (22 Dec 2026):
`format: "ema-boards"` with a list of `boards`, each in the shape below. A download per board was for MCP clients' needs, not people's.

- `format: "ema-board"`, `formatVersion` (the export's own, independent of the database schema; changes only when
  the export's shape does), `emaVersion`, `exportedAt`.
- `board`: name, purpose, rules, card size, stages (with finished, colour, their own card size and cards per row), lanes, fields
  (type, options, required, showOn, pictureSize, colourMode, fieldColour, retired). `formatVersion` 5 since 0.18 (0.19 added a stage's `cardsPerRow`, given when it's over 1; `showOn` for `onCard`, `pictureSize`, a stage's `cardSize`; 4, 0.14: one name for each idea: `clientCardId`, `finished`, `onCard`, type `link`; 3, 0.9: colour modes; 2,
  since 0.8, had stages and lanes and a `colour` switch; 1 had columns and rows).
- `cards` (unless the settings only): every card, archived ones flagged, in board order (stage, lane, position;
  archived last): id, title, stage, lane, description, fields **by name**, the client's own id, created / updated / archived
  times, comments. A retired field that shares a live field's name is exported as `Name (retired)`.
- Not in it: the history, card versions, tokens, the board password, image files (only their
  addresses).
- **No import** (22 Dec 2026): getting data back is a backup's job, and an MCP client can rebuild a board from its export with the
  tools it has. Look again with several users, when restoring everything to fix one person's board costs the others.

## Backup and restore

Agreed 22 Dec 2026, like Radarr and Sonarr: the whole app in one file, for anyone who hosts Ema.

- **A backup is a copy of the database**, in `backups/` in the data folder: daily (03:00 local, caught up if missed, the last 7 kept), before a
  migration (no backup, no upgrade), before a restore, and on demand. No settings for the time or the number: simplest first.
- **Restore swaps the database while Ema runs**, so it doesn't rely on the container restarting itself. The backup is checked, copied,
  migrated and opened first, and the current state is backed up; if the swap still fails, that copy goes back in. Every session ends.
- **The admin's job.** The first user is the admin (`user.admin`), checked in one place (`checkAdmin`). Download, restore and export
  ask for the **login password**; board passwords don't apply, as the admin can do anything. The limit: someone who knows the
  login password can read a locked board this way, until people have logins of their own.
- **A new, empty Ema can be restored without a login**, like setting one up. Not once it has a board, even after a login reset.
- An uploaded file is refused if it isn't an Ema database, is damaged, is from a newer version or from before 0.14.0, or has
  triggers or views in it (Ema has none, and they would run by themselves).

## Login and passwords

Agreed 20 Dec 2026 (to build with the stages and lanes refactor, backlog). Light but safe: enforced on the server,
with its limits stated in the README.

- **App login**, like Radarr and Sonarr: one user (the default user) with a username and password, set on the first
  visit (an existing install too). Always required, including from local addresses (behind Docker's port mapping
  "local" can't be trusted). A session cookie (random, HttpOnly, SameSite=Strict) lasts 30 days and renews while in
  use; logout in the header. Every REST route except login and `/health` needs a session.
- **Board passwords**, inside the login: any board can have one, set and cleared in the UI only (never over MCP).
  Entering it unlocks that board for the session (idle timeout); a locked board shows only its name, with a lock, in
  the board list, and every REST route touching it (cards, settings, export, history) is refused until unlocked.
  Changing the password ends its unlocks.
- Passwords are stored as salted `scrypt` hashes (`node:crypto`). Wrong guesses are slowed (a delay each, a pause
  after 5). Unlocks live in memory: a restart locks the boards again.
- **Forgotten:** a script run inside the container resets the login or clears a board's password.
- **MCP tokens** are unaffected (like *arr API keys): scoped by board, so an MCP client can be given a locked board.
- **Limits:** plain HTTP, so anyone capturing LAN or VPN traffic sees passwords and data; no encryption at rest
  (whoever reads the database file or a backup sees everything); a token for every board reads locked ones too.

## Users and sharing

The model is in place and the default user has a login (0.8); more users and sharing are not built yet, so there is
**one user** (20 Dec 2026).

- **Several users, each with a login**, each owning a set of boards.
- **The owner shares a board** with other users and can take it back at any time. A user a board is shared with
  **works its cards** (add, edit, move, comment, archive) but **can't change the board itself** (name, purpose, rules,
  stages, lanes, fields, archive, delete) or share it on, and can **leave** it.
- **Model:** a `user` table (name, login and `scrypt` hash, both empty until logins exist; users are
  disabled, never deleted); `board.owner_id`; `board_member` (board, user, the member's own order, who shared it,
  when; goes with its board); `token.user_id`. The default user (id 1) owns every board and token, through the column
  defaults, until the core sets them.
- **Still to build:** more users (adding them, each with a login); a sharing UI; the core taking the calling user and checking it (a member
  gets the card tools only; a token never sees more than its user's boards, owned or shared, within its own scope);
  board lists per user (the owner's order is `board.position`, a member's is in `board_member`); board names resolved
  within what the caller can see; the history's actor as user plus client (e.g. a user via the `films` token), with a
  migration giving the existing log to the default user.
- Board passwords stay alongside logins: they lock a board inside a logged-in browser.
- **Backups with several users:** the admin's only. A restore changes everyone's boards, brings back shares taken away and users
  disabled since, and an admin can read everyone's boards in a backup: say so. To settle: an export of your own boards for each user.
- **In place since 0.8:** the app login for the default user, sessions, and the user next to the
  client on every change (`user_id` on `history`, `comment`, `board_config`; the actor stays the client: `ui` or a
  token's name).

## MCP tokens

- **Named tokens, one per MCP client** (e.g. `films`, `monitoring`), created, changed and revoked on the Tokens page (UI
  only; the core refuses any other actor). The secret (`ema_` + 32 random bytes) is shown once at creation, with a
  ready `.mcp.json` snippet; Ema stores its SHA-256 and the last 4 characters as a hint. One live token per name; a
  revoked name can be reused (same MCP client, new secret).
- Each token is **scoped**: which boards (every board, or a list) and an access level: **read** (boards, cards,
  history), **write** (also cards: add, edit, move, comment, archive, delete) or **settings** (also boards: create,
  change, archive, stages, lanes, fields). A token only gets the tools its level allows, and
  boards outside its list answer "not found". A board created by a list-scoped settings token joins its list.
- The history names the token, so it shows which MCP client did what. "Last used" is noted at most once a minute.
- Ids are never reused (`AUTOINCREMENT`), so a deleted board's id can't pass its history, or a token's
  scope, to a new board.

## Automations

A trigger is **a card entering a stage** (optionally only in a given lane); creating a card in a stage counts as
entering it. Whoever moved the card, the same automations fire.

| Action | What happens |
|---|---|
| **Webhook** | `POST` the event as JSON (`event`, board, card with its fields, `from`, `to`, actor, time) to a URL from the board's settings, e.g. a home-automation webhook that notifies a phone. One attempt, 5 s timeout, result in the activity log. No retries, no templating |
| **Instruction** | Stored text for the MCP clients, e.g. "moved to Watched: ask for a rating and a one-line verdict". Ema records a pending instruction against the card; MCP lists pending instructions (also with `get_board` / `list_cards`) until an MCP client acknowledges one with a note. An MCP client acknowledges only what it actually did; which MCP client can do what is up to the MCP clients |

Later (backlog): email as a third action; card housekeeping (completed dates, recurring tasks, moves); no date
triggers, since reminders are an MCP client's job.

## Live updates

An open board listens on Server-Sent Events: when anyone changes it (another browser, an MCP client), the change shows
within a second. Together with card versions, nothing is silently overwritten.

- **The stream says only that the board changed**, as a revision number kept in memory; the page then loads the board as usual, so there
  is one way to draw it. A burst of changes is one reload, and a page that already has that revision does nothing.
- **It doesn't get in the way:** a card being dragged, a filter being typed, an open menu, the scroll position and the focus stay as they are.
  An open card follows changes and keeps a half-typed comment. A form keeps what was typed and says the card changed.
- **Locks still hold.** The login and the board's lock are checked before every message, and a page updating itself doesn't count as using
  a locked board, so it still locks after 30 minutes unused.
- **Nothing is open while the tab is hidden:** browsers allow about six connections to one server over plain HTTP, and each open board
  takes one. Coming back to the tab catches up.
- Only the board view is live; the settings pages load when opened.

## MCP server (`/mcp`, Streamable HTTP, token in `Authorization: Bearer …`)

Stateless (a fresh server per request, JSON responses, POST only), so nothing to resume or expire. The server's
instructions tell the MCP client to read `get_board` (purpose and rules) before writing, to give cards their own ids, and to send
card versions, explain stages (states) and lanes (groups), and say an archived card stays archived when its
`client_card_id` is re-sent; they end with the token's own name, access and boards. Boards are named by id or name; stages, lanes
and fields too; card fields are read and written **by name** (Ema stores them by field id).

| Access | Tools |
|---|---|
| read | `list_boards` (purpose, counts), `get_board` (purpose, rules, stages with finished flags and counts, lanes, fields), `list_cards` (stage, lane, field values, text, updated since, archived; paged), `get_card` (with comments and recent history), `get_history` (per board or across its boards, since a time), `export_board` (above) |
| write | `create_card` (with a `client_card_id` already on the board: updates, and moves if a stage or lane is given, unless archived), `update_card` (needs the version), `move_card`, `comment_card`, `archive_card`, `restore_card`, `delete_card` (needs `confirm: true`) |
| settings | `create_board`, `update_board` (name, purpose, rules, card size), `archive_board`, `restore_board`, `add_/update_/remove_stage`, `add_/update_/remove_lane`, `add_field`, `update_field` (incl. retire, `rename_options`), `delete_field` (retired only, `confirm: true`) |

Tools that take a card take Ema's id (a number) or the client's own (`client_card_id`, text; with `board` if it's on more than one
active board the token sees). Without `board`, a client's own id skips archived boards; if the only match is on one, the error names it.

A parameter a tool doesn't have is refused, not ignored (0.14), so a client still using an old name finds out at once.

Not over MCP: tokens, the login, board passwords, deleting a board. Tokens bypass the login and board passwords. Still to come: `list_instructions` / `ack_instruction` (with
automations, M3) and `import_board` (backlog).

## Web UI

- Board view with stages as columns across and lanes as bands down (one lane = one band, no lane header); cards show the title and the
  fields marked for the card face; drag and drop between cells, with a mouse or (press and hold) a finger; adding a card per stage opens the card panel
  as a new card (every field, required ones marked; made on Save, nothing on cancel); filter on the board.
- **One bar at the top** (22 Dec 2026; picked from mockups, over two rows): the plaque, the board title, its purpose, the lane and text
  filters, then account, light/dark and the cog. Under 960px wide the controls fold behind a sliders button, with light/dark and the purpose,
  and a line says what a filter is showing, so cards don't seem to be missing. The settings have the same bar.
- Switching boards: the board title is a dropdown listing the boards (locked ones with a lock), plus New board and
  Archived boards. No board tabs or sidebar.
- Card detail: a side panel, with a thin line in the card's stripe colour down its left; in the dark theme it's a shade
  lighter than the board, so it stands clear of it (22 Dec 2026). **A card opens to be read** (22 Dec 2026; picked from two mockups, over clicking any part to edit
  it: an Edit button is more deliberate): picture, filled-in fields, formatted text, comments, any pending instruction, and
  history (actor on each line) folded away with the client's id. Stage, lane, ticks and comments work there and save
  straight away. **Edit** turns the card into a form where everything, stage and lane included, waits for Save.
- **Settings** (22 Dec 2026; picked from three mockups: a plain list, over a sidebar that folds and expands, and tabs): one place for a board's and the app's,
  opened by the cog. A list of pages on the left, one open at a time, each with its own address (`#/b/3/settings/fields`,
  `#/settings/tokens`). On a phone the list is a screen of its own. A board picker at the top of the list, so nobody has to go to a
  board to change its settings. Three groups, what people change most first: **Board settings** (name & appearance, stages, card
  fields, lanes, archived cards, password, history, archive or delete), **App settings** (account, backup & restore, archived boards) and
  **AI access over MCP** (AI rules for this board, access tokens). Then **Help**: a link
  to the user guide on GitHub, at the tag of the version running. The version, marked alpha, is at the foot of the list.
- **Settings only MCP clients use stay in the last group**, marked optional, so someone using Ema without one can ignore them: the
  rules, and the finished flag on stages (`done` over MCP), which doesn't change how the board looks. Each page says what it is for in a line or two.
- Login page (first visit: set up the login), unlock page for a board with a password, a Lock button on an unlocked one.
- Archive view per board. Works on a phone (one stage per screen, swipe between them), light and dark.
- **Logo** (22 Dec 2026): a smiling plaque hung on its cord (`public/icons/`), beside the name in its own round lower-case lettering, in
  the text's colour; the top bar has the plaque alone (`logo` and `mark` in `util.js`). The README's copy (`docs/logo.svg`) has orange
  lettering, which reads on a light and a dark page, so it needs only one file.
- **Look: compact** (picked from three mockups, 18 Dec 2026). One thin bar, then the board. Stage titles bold and in sentence case with a count;
  **each stage is a panel** (20 Dec 2026, after Jira's board): its title row and its cards share one tint, rounded
  top and bottom, with a faint outline round it, a line under the title where the cards start, and a gap between
  stages, so it's plain which cards are in which stage; a panel runs to the foot of the board even when empty (an empty
  finished stage, or an empty stage in a lane without the add button, says "No cards"); finished stages have a quieter tint;
  the panel lights up as a drop target while dragging. Alternating shades per stage were tried on the demo and dropped
  (20 Dec): with the outlines they added nothing. Every count (stage and lane) is the same grey pill. Cards with a 1px border,
  square-ish corners and a 3px colour stripe on the left (the card's lane on a board with two lanes or more, otherwise a select
  field such as Film / TV), lighter than the panel they sit on. **On a board with two lanes or more**, each lane has its own header
  line (lane name, then the stage panels' titles with that lane's counts), which stays at the top while you scroll
  through that lane; lanes are separated by a gap and a thin line. System font, one blue accent.

## Public repo

Code only. No real board data in any tracked file, screenshot or test: the database, exports and anything with real
cards are git-ignored. Examples stay generic: a "Films & TV to watch" or "Tasks" board is fine as a shape (stages,
lanes, fields), but demo and screenshot data uses made-up titles and tasks, never real ones.

## Example boards

Shapes only. The real boards are set up after the first deploy, in the UI or over MCP, and are not in the code.

| Board | Stages | Lanes | Fields | Automations |
|---|---|---|---|---|
| Films & TV to watch | Suggested → Want to watch → Watching → Watched · Not for us | none | kind (Film / TV), year, where to watch, recommended by, why, rating, verdict | Watched → instruction: ask for a rating and a verdict |
| Tasks | To do → This week → Doing → Done | none | area, due, effort (S / M / L), notes | none |
| Monitoring findings | New → Looking at it → Waiting → Resolved · Won't fix | Warnings · Info · Recommendations | source, area, finding id (= the client's own id), report link, first seen, last seen, times seen | none |

## Build plan

UI first, with MCP soon after (the core is built for it from the start):

| Step | Contents |
|---|---|
| M0 | Mockups (2–3 looks, a films board and a findings board) → pick one. Scaffold: repo, Express, migrations, core with actors, `/health`, Dockerfile |
| M1 | The board app by hand: boards, columns, rows, fields, cards, comments, pagination, archive, activity log. GitHub repo + GHCR action; **first deploy** |
| M2 | MCP server + named, scoped tokens (done 19 Dec 2026, v0.3.0) |
| M3 | Automations (webhook, instruction), live updates + card versions in the UI (login and passwords moved to 0.8.0, 20 Dec) |
| M4 | Real boards set up; first MCP clients connected |
