-- 009-baseline: the whole schema as of Ema 0.8.0, in one file (20 Dec 2026). Migrations 001–009 were squashed into it;
-- they are in the git history up to v0.8.0. A new database runs this file only. A database that came up through the
-- old migrations is already at 009 and has the same schema. One from before 0.8.0 must be opened by 0.8.0 first.
-- Ids are never reused (AUTOINCREMENT) where something outside the row can point at them: the activity log and setup
-- snapshots keep ids after a delete.

CREATE TABLE user (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  name          TEXT NOT NULL,
  login         TEXT UNIQUE,  -- matched case-insensitively by the core
  password_hash TEXT,         -- scrypt$N$r$p$salt$hash; NULL until the login is set up
  created_at    TEXT NOT NULL,
  disabled_at   TEXT          -- a user is disabled, never deleted: the log and shares keep pointing at them
);
-- The default user: owns every board and token until there are more users.
INSERT INTO user (id, name, created_at) VALUES (1, 'Owner', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));

CREATE TABLE board (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  name          TEXT NOT NULL,
  purpose       TEXT NOT NULL DEFAULT '',
  rules         TEXT NOT NULL DEFAULT '',
  position      INTEGER NOT NULL DEFAULT 0, -- the owner's board order
  archived_at   TEXT,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL,
  owner_id      INTEGER NOT NULL DEFAULT 1 REFERENCES user(id),
  card_size     TEXT NOT NULL DEFAULT 'small' CHECK (card_size IN ('small', 'medium', 'large')),
  stage_label   TEXT NOT NULL DEFAULT '', -- the board's own word for its stages, e.g. Watch status
  lane_label    TEXT NOT NULL DEFAULT '', -- and for its lanes, e.g. Who for
  password_hash TEXT                      -- optional board password (scrypt); not part of the setup
);
CREATE INDEX board_owner ON board(owner_id, position);

-- A stage is a card's state (moving a card is a transition); shown as columns. At least one per board.
CREATE TABLE stage (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  board_id INTEGER NOT NULL REFERENCES board(id) ON DELETE CASCADE,
  name     TEXT NOT NULL,
  position INTEGER NOT NULL,
  done     INTEGER NOT NULL DEFAULT 0 -- finishes a card (Done, Watched, Won't fix)
);
CREATE INDEX stage_board ON stage(board_id, position);

-- A lane is a group or kind of card; shown as bands across. None on a plain board.
CREATE TABLE lane (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  board_id INTEGER NOT NULL REFERENCES board(id) ON DELETE CASCADE,
  name     TEXT NOT NULL,
  position INTEGER NOT NULL
);
CREATE INDEX lane_board ON lane(board_id, position);

CREATE TABLE field (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  board_id   INTEGER NOT NULL REFERENCES board(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  type       TEXT NOT NULL,              -- text, longtext, number, date, select, multiselect, url, image, checkbox, checklist (checked by the core)
  required   INTEGER NOT NULL DEFAULT 0,
  options    TEXT,                       -- JSON array, select and multiselect only
  on_face    INTEGER NOT NULL DEFAULT 0, -- shown on the card face
  colour     INTEGER NOT NULL DEFAULT 0, -- select and multiselect: each option a colour on the card face
  position   INTEGER NOT NULL,
  retired_at TEXT                        -- retired: hidden, values kept, can be brought back
);
CREATE INDEX field_board ON field(board_id, position);

CREATE TABLE card (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  board_id    INTEGER NOT NULL REFERENCES board(id) ON DELETE CASCADE,
  stage_id    INTEGER NOT NULL REFERENCES stage(id),
  lane_id     INTEGER REFERENCES lane(id), -- NULL on a board without lanes
  position    REAL NOT NULL,
  title       TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  fields      TEXT NOT NULL DEFAULT '{}', -- JSON object keyed by field id
  external_id TEXT,                       -- the client's own key, unique per board
  version     INTEGER NOT NULL DEFAULT 1, -- up on every change; a write from an older version is refused
  archived_at TEXT,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
CREATE UNIQUE INDEX card_external_id ON card(board_id, external_id) WHERE external_id IS NOT NULL;
CREATE INDEX card_cell ON card(board_id, stage_id, lane_id, position);

CREATE TABLE comment (
  id         INTEGER PRIMARY KEY,
  card_id    INTEGER NOT NULL REFERENCES card(id) ON DELETE CASCADE,
  actor      TEXT NOT NULL, -- the client: ui or a token's name
  body       TEXT NOT NULL,
  created_at TEXT NOT NULL,
  user_id    INTEGER NOT NULL DEFAULT 1 REFERENCES user(id)
);
CREATE INDEX comment_card ON comment(card_id, created_at);

-- Every setup change is a version, for history and rollback.
CREATE TABLE board_config (
  board_id INTEGER NOT NULL REFERENCES board(id) ON DELETE CASCADE,
  version  INTEGER NOT NULL,
  config   TEXT NOT NULL, -- JSON: name, purpose, rules, cardSize, stageLabel, laneLabel, stages, lanes, fields
  actor    TEXT NOT NULL,
  at       TEXT NOT NULL,
  user_id  INTEGER NOT NULL DEFAULT 1 REFERENCES user(id),
  PRIMARY KEY (board_id, version)
);

-- No foreign keys: the log outlives what it describes.
CREATE TABLE activity (
  id       INTEGER PRIMARY KEY,
  at       TEXT NOT NULL,
  actor    TEXT NOT NULL, -- the client: ui or a token's name
  board_id INTEGER,
  card_id  INTEGER,
  action   TEXT NOT NULL, -- e.g. board.created, card.moved
  detail   TEXT,          -- JSON
  user_id  INTEGER
);
CREATE INDEX activity_board_at ON activity(board_id, at);
CREATE INDEX activity_at ON activity(at);
CREATE INDEX activity_card ON activity(card_id, id);

CREATE TABLE token (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  name         TEXT NOT NULL,          -- the actor in the activity log, e.g. films
  hash         TEXT NOT NULL UNIQUE,   -- hex SHA-256 of the secret
  hint         TEXT NOT NULL,          -- the secret's last 4 characters, to tell tokens apart
  access       TEXT NOT NULL CHECK (access IN ('read', 'write', 'config')), -- each level includes the ones before
  boards       TEXT,                   -- JSON array of board ids; NULL = every board
  created_at   TEXT NOT NULL,
  last_used_at TEXT,
  revoked_at   TEXT,
  user_id      INTEGER NOT NULL DEFAULT 1 REFERENCES user(id)
);
CREATE UNIQUE INDEX token_name_live ON token(name) WHERE revoked_at IS NULL;

-- Shared boards (not used yet: one user).
CREATE TABLE board_member (
  board_id INTEGER NOT NULL REFERENCES board(id) ON DELETE CASCADE,
  user_id  INTEGER NOT NULL REFERENCES user(id),
  position INTEGER NOT NULL DEFAULT 0, -- order in the member's board list
  added_by INTEGER NOT NULL REFERENCES user(id),
  added_at TEXT NOT NULL,
  PRIMARY KEY (board_id, user_id)
);
CREATE INDEX board_member_user ON board_member(user_id, position);

-- Login sessions: the cookie's secret is never stored, only its SHA-256.
CREATE TABLE session (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id      INTEGER NOT NULL REFERENCES user(id),
  hash         TEXT NOT NULL UNIQUE,
  created_at   TEXT NOT NULL,
  last_seen_at TEXT NOT NULL, -- noted at most once a minute
  expires_at   TEXT NOT NULL, -- pushed on while the session is in use
  agent        TEXT           -- a short browser hint, to tell sessions apart
);
CREATE INDEX session_user ON session(user_id);
