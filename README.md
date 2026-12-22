# Ema

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/logo-dark.svg">
  <img src="docs/logo.svg" alt="Ema: a smiling wooden plaque beside the name" width="260">
</picture>

A self-hosted kanban board for any kind of ticket, with a built-in MCP server so an AI assistant can read and work
the boards. Each board is set up for what it holds (its stages, lanes, fields, purpose and rules), and the assistant
reads that setup to know how to use it. The boards stay dumb: the judgement comes from outside, over MCP.

The name: an *ema* (絵馬) is a small wooden plaque people write a wish on and hang on a board at a shrine.

> **Alpha (v0.10.1).** Features and the MCP tools can still change. Since 0.8 the data model is stable: upgrades keep
> your boards. Keep backups anyway.

![A trip planning board: lanes for three trips, stages from Ideas to Skipped, picture cards with type, date and cost](docs/screenshots/board.png)

## Features

- **Boards set up per use:** stages, lanes, and fields (text, number, date, select, image, checklist and
  more), with coloured chips and a board-wide card size.
- **Cards:** drag and drop, a card panel with Markdown descriptions and comments, an archive, and no silent
  overwrites.
- **An activity log:** every change to a board or a card, with who made it.
- **MCP server** with named, scoped tokens: each assistant sees only its boards and only the tools its access allows.
- **Export** a board to JSON, with or without its cards.
- **App login and optional board passwords.**
- **One container, one SQLite file**, no build step.

**Planned:** automations (a webhook or an instruction for the assistant when a card enters a stage), live updates,
import, more users and sharing.

**Why not another kanban app?** Most boards treat an AI assistant as an afterthought. In Ema the assistant is a
first-class MCP client: each board carries its own instructions for it, cards take the MCP client's own keys so a scheduled
job can re-send what it found without duplicates, and everything it does is signed and logged.

## What it's for

A board is a shared to-do list between you and your AI assistants. The stages are the hand-offs: who acts next, and
what they're allowed to do, is written in the board's rules, and the activity log shows who did what. Three common
shapes:

**1. The AI finds work, you approve it, the AI does it.**
`Proposed → Approved → Done` (plus `Rejected`)
- A scheduled agent checks your projects for outdated dependencies and files one card per finding. You drag the ones
  you agree with to Approved. The next run picks those up, makes the change and moves the card to Done with a comment
  saying what it did.
- An assistant drafts ideas for a trip after a chat about what you like. You move the ones you fancy to Planned and
  the rest to Skipped; next time it can see what you picked and what you passed on.

**2. You create the task, the AI reviews it, you approve the outcome, the AI carries it out.**
`New → Reviewed → Approved → Done`
- You add "Replace the garden fence". An assistant reviews it (questions, a rough plan, three options with costs) as a
  comment, and moves it to Reviewed. You pick an option and move it to Approved, and the assistant drafts the quotes
  request.
- You jot down a blog post idea; the AI writes an outline for review; once you approve it, it drafts the post.

**3. Just your tasks.**
`To do → Doing → Done`
- Chores, a reading list, a packing list. No AI needed, but you can still ask an assistant "what's left on the
  shopping board?" or have it add things for you.

The boards stay dumb in all three: Ema keeps the cards, the rules and the history, and the judgement (what to
propose, what a review says, when something is finished) comes from the assistants and from you.

## Quick start

Needs Node 22 or later.

```sh
npm install
npm run demo     # made-up example boards, served at http://localhost:3000
```

Log in as `demo` / `password`. The demo has five boards: Trip planning, Issues: web app, Tasks, Monitoring findings, and Presents
(a locked board: its password is also `password`).

**Stages and lanes** are the two directions of a board. Stages (columns) are a card's state: moving a card to the
next stage is a step in its life. Lanes (bands) are a group or kind a card mostly keeps, such as the trip a booking belongs to; a board with one lane
is a plain kanban.
Rule of thumb: if a card changes it often, it's a stage; if rarely, a lane; if it's just a label, a select field.

The full guide to the UI (boards, cards, settings, fields, passwords) is in **[docs/guide.md](docs/guide.md)**.

## Install

### Docker

Images are built by GitHub Actions on each version tag and published to GitHub Container Registry. Pin a version,
ideally with its digest; there is no `latest` tag.

```sh
docker run -d --name ema -p 3000:3000 -v ema-data:/data ghcr.io/ajyounguk/ema:0.9.1
```

Or with Compose:

```yaml
services:
  ema:
    image: ghcr.io/ajyounguk/ema:0.9.1
    ports:
      - "3000:3000"
    volumes:
      - ema-data:/data
    environment:
      TZ: UTC          # your time zone
    restart: unless-stopped
volumes:
  ema-data:
```

Or build your own: `docker build -t ema .`

The first visit sets up the login. Read [Security](#security) before exposing it beyond your own network.

### Without Docker

```sh
npm install
npm start        # serves the database in ./data (or DATA_DIR)
```

Settings (environment): `PORT` (default 3000), `DATA_DIR` (default `./data`; `/data` in the image), `TZ`.

### Backups and upgrades

- **Backups:** the database is one SQLite file in `/data`. The WAL is folded back into it when the container stops, so
  a copy of a stopped container's `/data` is complete.
- **Upgrades:** back up `/data`, then pull the new pinned tag. Migrations run on start, and an upgrade keeps every
  board and card. A database from before 0.8.0 has to be opened by 0.8.0 first. Ema refuses a database from a newer
  version.
- **Health:** `/health` returns `{"ok":true,"version":…}` and backs the image's healthcheck.

## Security

The login keeps people out of the web UI; it is not hard security.

- **Plain HTTP:** anyone who can capture traffic on your network or VPN sees passwords and data. Run it on a trusted
  network, or behind an HTTPS reverse proxy if that matters.
- **No encryption at rest:** whoever can read the database file or a backup sees every board. Passwords are stored as
  scrypt hashes.
- **MCP tokens bypass the login and board passwords** (like an API key): a token for a locked board reads it. Scope
  each token to the boards it needs.
- **One login for now**; more users and sharing come later.
- **Wrong guesses are slowed down:** five wrong in 15 minutes pause that login, or that board, for 5 minutes.

## Connecting an AI assistant (MCP)

Ema serves MCP at `/mcp` (Streamable HTTP). MCP is the only interface for anything outside Ema; the REST API is the
web UI's own.

1. Open **Settings** (the cog, top right) → **Access tokens** and make a token for the MCP client. Give it
   a name (it signs everything the MCP client does in the activity log), an access level, and the boards it may use.
2. Copy the token when it's shown: it is shown once, and Ema keeps only a hash. The page also gives a ready
   `.mcp.json`.
3. Add it to the MCP client. For a Claude Code project, in its `.mcp.json` (keep this file out of git):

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

![The access tokens in the settings: two tokens with their access and boards, and the form for a new one](docs/screenshots/tokens.png)

An MCP client sees only the boards its token allows (others answer "not found") and only the tools its access allows.
Change a token's access or boards, or revoke it, on the same page.

| Access | What the MCP client can do | Tools |
|---|---|---|
| read | List boards; read a board's purpose, rules, stages, lanes and fields; list and read cards; read the activity log; export a board | `list_boards`, `get_board`, `list_cards`, `get_card`, `get_activity`, `export_board` |
| write | Also add, edit, move, comment on, archive, restore and delete cards | `create_card`, `update_card`, `move_card`, `comment_card`, `archive_card`, `restore_card`, `delete_card` |
| config | Also create, change and archive boards, and change their stages, lanes and fields | `create_board`, `update_board`, `archive_board`, `restore_board`, `add_stage`, `update_stage`, `remove_stage`, `add_lane`, `update_lane`, `remove_lane`, `add_field`, `update_field`, `delete_field` |

### An example

A CI job asks Claude to file a failing test. With a write token for the issues board, Claude:

1. calls `get_board` on "Issues: web app" and reads its rules ("external id = the issue key, re-send to update…")
   and its fields;
2. calls `create_card` with the title, the fields by name, and the issue key as the external id:

```json
{
  "board": "Issues: web app",
  "title": "Checkout fails when the basket has more than 50 items",
  "stage": "Backlog",
  "lane": "Expedite",
  "fields": { "Priority": "P1", "Kind": ["bug"], "Component": "Billing" },
  "external_id": "WEB-231"
}
```

The card appears on the board signed with the token's name. When the next run fails the same way, Claude sends the
same external id and Ema updates that card instead of adding a second one.

### What an MCP client should know

The server's instructions tell the MCP client this too.

- **Read `get_board` first.** A board's purpose and rules say how it's meant to be used. The board is the instruction
  manual: nothing board-specific is built into the server.
- **Names work everywhere.** Boards, stages, lanes and fields can be given by name, and card fields are read and
  written by name, e.g. `{"Priority": "P1", "Estimate": 3}`.
- **External ids stop duplicates.** Give each card your own key (`external_id`), one you can work out again, such as
  an issue key or a finding id, rather than a random one. Creating a card with a key that's already on the board updates
  that card instead, so a job can re-send what it found. An archived card stays archived when its key is re-sent (the
  reply says so); call `restore_card` to bring it back. Cards made by hand have no key: matching those (say, by title)
  is the MCP client's job.
- **Versions stop overwrites.** `update_card` needs the card's version as last read. If someone changed it since, the
  call is refused and the MCP client reads it again.

## Architecture

```mermaid
flowchart LR
  browser[Browser UI] -->|REST /api, private, login| core
  clients[MCP clients: AI assistants and scripts] -->|MCP /mcp, token| core
  core[Core: rules, validation, actor on every call] --> db[(SQLite)]
  core --> log[Activity log]
  core --> auto[Automations: webhook, instruction, planned]
  core --> sse[Live updates, planned] --> browser
```

One container serves the web UI, the REST API (private to the UI) and the MCP server. Both front doors are thin
adapters over one core. Every core call names its actor (the client, `ui` or an MCP token's name, and the user), and
that ends up in the activity log. The REST API checks the login session and board unlocks; MCP checks the token.

## Development

```sh
npm install
npm run demo     # seeds demo-data/ and serves it
npm run dev      # restarts on changes (serves ./data)
npm test
npx playwright install chromium   # once: the browser for the browser tests
npm run test:e2e      # browser tests (add -- --headed to watch, -- -g lane for some of them)
npm run screenshots   # retakes docs/screenshots/ from the demo data (needs Edge, Chrome or Chromium)
```

Spec: [docs/design.md](docs/design.md). Plan and open items: [docs/backlog.md](docs/backlog.md). Changes:
[docs/changelogs/](docs/changelogs/).

### Layout

| Path | What |
|---|---|
| `src/core.js` | The core, where every rule lives. Puts together the parts in `src/core/`. Calls made for a client take the actor first |
| `src/core/` | Shared: `rules.js` (errors, limits), `checks.js` (input checks), `secrets.js` (hashing), `context.js` (statements, transactions, activity log). Parts: `boards.js`, `stages-lanes.js`, `fields.js`, `cards.js`, `export.js`, `auth.js` (tokens, login, board passwords), `activity.js`. The parts never import each other |
| `src/guard.js` | In-memory wrong-guess throttle and board unlocks (per login session) |
| `src/db.js` | Opens the database and applies the migrations in order from the baseline; refuses a database from a newer version, or from before 0.8.0 |
| `src/app.js` | Express: `/health`, `/mcp`, the private `/api` (login, board locks), static files |
| `src/mcp.js` | The MCP server: token check, board scope, tools per access level, names instead of internal ids |
| `public/` | The web UI: plain HTML/JS/CSS, ES modules, no build step |
| `public/js/` | `app.js` (entry point: which page to show), `board.js` (board view), `drag.js` (drag and drop), `face.js` (a card's look, colours), `card.js` (card panel), `auth.js` (login, unlock), `settings/` (`index.js`: the list of pages and the one that's open; a module per page; `parts.js`: what they share), `frame.js` (top bar, board switcher). Shared: `nav.js` (addresses), `state.js`, `util.js`. Imports go one way: a module never imports one that uses it |
| `bin/` | Admin scripts run on the server: `reset-login.js`, `clear-board-password.js` |
| `scripts/` | `demo-seed.js`: made-up example boards for `npm run demo`; `screenshots.js`: retakes the docs' screenshots |
| `test/` | Tests of the core, the REST API and MCP (`npm test`) |
| `e2e/` | Browser tests (Playwright, `npm run test:e2e`): journeys through the UI, each on its own server with a fresh copy of the demo boards |
| `migrations/` | `009-baseline.sql` (the whole schema as of 0.8.0; earlier migrations are in the git history up to v0.8.0), then numbered changes. Never edit one that has shipped; add the next number |
| `docs/` | The user guide, spec, backlog and changelogs; `screenshots/` (made-up demo data) |

### Data model

- **A board is its own ticket type:** its stages, lanes and fields. A card sits in one stage and one lane. Its field
  values are one JSON object keyed by field id, so renaming a field touches no cards.
  A field's type is fixed once created.
- **Nothing is overwritten silently:** a card's `version` goes up on every change, and a write from an older version
  is refused. Every change of any kind goes into
  `activity` with its actor (client and user). The activity log has no foreign keys, so it outlives what it
  describes, and ids are never reused.
- **Users:** every board and token belongs to a user. There is one user, with the app login; more users and sharing
  (`board_member`) aren't built yet. A login session is stored as a hash of its cookie, never the cookie itself.
- **Export** (Settings, or `export_board` over MCP) is the portable form: names instead of ids, its own
  `formatVersion`, independent of this schema.

<details>
<summary>Entity diagram</summary>

```mermaid
erDiagram
  user ||--o{ board : owns
  user ||--o{ board_member : "is shared"
  board ||--o{ board_member : "shared with"
  user ||--o{ token : owns
  user ||--o{ session : "logged in"
  board ||--|{ stage : "has (1+)"
  board ||--o{ lane : "has (0+)"
  board ||--o{ field : "defines"
  board ||--o{ card : holds
  board ||--o{ board_config : "old setup versions, unused since 0.12"
  stage ||--o{ card : "is in"
  lane ||--o{ card : "is in"
  card ||--o{ comment : has

  board {
    text name
    text purpose
    text rules
    text card_size
    text password_hash
    int owner_id
    time archived_at
  }
  stage {
    text name
    int position
    bool done
  }
  lane {
    text name
    int position
  }
  field {
    text name
    text type
    bool required
    json options
    bool on_face
    text colour_mode
    int field_colour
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
    int user_id
    text body
    time created_at
  }
  board_config {
    int version
    json config
    text actor
    int user_id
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
    text password_hash
    time disabled_at
  }
  session {
    text hash
    time last_seen_at
    time expires_at
  }
  board_member {
    int position
    int added_by
  }
  activity {
    text actor
    int user_id
    int board_id
    int card_id
    text action
    json detail
  }
```

</details>

## Licence

MIT
