-- 005-image-field: an "image" field type: a picture's web address (e.g. a film poster), shown as a thumbnail on the
-- card. Ema stores the address only, never the file.
-- The field type is a CHECK constraint, and SQLite can't change one in place, so the field table is rebuilt (create,
-- copy, drop, rename, as in 002). Every field keeps its id, so card values (stored by field id) and the config
-- snapshots still match. Nothing references field with a foreign key.

-- Dropping the table also drops its AUTOINCREMENT counter: keep it, so a deleted field's id is still never reused.
CREATE TEMP TABLE field_seq AS SELECT seq FROM sqlite_sequence WHERE name = 'field';

CREATE TABLE field_new (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  board_id   INTEGER NOT NULL REFERENCES board(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  type       TEXT NOT NULL CHECK (type IN ('text', 'longtext', 'number', 'date', 'select', 'multiselect', 'url', 'image', 'checkbox')),
  required   INTEGER NOT NULL DEFAULT 0,
  options    TEXT,
  on_face    INTEGER NOT NULL DEFAULT 0,
  position   INTEGER NOT NULL,
  retired_at TEXT
);
INSERT INTO field_new (id, board_id, name, type, required, options, on_face, position, retired_at)
  SELECT id, board_id, name, type, required, options, on_face, position, retired_at FROM field;
DROP TABLE field;
ALTER TABLE field_new RENAME TO field;
CREATE INDEX field_board ON field(board_id, position);

DELETE FROM sqlite_sequence WHERE name IN ('field', 'field_new');
INSERT INTO sqlite_sequence (name, seq)
  VALUES ('field', max(IFNULL((SELECT seq FROM field_seq), 0), (SELECT IFNULL(MAX(id), 0) FROM field)));
DROP TABLE field_seq;
