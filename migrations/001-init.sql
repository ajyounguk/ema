-- 001-init: boards and their setup, cards, comments, the activity log.
-- Never edit a migration once it has shipped in a release: add the next numbered file instead.
-- Times are ISO 8601 UTC strings written by the core.

CREATE TABLE board (
  id          INTEGER PRIMARY KEY,
  name        TEXT NOT NULL,
  purpose     TEXT NOT NULL DEFAULT '',  -- one or two lines: what the board is for
  rules       TEXT NOT NULL DEFAULT '',  -- free text: how clients should use it
  position    INTEGER NOT NULL DEFAULT 0,
  archived_at TEXT,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

-- Columns are the stages (To do → Doing → Done). At least one per board (enforced by the core).
CREATE TABLE board_column (
  id       INTEGER PRIMARY KEY,
  board_id INTEGER NOT NULL REFERENCES board(id) ON DELETE CASCADE,
  name     TEXT NOT NULL,
  position INTEGER NOT NULL,
  done     INTEGER NOT NULL DEFAULT 0 -- a finishing column (Done, Watched, Won't fix): shown muted
);
CREATE INDEX board_column_board ON board_column(board_id, position);

-- Rows (swimlanes) are optional: a board without rows is a plain kanban.
CREATE TABLE board_row (
  id       INTEGER PRIMARY KEY,
  board_id INTEGER NOT NULL REFERENCES board(id) ON DELETE CASCADE,
  name     TEXT NOT NULL,
  position INTEGER NOT NULL
);
CREATE INDEX board_row_board ON board_row(board_id, position);

-- The board's ticket type. The id is stable (renames are free); the type is fixed once created.
CREATE TABLE field (
  id         INTEGER PRIMARY KEY,
  board_id   INTEGER NOT NULL REFERENCES board(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  type       TEXT NOT NULL CHECK (type IN ('text', 'longtext', 'number', 'date', 'select', 'multiselect', 'url', 'checkbox')),
  required   INTEGER NOT NULL DEFAULT 0,
  options    TEXT,                       -- JSON array, select and multiselect only
  on_face    INTEGER NOT NULL DEFAULT 0, -- shown on the card face, not only in the detail
  position   INTEGER NOT NULL,
  retired_at TEXT                        -- retired: hidden, values kept, can be brought back
);
CREATE INDEX field_board ON field(board_id, position);

CREATE TABLE card (
  id          INTEGER PRIMARY KEY,
  board_id    INTEGER NOT NULL REFERENCES board(id) ON DELETE CASCADE,
  column_id   INTEGER NOT NULL REFERENCES board_column(id),
  row_id      INTEGER REFERENCES board_row(id),
  position    REAL NOT NULL,              -- order in its cell, lowest first; new cards go to the top
  title       TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',   -- Markdown
  fields      TEXT NOT NULL DEFAULT '{}', -- JSON object: field id → value
  external_id TEXT,                       -- a client's own key, unique per board
  version     INTEGER NOT NULL DEFAULT 1, -- goes up on every change; stale writes are refused
  archived_at TEXT,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
CREATE UNIQUE INDEX card_external_id ON card(board_id, external_id) WHERE external_id IS NOT NULL;
CREATE INDEX card_cell ON card(board_id, column_id, row_id, position);

CREATE TABLE comment (
  id         INTEGER PRIMARY KEY,
  card_id    INTEGER NOT NULL REFERENCES card(id) ON DELETE CASCADE,
  actor      TEXT NOT NULL,
  body       TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX comment_card ON comment(card_id, created_at);

-- Every board config change keeps a snapshot, so a change can be rolled back.
CREATE TABLE board_config (
  board_id INTEGER NOT NULL REFERENCES board(id) ON DELETE CASCADE,
  version  INTEGER NOT NULL,
  config   TEXT NOT NULL, -- JSON: name, purpose, rules, columns, rows, fields
  actor    TEXT NOT NULL,
  at       TEXT NOT NULL,
  PRIMARY KEY (board_id, version)
);

-- Every change, with who made it: "ui" or an MCP token's name. No foreign keys: the log outlives deleted boards.
CREATE TABLE activity (
  id       INTEGER PRIMARY KEY,
  at       TEXT NOT NULL,
  actor    TEXT NOT NULL,
  board_id INTEGER,
  card_id  INTEGER,
  action   TEXT NOT NULL, -- e.g. board.created, card.moved
  detail   TEXT           -- JSON
);
CREATE INDEX activity_board_at ON activity(board_id, at);
CREATE INDEX activity_at ON activity(at);
