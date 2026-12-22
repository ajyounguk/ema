# Ema

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/logo-dark.svg">
  <img src="docs/logo.svg" alt="Ema: a smiling wooden plaque beside the name" width="260">
</picture>

**See everything you're keeping track of at a glance: what's waiting, what's under way and what's done.**

Think of sticky notes on a wall. Each note is something to do, decide or remember, and you move it from "To do" to
"Doing" to "Done" as it progresses. Ema is that wall in your browser. The notes are **cards**, the wall is a **board**,
and one look tells you where everything stands. You may know the idea as a kanban board.

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/sketches/wall-light.svg">
  <img src="docs/sketches/wall-dark.svg" alt="Sticky notes on a wall under To do, Doing and Done. An arrow shows Paint the shed moving from Doing to Done">
</picture>

The best part is how far you can shape it. A holiday isn't a bug list, and neither is the pile of jobs
waiting around the house, so each gets a board that suits it. You choose the columns, how cards are grouped, what each
card holds and which details show on the front. It's all done in the browser, with no code or config files, and you
can change your mind as you go.

Using it is the easy part: add a card, fill in what matters, drag it along as things move on. Ema runs on your own
computer or server, so your boards stay with you. And if you use an AI assistant, you can let it add and update cards
too, through the built-in MCP server. That's entirely optional: Ema is complete without it.

The name comes from Japan: an *ema* (絵馬) is a small wooden plaque that people write a wish on and hang on a board at a
shrine.

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/screenshots/card-light.png">
  <img src="docs/screenshots/card.png" alt="A trip planning board with a lane for each trip and a colour for each stage. One card is open beside it: a steam train ride, with its photo, date, cost, packing list and notes">
</picture>

## What you can use it for

Anything that starts as an idea or a job and ends up finished. A few to get you thinking:

**Plan a trip.** Collect places to stay, things to see and somewhere good for dinner, each with a photo, a date and a
cost. Give every trip its own band across the board, and you can see what's booked, what's still an idea and what you
decided against.

**Stay on top of the house.** Keep the dripping tap, the car service and the half-painted shed in one place. Add due
dates, mark what's a quick job and what will take the weekend, and tick off the steps of the bigger ones.

**Run a project.** Track bugs, features and chores with priorities, estimates and links to the code. Give urgent work
its own lane so it never gets lost in the backlog, and keep the discussion in the comments on each card.

**Sort out presents.** Note ideas when you think of them, grouped by person, and see who you still have to buy for.
Put a password on that board and it stays a surprise.

**Keep an eye on things.** Let scripts or scheduled checks file what they find, such as a failed backup or a
certificate about to expire, and work through it like any other list.

Or a reading list, job applications, a house move, a garden through the year. If it has steps, it can be a board.

## Make it yours

Start with a name and a few columns, and add the rest when you need it.

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/sketches/board-light.svg">
  <img src="docs/sketches/board-dark.svg" alt="A trip planning board with its parts named: the board is the whole wall, a lane is a group of cards, a stage is a step on the way, and a card is one thing to track">
</picture>

- **Stages** are the columns a card moves through. Name them, colour them and drag them into order.
- **Lanes** group cards into bands across the board: one per trip, per person or per priority. Don't need them? Stick
  with one and you have a plain kanban board.
- **Fields** are the details a card holds: text, numbers, dates, pick lists, links, pictures, tick boxes and
  checklists. You decide which ones show on the front of the card.
- **The look** is yours too: coloured labels, small, medium or large cards, a compact list view, and light and dark
  themes.

A card holds whatever fields you give it:

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/sketches/card-light.svg">
  <img src="docs/sketches/card-dark.svg" alt="A card for a boat trip with its fields named: a picture, a title, a pick list, a date, a number and a checklist">
</picture>

You set all of it up in the settings:

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/screenshots/settings-light.png">
  <img src="docs/screenshots/settings.png" alt="The settings of the trip planning board: the pages on the left, and the Stages page with a name and a colour for each stage">
</picture>

The everyday things are there as well:

- **Room for detail:** formatted descriptions, comments and checklists on every card.
- **Find it quickly:** filter the cards as you type, or show just one lane.
- **Nothing lost by accident:** archive cards and bring them back, see who changed what, and get a warning instead of
  overwriting someone else's edit.
- **Private when it needs to be:** a login for the app, and an optional password on any board.
- **Your data, to take with you:** download any board as a file, with or without its cards.

The **[user guide](docs/guide.md)** walks through all of it, with pictures.

## Bring your AI assistant, if you like

Connect an assistant and the board becomes a place to work together. It can add ideas after a chat, file what a
scheduled check found, or comment on a job with questions and a plan. You see it all as cards, and you decide what
happens next.

```mermaid
flowchart LR
  add["<b>Assistant adds cards</b><br>ideas, findings, tasks"] --> review["<b>You review them</b><br>on the board"]
  review --> you["<b>You do it</b><br>and move the card"]
  review --> ai["<b>The assistant does it</b><br>and moves the card"]
  review -->|no thanks| skip["Skipped"]
  you --> done["Done"]
  ai --> done
```

- **You choose what it can reach:** only the boards you pick, and only reading, working with cards, or changing the
  setup too.
- **You tell it how to behave:** write a board's rules in plain words, and the assistant is told to read them first.
- **You can see what it did:** every change is in the history under its name.

Ema has no AI inside and doesn't call a model. An assistant you connect can read the boards you allow it, and nothing
else in Ema.

**[Connecting an AI assistant](docs/mcp.md)** takes you through it. It uses [MCP](https://modelcontextprotocol.io), a
standard way for AI assistants and scripts to use other tools.

## How it runs

Ema is a small web app that you host yourself, so there's no Ema account to sign up for and no subscription. You run it
on one computer, and use it from the web browser on that computer or on any other device on your network, phones
included. Everything you put in it is kept in a single file on the computer that runs it.

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/sketches/runs-light.svg">
  <img src="docs/sketches/runs-dark.svg" alt="One computer runs Ema and keeps your boards in one file. A laptop, a tablet and a phone on the same network open it in a web browser">
</picture>

If you connect an AI assistant, it works on the same boards. Ask it for ideas, say, and they turn up as cards for you to
look through. This part is [optional](#bring-your-ai-assistant-if-you-like).

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/sketches/ai-light.svg">
  <img src="docs/sketches/ai-dark.svg" alt="You ask an AI assistant for rainy day ideas. It adds a Museum card to the board in Ema over MCP, and you see it in your web browser and decide what happens next">
</picture>

The computer that runs Ema can be the one you're using now, if you only want your boards while it's on. To have them always there,
put Ema on something that stays on, such as a home server, a NAS that runs Docker or a small cloud machine (read
[Security](#security) first for that one).

There are two ways to start:

- **[Try the demo](#try-the-demo)** to look around, with example boards already filled in. It takes a few commands.
- **[Install it](#install)** when you want boards of your own, with Docker or without.

## Try the demo

The demo runs on your own computer, and is separate from any real boards you set up later. It needs two free tools:
[Git](https://git-scm.com), to download Ema, and [Node.js](https://nodejs.org) (version 22 or later), which runs it. Then,
in a terminal:

```sh
git clone https://github.com/ajyounguk/ema.git   # download Ema
cd ema
npm install                                      # fetch the parts it needs
npm run demo                                     # start it, with the example boards
```

Open <http://localhost:3000> in your browser and log in with:

- **Login name:** `demo`
- **Password:** `password`

There are five made-up boards to play with, including the trip above.

Move things around, change the settings, break something: it's only example data. Press Ctrl+C in the terminal to stop
it.

> **Ema is in alpha.** It works and it's in use, but features can still change. Since version 0.8, upgrades keep your
> boards; keep backups anyway. There's one login for now.
>
> **Planned:** sharing with other users, live updates, importing a board, and automations such as calling a webhook when
> a card reaches a stage.

## Install

For boards of your own. Docker is the easiest way to keep Ema running and up to date: it's one container, with one
folder to back up. If you don't use Docker, you can run it [with Node.js](#without-docker) instead.

### Docker

Images are built by GitHub Actions on each version tag and published to GitHub Container Registry. Pin a version,
ideally with its digest; there is no `latest` tag.

```sh
docker run -d --name ema -p 3000:3000 -v ema-data:/data ghcr.io/ajyounguk/ema:0.14.0
```

Or with Compose:

```yaml
services:
  ema:
    image: ghcr.io/ajyounguk/ema:0.14.0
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

With Git and Node.js 22 or later, in a [copy of this repository](#try-the-demo):

```sh
npm install
npm start        # serves the database in ./data (or DATA_DIR)
```

Settings (environment): `PORT` (default 3000), `DATA_DIR` (default `./data`; `/data` in the image), `TZ`.

### Backups and upgrades

- **Backups:** the database is one SQLite file in `/data`. The WAL is folded back into it when the container stops, so
  a copy of a stopped container's `/data` is complete.
- **Upgrades:** back up `/data`, then pull the new pinned tag. Migrations run on start, and an upgrade keeps every
  board and card. A database from before 0.13.0 has to be opened by 0.13.0 first. Ema refuses a database from a newer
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
  core --> log[History]
  core --> auto[Automations: webhook, instruction, planned]
  core --> sse[Live updates, planned] --> browser
```

One container serves the web UI, the REST API (private to the UI) and the MCP server. Both front doors are thin
adapters over one core. Every core call names its actor (the client, `ui` or an MCP token's name, and the user), and
that ends up in the history. The REST API checks the login session and board unlocks; MCP checks the token.

## More

- **[User guide](docs/guide.md):** everything you can do with boards, cards and settings.
- **[Connecting an AI assistant](docs/mcp.md):** setup, access levels, tools and an example.
- **[Changelog](docs/changelogs/):** what's new.
- **[Developing Ema](docs/development.md):** commands, code layout and data model, along with the
  [design](docs/design.md) and the [backlog](docs/backlog.md).

## Licence

MIT
