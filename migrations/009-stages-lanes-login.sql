-- 009-stages-lanes-login: columns become stages and rows become lanes, everywhere; an optional label for each per board;
-- the app login (sessions) and board passwords; who made a change (user) next to which client (actor).
-- Renames are done in place (SQLite moves foreign keys, indexes and id counters with them): no card or board rebuild.
-- Stored JSON that uses the old words (config snapshots, the activity log) is rewritten, so the code reads one shape.

-- ---------- stages and lanes ----------
ALTER TABLE board_column RENAME TO stage;
ALTER TABLE board_row RENAME TO lane;
ALTER TABLE card RENAME COLUMN column_id TO stage_id;
ALTER TABLE card RENAME COLUMN row_id TO lane_id;
DROP INDEX board_column_board;
CREATE INDEX stage_board ON stage(board_id, position);
DROP INDEX board_row_board;
CREATE INDEX lane_board ON lane(board_id, position);

-- What the board calls its stages and lanes, e.g. "Watch status" and "Who for". Empty: the plain words. Part of the setup.
ALTER TABLE board ADD COLUMN stage_label TEXT NOT NULL DEFAULT '';
ALTER TABLE board ADD COLUMN lane_label TEXT NOT NULL DEFAULT '';

-- ---------- login and board passwords ----------
-- A board's password (salted scrypt), NULL for none. Not part of the setup: never versioned, rolled back or exported.
ALTER TABLE board ADD COLUMN password_hash TEXT;

-- A browser's login. The cookie holds a random secret; only its SHA-256 is stored, as for tokens.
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

-- ---------- who: the user, next to the client (actor: "ui" or a token's name) ----------
-- Everything so far was the default user's.
ALTER TABLE comment ADD COLUMN user_id INTEGER NOT NULL DEFAULT 1 REFERENCES user(id);
ALTER TABLE board_config ADD COLUMN user_id INTEGER NOT NULL DEFAULT 1 REFERENCES user(id);
ALTER TABLE activity ADD COLUMN user_id INTEGER; -- no foreign key, like the rest of the log
UPDATE activity SET user_id = 1;

-- ---------- field: no CHECK on the type ----------
-- The core checks field types. The CHECK cost a rebuild of this table for every new type (005, 007): this is the last.
CREATE TEMP TABLE field_seq AS SELECT seq FROM sqlite_sequence WHERE name = 'field';
CREATE TABLE field_new (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  board_id   INTEGER NOT NULL REFERENCES board(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  type       TEXT NOT NULL,              -- text, longtext, number, date, select, multiselect, url, image, checkbox, checklist
  required   INTEGER NOT NULL DEFAULT 0,
  options    TEXT,                       -- JSON array, select and multiselect only
  on_face    INTEGER NOT NULL DEFAULT 0, -- shown on the card face
  colour     INTEGER NOT NULL DEFAULT 0, -- select and multiselect: each option a colour on the card face
  position   INTEGER NOT NULL,
  retired_at TEXT                        -- retired: hidden, values kept, can be brought back
);
INSERT INTO field_new (id, board_id, name, type, required, options, on_face, colour, position, retired_at)
  SELECT id, board_id, name, type, required, options, on_face, colour, position, retired_at FROM field;
DROP TABLE field;
ALTER TABLE field_new RENAME TO field;
CREATE INDEX field_board ON field(board_id, position);
DELETE FROM sqlite_sequence WHERE name IN ('field', 'field_new');
INSERT INTO sqlite_sequence (name, seq)
  VALUES ('field', max(IFNULL((SELECT seq FROM field_seq), 0), (SELECT IFNULL(MAX(id), 0) FROM field)));
DROP TABLE field_seq;

-- ---------- stored JSON: the new words ----------
-- Config snapshots: columns → stages, rows → lanes.
UPDATE board_config SET config = json_remove(json_set(config,
    '$.stages', json(json_extract(config, '$.columns')),
    '$.lanes', json(json_extract(config, '$.rows'))), '$.columns', '$.rows');

-- Activity details.
UPDATE activity SET detail = json_remove(json_set(detail,
    '$.stages', json(json_extract(detail, '$.columns')),
    '$.lanes', json(json_extract(detail, '$.rows'))), '$.columns', '$.rows')
  WHERE action = 'board.created';
UPDATE activity SET detail = json_remove(json_set(detail,
    '$.stage', json_extract(detail, '$.column'),
    '$.lane', json_extract(detail, '$.row')), '$.column', '$.row')
  WHERE action = 'card.created';
UPDATE activity SET detail = json_set(detail,
    '$.from', json_object('stage', json_extract(detail, '$.from.column'), 'lane', json_extract(detail, '$.from.row')),
    '$.to', json_object('stage', json_extract(detail, '$.to.column'), 'lane', json_extract(detail, '$.to.row')))
  WHERE action = 'card.moved';
UPDATE activity SET detail = json_set(detail, '$.change', 'stage.' || substr(json_extract(detail, '$.change'), 8))
  WHERE action = 'board.config' AND json_extract(detail, '$.change') LIKE 'column.%';
UPDATE activity SET detail = json_set(detail, '$.change', 'lane.' || substr(json_extract(detail, '$.change'), 5))
  WHERE action = 'board.config' AND json_extract(detail, '$.change') LIKE 'row.%';
-- A rollback's "kept" list: "column X" / "row X" (its only free text besides option names, which start "option ").
UPDATE activity SET detail = replace(replace(detail, '"column ', '"stage '), '"row ', '"lane ')
  WHERE action = 'board.config' AND json_extract(detail, '$.change') = 'rollback';
