# Developing Ema

How the code is run, laid out and stored. The architecture diagram is in the [README](../README.md#architecture).

## Run and test

```sh
npm install
npm run demo     # seeds demo-data/ and serves it
npm run dev      # restarts on changes (serves ./data)
npm test
npx playwright install chromium   # once: the browser for the browser tests
npm run test:e2e      # browser tests (add -- --headed to watch, -- -g lane for some of them)
npm run screenshots   # retakes docs/screenshots/ from the demo data (needs Edge, Chrome or Chromium)
```

Spec: [design.md](design.md). Plan and open items: [backlog.md](backlog.md). Changes:
[changelogs/](changelogs/).

## Layout

| Path | What |
|---|---|
| `src/core.js` | The core, where every rule lives. Puts together the parts in `src/core/`. Calls made for a client take the actor first |
| `src/core/` | Shared: `rules.js` (errors, limits), `checks.js` (input checks), `secrets.js` (hashing), `context.js` (statements, transactions, history). Parts: `boards.js`, `stages-lanes.js`, `fields.js`, `cards.js`, `export.js`, `auth.js` (tokens, login, board passwords), `admin.js` (the admin check, what a restore needs), `history.js`, `live.js` (board revisions, and who is watching). `filter.js` finds cards by a field's value. The parts never import each other |
| `src/guard.js` | In-memory wrong-guess throttle and board unlocks (per login session) |
| `src/ema.js` | A running Ema: the database, core and app together, the daily backup, and swapping in a restored database while the server keeps listening |
| `src/backups.js` | The backup files: make, list, check, delete, take in an upload |
| `src/db.js` | Opens the database and applies the migrations it doesn't have yet; refuses a database from a newer version, or from before 0.14.0 |
| `src/app.js` | Express: `/health`, `/mcp`, the private `/api` (login, board locks), static files |
| `src/mcp.js` | The MCP server: token check, board scope, tools per access level, names instead of internal ids |
| `public/` | The web UI: plain HTML/JS/CSS, ES modules, no build step |
| `public/js/` | `app.js` (entry point: which page to show), `board.js` (board view), `live.js` (listens for changes to the board on screen), `drag.js` (drag and drop), `sort.js` (sorting a stage once), `face.js` (a card's look, colours), `card.js` (card panel), `auth.js` (login, unlock), `settings/` (`index.js`: the list of pages and the one that's open; a module per page; `parts.js`: what they share), `frame.js` (top bar, board switcher). Shared: `nav.js` (addresses), `state.js`, `util.js`. Imports go one way: a module never imports one that uses it |
| `bin/` | Admin scripts run on the server: `reset-login.js`, `clear-board-password.js` |
| `scripts/` | `demo-seed.js`: made-up example boards for `npm run demo`; `screenshots.js`: retakes the docs' screenshots, in the light theme; `sketches.js`: draws the README's sketches |
| `test/` | Tests of the core, the REST API, MCP and the demo seed (`npm test`) |
| `e2e/` | Browser tests (Playwright, `npm run test:e2e`): journeys through the UI, each on its own server with a fresh copy of the test boards (`boards.js`, picked for variety and separate from the demo) |
| `migrations/` | `013-baseline.sql` (the whole schema as of 0.14.0; earlier migrations are in the git history up to v0.15.0), then numbered changes from `014-`. Never edit one that has shipped; add the next number |
| `docs/` | The user guide, MCP guide, this page, spec, backlog and changelogs; `screenshots/` (made-up demo data) |

## Data model

- **A board is its own ticket type:** its stages, lanes and fields. A card sits in one stage and one lane. Its field
  values are one JSON object keyed by field id, so renaming a field touches no cards.
  A field's type is fixed once created.
- **Nothing is overwritten silently:** a card's `version` goes up on every change, and a write from an older version
  is refused. Every change of any kind goes into
  `history` with its actor (client and user). The history has no foreign keys, so it outlives what it
  describes, and ids are never reused.
- **Users:** every board and token belongs to a user. There is one user, with the app login; more users and sharing
  (`board_member`) aren't built yet. A login session is stored as a hash of its cookie, never the cookie itself.
- **Export** (every board from the settings, one with `export_board` over MCP) is the portable form: names instead of ids,
  its own `formatVersion`, independent of this schema.
- **A backup** is a copy of the database (`VACUUM INTO`), with a `backup_info` table saying when and by which version.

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
  board ||--|{ lane : "has (1+)"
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
    bool finished
    text card_size
    int cards_per_row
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
    json show_on
    text picture_size
    text colour_mode
    int field_colour
    time retired_at
  }
  card {
    text title
    text description
    json fields
    text client_card_id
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
  history {
    text actor
    int user_id
    int board_id
    int card_id
    text action
    json detail
  }
```

</details>
