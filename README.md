# Ema

A self-hosted kanban board for any kind of ticket, with a built-in MCP server so an AI assistant can read and work
the boards. Each board is configured for what it holds: columns, rows (swimlanes), fields, its purpose and rules,
and simple automations (webhooks, instructions for the assistant). The boards stay dumb: the intelligence comes
from outside, over MCP.

The name: an *ema* (絵馬) is a small wooden plaque people write a wish on and hang on a board at a shrine.

**Status:** early build. The board app works by hand: boards with columns, rows and fields, cards with drag and drop,
a card panel, comments, an archive, settings with a history you can roll back. The MCP server comes next.
Spec: [docs/design.md](docs/design.md). Plan and open items: [docs/backlog.md](docs/backlog.md).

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

## Run it

Needs Node 22 or later.

```sh
npm install
npm run demo     # seeds a few example boards into demo-data/ and serves http://localhost:3000
npm start        # serves the database in ./data (or DATA_DIR)
npm test
```

Settings (environment): `PORT` (default 3000), `DATA_DIR` (default `./data`; `/data` in the image), `TZ`.

### Docker

```sh
docker build -t ema .
docker run -d -p 3000:3000 -v ema-data:/data ema
```

The database is one SQLite file in `/data`. The WAL is folded back into it when the container stops, so a copy of a
stopped container's `/data` is complete. `/health` returns `{"ok":true,"version":…}` and backs the image's
healthcheck.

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

## Licence

MIT
