# Ema

A self-hosted kanban board for any kind of ticket, with a built-in MCP server so an AI assistant can read and work
the boards. Each board is configured for what it holds: columns, rows (swimlanes), fields, its purpose and rules,
and simple automations (webhooks, instructions for the assistant). The boards stay dumb: the intelligence comes
from outside, over MCP.

The name: an *ema* (絵馬) is a small wooden plaque people write a wish on and hang on a board at a shrine.

> **Alpha.** Everything is subject to change, and upgrades won't be backwards compatible until the beta: a new
> version may need a fresh database. Don't keep anything in it you can't lose.

**Status:** v0.7.0, alpha. The board app (boards with columns, rows and fields, cards with drag and drop, a
card panel, comments, an archive, settings with a history you can roll back), image fields shown as thumbnails,
checklists, coloured option chips, a board-wide card size, board export to JSON, and the MCP server with named, scoped tokens. Automations, live updates and board passwords come next.
Spec: [docs/design.md](docs/design.md). Plan and open items: [docs/backlog.md](docs/backlog.md).

![A films board: five columns from Suggested to Not for us, cards showing kind, year, where to watch and rating](docs/screenshots/board.png)

## What it's for

A board is a shared to-do list between you and your AI assistants. The columns are the hand-offs: who acts next, and
what they're allowed to do, is written in the board's rules, and the activity log shows who did what. Three common
shapes:

**1. The AI finds work, you approve it, the AI does it.**
`Proposed → Approved → Done` (plus `Rejected`)
- A scheduled agent checks your projects for outdated dependencies and files one card per finding (its own id as the
  external id, so re-runs don't duplicate). You drag the ones you agree with to Approved; the next run picks those up,
  makes the change and moves the card to Done with a comment saying what it did.
- An assistant suggests films after a chat about what you like; you move the ones you fancy to To watch and the rest
  to Not for us; next time it can see what you picked and what you passed on.

**2. You create the task, the AI reviews it, you approve the outcome, the AI carries it out.**
`New → Reviewed → Approved → Done`
- You add "Replace the garden fence". An assistant reviews it: questions, a rough plan, three options with costs, as
  a comment, and moves it to Reviewed. You pick an option and move it to Approved; entering Approved hands the
  assistant an instruction (automations, planned) to draft the quotes request and set reminders.
- You jot down a blog post idea; the AI writes an outline for review; once you approve it, it drafts the post.

**3. Just your tasks.**
`To do → Doing → Done`
- Chores, a reading list, a packing list. No AI needed; you can still ask an assistant "what's left on the shopping
  board?" or have it add things for you.

The boards stay dumb in all three: Ema keeps the cards, the rules and the history, and the judgement (what to
propose, what a review says, when something is finished) comes from the assistants and from you.

## Using it

Everything happens on one screen per board. The demo (`npm run demo`) seeds three boards to try it on: Films & TV,
Tasks, and Monitoring findings.

### Boards

- **Switch boards** with the board title at the top left: it's a dropdown listing every board with its card count,
  plus **New board** and **Archived boards**.
- **New board** asks for a name, a one-line purpose, the columns and (optionally) rows, one per line. A last column
  called Done is marked as done. Fields and rules come later in Settings.
- A board's **purpose** shows next to its title. **Rules for clients** opens the rules an AI client reads before it
  adds or changes cards.
- **Light / dark** at the top right switches the theme (remembered per browser).

![A findings board in the dark theme: Warnings, Info and Recommendations rows, each repeating the column titles](docs/screenshots/findings-dark.png)

**Rows** split a board into bands (here Warnings, Info, Recommendations). Each row repeats the column titles with
that row's counts, so a tall board stays readable. Columns marked as **done** (Resolved, Won't fix) are shown muted.

### Cards

- **Add a card** with the **+** by a column's title (adds at the top) or **Add a card** at the bottom of the first
  row: type a title, Enter. It lands in that column and row.
- **Move a card** by dragging it to another column or row, or within a column to reorder. On a phone (or without a
  mouse), use the Column and Row pickers in the card panel.
- **Filter** (top right) narrows the cards on screen by text. A column shows 25 cards at a time; **Show more** loads
  the next 25.
- **Open a card** by clicking it: a panel slides in from the right.

![The card panel for a watched film: column picker, fields, description, a comment, Save and Archive](docs/screenshots/card.png)

In the panel you can edit the title, column and row, every field, the description (Markdown) and the **external id**
(a client's own key, used to update one card instead of adding a duplicate). Changes stay local until **Save**;
**Undo changes** puts them back. If someone (or an AI client) changed the card since you opened it, Save is refused
with a **Reload it** banner, so nothing is overwritten silently. **Comments** post straight away and show who wrote them.
The panel also lists the card's activity. Esc closes it (asking first if you have unsaved changes).

**Archive** hides a card from the board without deleting it. The board's **Archive** page lists archived cards (with
a search), restores them, and can tidy up: archive every card in a column that hasn't changed for N days. The bin
icon deletes a card for good, after a confirm.

### Setting up a board

**Settings** (top right of a board) holds the whole setup:

![Board settings: name, purpose and rules, then the columns with their done flags](docs/screenshots/settings.png)

- **Board:** name, purpose, rules and **card size**. The purpose and rules are what an AI client reads first. Card
  size is small (compact), medium (a bigger picture, wider columns) or large (the picture across the top of each card:
  a poster wall for a films board), the same for everyone.
- **Columns:** rename, reorder, add, remove, and mark the finishing ones as **done**. Removing a column that holds
  cards asks where to move them.
- **Rows:** optional. The first row you add takes the cards already on the board. Removing a row that holds cards
  asks where to move them; removing the last row puts them back on a board without rows.
- **Fields:** what a card holds besides its title and description: text, long text, number, date, select,
  multi-select, link, image, checkbox or checklist. **On card** shows a field on the card face, **Required** makes it mandatory.
  An **image** field holds a picture's web address (say, a film poster): on the card face it's a thumbnail, sized by
  the board's card size; in the card panel a preview. Ema stores only the address; the browser loads the picture from it. A
  **checklist** is a list of items to tick: done/total on the card face; in the card panel a tick saves straight away.
  **Colour** on a select or multi-select field tints each option's chip on the card face with its own colour. A
  field's type can't change: **Retire** it (it keeps its values and can be brought back) and add a new one. Only a
  retired field can be deleted. Select options are edited as a comma-separated list; if a change drops options that
  cards hold, Ema asks for each one whether to rename it to one of the new options (the cards follow) or clear it.
- **History:** every setup change is a version. **Roll back to this** restores an earlier setup; columns and rows
  added since are removed if empty (kept if they hold cards), and fields added since are retired, so no card data is
  lost.
- **Export:** download the board as a JSON file, with its cards (archived ones too, with their comments) or
  the setup only. Columns, rows and fields are named rather than given as internal ids, and the file has its own
  `formatVersion`, so it stays readable across upgrades. Import comes later.
- **Archive or delete:** an archived board moves to **Archived boards** (restore it from there). Deleting a board
  asks you to type its name.

Every change, by hand or by a client, goes into the activity log with who made it.

## Connecting an AI assistant (MCP)

Ema serves MCP at `/mcp` (Streamable HTTP). MCP is the only interface for anything outside Ema; the REST API is the
web UI's own.

1. Open **Tokens** (top right) and make a token for the client: a name (it signs everything the client does in the
   activity log), an access level and the boards it may use.
2. Copy the token when it's shown: it is shown once (Ema keeps only a hash). The page also gives a ready `.mcp.json`.
3. Add it to the client. For a Claude Code project, in its `.mcp.json` (keep this file out of git):

```json
{
  "mcpServers": {
    "ema": {
      "type": "http",
      "url": "http://your-server:3000/mcp",
      "headers": { "Authorization": "Bearer ema_…" }
    }
  }
}
```

![The Tokens page: two tokens with their access and boards, and the form for a new one](docs/screenshots/tokens.png)

| Access | What the client can do |
|---|---|
| read | List boards; read a board's purpose, rules, columns, rows and fields; list and read cards; read the activity log; export a board |
| write | Also add, edit, move, comment on, archive, restore and delete cards |
| config | Also create, change and archive boards (including the card size), and change their columns, rows and fields (with history and rollback) |

A client sees only the boards its token allows (others answer "not found") and only the tools its access allows. Change
a token's access or boards, or revoke it, on the same page.

What a client should know (the server's instructions tell it too):

- **Read `get_board` first.** A board's purpose and rules say how it's meant to be used; the board is the instruction
  manual, nothing board-specific is built into the server.
- **Names work everywhere.** Boards, columns, rows and fields can be given by name; card fields are read and written by
  name, e.g. `{"Kind": "Film", "Year": 2024}`.
- **External ids stop duplicates.** Give each card your own key (`external_id`); creating a card with a key that's
  already on the board updates that card instead, so a job can re-send what it found.
- **Versions stop overwrites.** `update_card` needs the card's version as last read; if someone changed it since, the
  call is refused and the client reads it again.

Tools: `list_boards`, `get_board`, `list_cards`, `get_card`, `get_activity`, `export_board` (read); `create_card`, `update_card`,
`move_card`, `comment_card`, `archive_card`, `restore_card`, `delete_card` (write); `create_board`, `update_board`,
`archive_board`, `restore_board`, `add_column`, `update_column`, `remove_column`, `add_row`, `update_row`,
`remove_row`, `add_field`, `update_field`, `delete_field`, `get_board_history`, `rollback_board` (config).

## Run it

Needs Node 22 or later.

```sh
npm install
npm run demo     # seeds the example boards into demo-data/ and serves http://localhost:3000
npm start        # serves the database in ./data (or DATA_DIR)
npm test
```

Settings (environment): `PORT` (default 3000), `DATA_DIR` (default `./data`; `/data` in the image), `TZ`.

### Docker

Images are built by GitHub Actions on each version tag and published to GitHub Container Registry. Pin a version
(ideally with its digest); there is no `latest` tag.

```sh
docker run -d --name ema -p 3000:3000 -v ema-data:/data ghcr.io/ajyounguk/ema:0.7.0
```

Or build your own: `docker build -t ema .`

The database is one SQLite file in `/data`. The WAL is folded back into it when the container stops, so a copy of a
stopped container's `/data` is complete. `/health` returns `{"ok":true,"version":…}` and backs the image's
healthcheck.

There is no login for the web UI yet (board passwords come in a later milestone) and it serves plain HTTP, so run it
on a trusted network only. MCP clients need a token.

## Architecture

```mermaid
flowchart LR
  browser[Browser UI] -->|REST /api, private| core
  clients[AI assistants and scripts] -->|MCP /mcp, token| core
  core[Core: rules, validation, actor on every call] --> db[(SQLite)]
  core --> log[Activity log]
  core --> auto[Automations: webhook, instruction, planned]
  core --> sse[Live updates, planned] --> browser
```

One container serves the web UI, the REST API (private to the UI) and the MCP server. Both front doors are
thin adapters over one core, and every core call names its actor (`ui` or an MCP token's name), which ends up in the
activity log.

## Data model

```mermaid
erDiagram
  user ||--o{ board : owns
  user ||--o{ board_member : "is shared"
  board ||--o{ board_member : "shared with"
  user ||--o{ token : owns
  board ||--|{ board_column : "has (1+)"
  board ||--o{ board_row : "has (0+)"
  board ||--o{ field : "defines"
  board ||--o{ card : holds
  board ||--o{ board_config : "setup versions"
  board_column ||--o{ card : "is in"
  board_row |o--o{ card : "is in"
  card ||--o{ comment : has

  board {
    text name
    text purpose
    text rules
    int owner_id
    time archived_at
  }
  board_column {
    text name
    int position
    bool done
  }
  board_row {
    text name
    int position
  }
  field {
    text name
    text type
    bool required
    json options
    bool on_face
    time retired_at
  }
  card {
    text title
    text description
    json fields
    text external_id
    int version
    real position
    time archived_at
  }
  comment {
    text actor
    text body
    time created_at
  }
  board_config {
    int version
    json config
    text actor
  }
  token {
    text name
    text hash
    text access
    json boards
    time revoked_at
  }
  user {
    text name
    text login
    time disabled_at
  }
  board_member {
    int position
    int added_by
  }
  activity {
    text actor
    int board_id
    int card_id
    text action
    json detail
  }
```

- **A board is its own ticket type:** its columns (stages), optional rows (swimlanes) and fields. A card sits in one
  column and, on a board with rows, one row. Its field values are one JSON object keyed by field id, so renaming a
  field touches no cards; a field's type is fixed once created.
- **Field types:** text, long text (Markdown), number, date, select, multi-select, link, image (a picture's web
  address, shown as a thumbnail; Ema stores the address, never the file), checkbox and checklist (a list of
  `{text, done}` items).
- **Nothing is overwritten silently:** a card's `version` goes up on every change and a write from an older version
  is refused. Every setup change saves a `board_config` snapshot (for rollback); every change of any kind goes into
  `activity` with its actor. The activity log has no foreign keys, so it outlives what it describes, and ids are
  never reused.
- **Users:** every board and token belongs to a user. Logins and sharing (`board_member`) aren't built yet, so there is
  one default user.
- **Export** (Settings, or `export_board` over MCP) is the portable form: names instead of ids, its own
  `formatVersion`, independent of this schema.

## Layout

| Path | What |
|---|---|
| `src/core.js` | Every rule: validation, activity logging, config snapshots, tokens. Takes the actor first on every call |
| `src/db.js` | Opens the database and applies `migrations/NNN-name.sql` in order; refuses a database from a newer version |
| `src/app.js` | Express: `/health`, `/mcp`, the private `/api`, static files |
| `src/mcp.js` | The MCP server: token check, board scope, tools per access level, names instead of internal ids |
| `public/js/` | `app.js` (routes, board view, drag and drop), `card.js` (card panel), `pages.js` (settings, archive), `tokens.js` (MCP tokens) |
| `scripts/demo-seed.js` | Made-up example boards for `npm run demo` |
| `migrations/` | Numbered SQL migrations. Never edit one that has shipped; add the next number |
| `public/` | The web UI: plain HTML/JS/CSS, ES modules, no build step |
| `docs/` | Spec, backlog, changelogs; `screenshots/` for this README (made-up demo data) |

## Licence

MIT
