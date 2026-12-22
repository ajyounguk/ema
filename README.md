# Ema

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/logo-dark.svg">
  <img src="docs/logo.svg" alt="Ema: a smiling wooden plaque beside the name" width="260">
</picture>

A simple kanban board you set up your way, for anything you want to keep track of. It runs on your own machine or
server, and your data stays in one file there.

**[User guide](docs/guide.md)** · **[Try it](#try-it)** · **[Install](#install)** ·
**[Connect an AI assistant](docs/mcp.md)** · **[Changelog](docs/changelogs/)**

![A trip planning board: lanes for three trips, stages from Ideas to Skipped, picture cards with type, date and cost](docs/screenshots/board.png)

Ema is complete on its own, with no AI needed. If you do use an AI assistant, it can work the same boards with you:
[an optional extra](#an-optional-extra-your-ai-assistant-on-the-board), built in.

> **Alpha.** Features can still change. Since 0.8 the data model is stable: upgrades keep your boards. Keep backups
> anyway.

## What you can use it for

Every board gets its own stages, lanes and fields, so each one fits what it holds:

| Board | Stages | Lanes | Fields |
|---|---|---|---|
| Trip planning | Ideas → Planned → Booked → Done | One per trip | Photo, date, cost, packing list |
| Jobs around the house | To do → This week → Doing → Done | Just one | Area, due date, effort, steps |
| Issues for an app | Backlog → In progress → In review → Done | Expedite, and the rest | Priority, kind, estimate |
| Presents, behind a password | Ideas → Bought → Wrapped | One per person | Price, shop link |

**Stages** (columns) are how far along a card is. **Lanes** (bands across the board) group cards that belong together.
With a single lane, it's a plain kanban board. More in the guide: [Stages and lanes](docs/guide.md#stages-and-lanes).

## Features

- **Set up each board in the browser:** stages with colours, lanes, and [fields](docs/guide.md#fields): text, number,
  date, select, link, image, checkbox and checklist.
- **Cards that show what matters:** pick which fields appear on the card, with coloured chips, pictures and three card
  sizes, or switch to a one-line list.
- **Drag and drop**, Markdown descriptions, comments, a filter and an archive.
- **No lost edits:** if a card changed while you had it open, Ema tells you instead of overwriting it.
- **A history** of every change, with who made it.
- **A login**, and an optional password per board.
- **Export** a board to JSON, with or without its cards.
- **Light and dark** themes.
- **Easy to run:** one container and one SQLite file.

The **[user guide](docs/guide.md)** covers all of it, with pictures.

**Planned:** automations (such as calling a webhook when a card enters a stage), live updates, import, more users and
sharing. For now there is one login, and moving a card on a phone uses the pickers in the card rather than dragging.

## An optional extra: your AI assistant on the board

Ema has a built-in [MCP](https://modelcontextprotocol.io) server, so an AI assistant or a script can add and work cards
on the boards you allow. The board becomes the place where you see what it suggests, and decide:

```mermaid
flowchart LR
  add["<b>Assistant adds cards</b><br>ideas, findings, tasks"] --> review["<b>You review them</b><br>on the board"]
  review -->|yes| work["<b>You or the assistant</b><br>do the work"]
  review -->|no| skip["Skipped"]
  work --> done["Done"]
```

For example:

- **Trip ideas:** the assistant adds a few after a chat about what you like. You move the ones you fancy to Planned and
  the rest to Skipped. Next time it can see what you picked.
- **Checks on your projects:** a scheduled job files a card for each outdated dependency. You approve some; the next
  run updates those, comments on what it did and moves the cards to Done.
- **The other way round:** you add "Replace the garden fence", and the assistant comments with questions, options and a
  rough plan for you to choose from.

You stay in control:

- **You choose what it can reach.** Each assistant has its own token, limited to the boards you pick, and to reading,
  working cards or changing the setup too.
- **You write the rules.** Each board can carry instructions that the assistant reads before it touches anything.
  They're guidance; the token is what sets the limits.
- **You can see what it did.** Every change is in the history under the token's name.

Ema has no AI inside: it doesn't call a model or send your cards anywhere. An assistant you connect does read the boards
you allow it.

**[Connect an AI assistant](docs/mcp.md)** has the setup, the tools and an example.

## Try it

Needs Node 22 or later. In a copy of this repository:

```sh
npm install
npm run demo     # made-up example boards, served at http://localhost:3000
```

Log in as `demo` / `password`. There are five boards to play with; the locked one, Presents, opens with `password` too.
The [user guide](docs/guide.md) uses the same boards, so you can follow along.

## Install

### Docker

Images are built by GitHub Actions on each version tag and published to GitHub Container Registry. Pin a version,
ideally with its digest; there is no `latest` tag.

```sh
docker run -d --name ema -p 3000:3000 -v ema-data:/data ghcr.io/ajyounguk/ema:0.12.1
```

Or with Compose:

```yaml
services:
  ema:
    image: ghcr.io/ajyounguk/ema:0.12.1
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

Then open `http://localhost:3000`: the first visit sets up your login, and the
[user guide](docs/guide.md#boards) takes it from there. Read [Security](#security) before exposing it beyond your own
network.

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
- **MCP tokens (if you make any) bypass the login and board passwords** (like an API key): a token for a locked
  board reads it. Scope each token to the boards it needs.
- **One login for now**; more users and sharing come later.
- **Wrong guesses are slowed down:** five wrong in 15 minutes pause that login, or that board, for 5 minutes.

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

[docs/development.md](docs/development.md) has the commands, code layout and data model. Also: the
[design](docs/design.md), the [backlog](docs/backlog.md) and the [changelog](docs/changelogs/).

## The name

An *ema* (絵馬) is a small wooden plaque people write a wish on and hang on a board at a shrine.

## Licence

MIT
