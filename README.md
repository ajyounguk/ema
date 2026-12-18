# Ema

A self-hosted kanban board for any kind of ticket, with a built-in MCP server so an AI assistant can read and work
the boards. Each board is configured for what it holds: columns, rows (swimlanes), fields, its purpose and rules,
and simple automations (webhooks, instructions for the assistant). The boards stay dumb: the intelligence comes
from outside, over MCP.

The name: an *ema* (絵馬) is a small wooden plaque people write a wish on and hang on a board at a shrine.

**Status:** v0.2.0, early build. The board app works by hand: boards with columns, rows and fields, cards with drag
and drop, a card panel, comments, an archive, settings with a history you can roll back. The MCP server comes next.
Spec: [docs/design.md](docs/design.md). Plan and open items: [docs/backlog.md](docs/backlog.md).

![A films board: five columns from Suggested to Not for us, cards showing kind, year, where to watch and rating](docs/screenshots/board.png)

## Architecture

```mermaid
flowchart LR
  browser[Browser UI] -->|REST /api, private| core
  clients[AI assistants and scripts] -->|MCP /mcp, token| core
  core[Core: rules, validation, actor on every call] --> db[(SQLite)]
  core --> log[Activity log]
  core --> auto[Automations: webhook, instruction]
  core --> sse[Live updates] --> browser
```

One container serves the web UI, the REST API (private to the UI) and the MCP server (planned). Both front doors are
thin adapters over one core, and every core call names its actor (`ui` or an MCP token's name), which ends up in the
activity log.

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

- **Board:** name, purpose and rules. The purpose and rules are what an AI client reads first.
- **Columns:** rename, reorder, add, remove, and mark the finishing ones as **done**. Removing a column that holds
  cards asks where to move them.
- **Rows:** optional. The first row you add takes the cards already on the board. Removing a row that holds cards
  asks where to move them; removing the last row puts them back on a board without rows.
- **Fields:** what a card holds besides its title and description: text, long text, number, date, select,
  multi-select, URL or checkbox. **On card** shows a field on the card face, **Required** makes it mandatory. A
  field's type can't change: **Retire** it (it keeps its values and can be brought back) and add a new one. Only a
  retired field can be deleted.
- **History:** every setup change is a version. **Roll back to this** restores an earlier setup; columns and rows
  added since are removed if empty (kept if they hold cards), and fields added since are retired, so no card data is
  lost.
- **Archive or delete:** an archived board moves to **Archived boards** (restore it from there). Deleting a board
  asks you to type its name.

Every change, by hand or by a client, goes into the activity log with who made it.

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
docker run -d --name ema -p 3000:3000 -v ema-data:/data ghcr.io/ajyounguk/ema:0.2.0
```

Or build your own: `docker build -t ema .`

The database is one SQLite file in `/data`. The WAL is folded back into it when the container stops, so a copy of a
stopped container's `/data` is complete. `/health` returns `{"ok":true,"version":…}` and backs the image's
healthcheck.

There is no login yet (passwords come in a later milestone), so run it on a trusted network only.

## Layout

| Path | What |
|---|---|
| `src/core.js` | Every rule: validation, activity logging, config snapshots. Takes the actor first on every call |
| `src/db.js` | Opens the database and applies `migrations/NNN-name.sql` in order; refuses a database from a newer version |
| `src/app.js` | Express: `/health`, the private `/api`, static files |
| `public/js/` | `app.js` (routes, board view, drag and drop), `card.js` (card panel), `pages.js` (settings, archive) |
| `scripts/demo-seed.js` | Made-up example boards for `npm run demo` |
| `migrations/` | Numbered SQL migrations. Never edit one that has shipped; add the next number |
| `public/` | The web UI: plain HTML/JS/CSS, ES modules, no build step |
| `docs/` | Spec, backlog, changelogs; `screenshots/` for this README (made-up demo data) |

## Licence

MIT
