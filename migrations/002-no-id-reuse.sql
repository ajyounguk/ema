-- 002-no-id-reuse: ids are never handed out twice.
-- With a plain INTEGER PRIMARY KEY, SQLite gives the next row the highest id + 1, so deleting the newest board, card,
-- column, row or field let the next one take its id. The activity log (no foreign keys, on purpose) and the config
-- snapshots then mixed the old one's history into the new one's. AUTOINCREMENT keeps a high-water mark instead.
-- SQLite can't add AUTOINCREMENT to a table, so each table is rebuilt (the migration runner turns foreign keys off
-- for this and runs foreign_key_check before committing). The counters start above every id the activity log has
-- seen, so a board or card deleted before this upgrade doesn't hand its id on either.

CREATE TABLE board_new (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL,
  purpose     TEXT NOT NULL DEFAULT '',
  rules       TEXT NOT NULL DEFAULT '',
  position    INTEGER NOT NULL DEFAULT 0,
  archived_at TEXT,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
INSERT INTO board_new SELECT id, name, purpose, rules, position, archived_at, created_at, updated_at FROM board;
DROP TABLE board;
ALTER TABLE board_new RENAME TO board;

CREATE TABLE board_column_new (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  board_id INTEGER NOT NULL REFERENCES board(id) ON DELETE CASCADE,
  name     TEXT NOT NULL,
  position INTEGER NOT NULL,
  done     INTEGER NOT NULL DEFAULT 0
);
INSERT INTO board_column_new SELECT id, board_id, name, position, done FROM board_column;
DROP TABLE board_column;
ALTER TABLE board_column_new RENAME TO board_column;
CREATE INDEX board_column_board ON board_column(board_id, position);

CREATE TABLE board_row_new (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  board_id INTEGER NOT NULL REFERENCES board(id) ON DELETE CASCADE,
  name     TEXT NOT NULL,
  position INTEGER NOT NULL
);
INSERT INTO board_row_new SELECT id, board_id, name, position FROM board_row;
DROP TABLE board_row;
ALTER TABLE board_row_new RENAME TO board_row;
CREATE INDEX board_row_board ON board_row(board_id, position);

CREATE TABLE field_new (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  board_id   INTEGER NOT NULL REFERENCES board(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  type       TEXT NOT NULL CHECK (type IN ('text', 'longtext', 'number', 'date', 'select', 'multiselect', 'url', 'checkbox')),
  required   INTEGER NOT NULL DEFAULT 0,
  options    TEXT,
  on_face    INTEGER NOT NULL DEFAULT 0,
  position   INTEGER NOT NULL,
  retired_at TEXT
);
INSERT INTO field_new SELECT id, board_id, name, type, required, options, on_face, position, retired_at FROM field;
DROP TABLE field;
ALTER TABLE field_new RENAME TO field;
CREATE INDEX field_board ON field(board_id, position);

CREATE TABLE card_new (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  board_id    INTEGER NOT NULL REFERENCES board(id) ON DELETE CASCADE,
  column_id   INTEGER NOT NULL REFERENCES board_column(id),
  row_id      INTEGER REFERENCES board_row(id),
  position    REAL NOT NULL,
  title       TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  fields      TEXT NOT NULL DEFAULT '{}',
  external_id TEXT,
  version     INTEGER NOT NULL DEFAULT 1,
  archived_at TEXT,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
INSERT INTO card_new SELECT id, board_id, column_id, row_id, position, title, description, fields, external_id, version,
  archived_at, created_at, updated_at FROM card;
DROP TABLE card;
ALTER TABLE card_new RENAME TO card;
CREATE UNIQUE INDEX card_external_id ON card(board_id, external_id) WHERE external_id IS NOT NULL;
CREATE INDEX card_cell ON card(board_id, column_id, row_id, position);

-- Start each counter above the highest id in use, the highest board and card ids the activity log names, and the
-- highest column, row and field ids in the config snapshots (rollback matches on those ids).
DELETE FROM sqlite_sequence WHERE name IN ('board', 'board_column', 'board_row', 'field', 'card');
INSERT INTO sqlite_sequence (name, seq) VALUES
  ('board', max((SELECT IFNULL(MAX(id), 0) FROM board), (SELECT IFNULL(MAX(board_id), 0) FROM activity))),
  ('board_column', max((SELECT IFNULL(MAX(id), 0) FROM board_column), (SELECT IFNULL(MAX(json_extract(j.value, '$.id')), 0) FROM board_config, json_each(board_config.config, '$.columns') j))),
  ('board_row', max((SELECT IFNULL(MAX(id), 0) FROM board_row), (SELECT IFNULL(MAX(json_extract(j.value, '$.id')), 0) FROM board_config, json_each(board_config.config, '$.rows') j))),
  ('field', max((SELECT IFNULL(MAX(id), 0) FROM field), (SELECT IFNULL(MAX(json_extract(j.value, '$.id')), 0) FROM board_config, json_each(board_config.config, '$.fields') j))),
  ('card', max((SELECT IFNULL(MAX(id), 0) FROM card), (SELECT IFNULL(MAX(card_id), 0) FROM activity)));
