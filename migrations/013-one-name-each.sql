-- One name for each idea, the same in the database, over MCP, in the export and in the app (Ema 0.14.0). Renames only:
-- every row, id and value is kept.
--   card.external_id  → client_card_id  "MCP client's id for this card"
--   stage.done        → finished        "Finished stages" (a checklist item is still done or not)
--   field.on_face     → on_card         "Show on card"
--   field type url    → link            "Link"
--   token access config → settings      "Settings"
--   activity          → history         "History"
ALTER TABLE card RENAME COLUMN external_id TO client_card_id;
DROP INDEX card_external_id;
CREATE UNIQUE INDEX card_client_card_id ON card(board_id, client_card_id) WHERE client_card_id IS NOT NULL;

ALTER TABLE stage RENAME COLUMN done TO finished;

ALTER TABLE field RENAME COLUMN on_face TO on_card;
UPDATE field SET type = 'link' WHERE type = 'url';

ALTER TABLE activity RENAME TO history;
DROP INDEX activity_board_at;
DROP INDEX activity_at;
DROP INDEX activity_card;
CREATE INDEX history_board_at ON history(board_id, at);
CREATE INDEX history_at ON history(at);
CREATE INDEX history_card ON history(card_id, id);

-- The words older entries use, so the whole history reads the same.
UPDATE history SET action = 'board.settings' WHERE action = 'board.config';
UPDATE history SET detail = json_set(detail, '$.by', 're-sent') WHERE action = 'card.updated' AND json_extract(detail, '$.by') = 'external id';
UPDATE history SET detail = json_set(detail, '$.changed', json(replace(json_extract(detail, '$.changed'), '"external id"', '"MCP client''s id"')))
  WHERE action = 'card.updated' AND json_type(detail, '$.changed') = 'array';
UPDATE history SET detail = json_set(detail, '$.what', json(replace(json_extract(detail, '$.what'), '"on face"', '"show on card"')))
  WHERE action = 'board.settings' AND json_extract(detail, '$.change') = 'field.updated' AND json_type(detail, '$.what') = 'array';
UPDATE history SET detail = json_set(detail, '$.what', json(replace(replace(json_extract(detail, '$.what'), '"marked done"', '"marked finished"'), '"not done"', '"not finished"')))
  WHERE action = 'board.settings' AND json_extract(detail, '$.change') = 'stage.updated' AND json_type(detail, '$.what') = 'array';

-- A token's access is checked by the table, so the table is rebuilt, keeping every token, its id and the id counter.
CREATE TEMP TABLE _token_seq AS SELECT seq FROM sqlite_sequence WHERE name = 'token';
CREATE TABLE token_new (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  name         TEXT NOT NULL,          -- the actor in the history, e.g. films
  hash         TEXT NOT NULL UNIQUE,   -- hex SHA-256 of the secret
  hint         TEXT NOT NULL,          -- the secret's last 4 characters, to tell tokens apart
  access       TEXT NOT NULL CHECK (access IN ('read', 'write', 'settings')), -- each level includes the ones before
  boards       TEXT,                   -- JSON array of board ids; NULL = every board
  created_at   TEXT NOT NULL,
  last_used_at TEXT,
  revoked_at   TEXT,
  user_id      INTEGER NOT NULL DEFAULT 1 REFERENCES user(id)
);
INSERT INTO token_new (id, name, hash, hint, access, boards, created_at, last_used_at, revoked_at, user_id)
  SELECT id, name, hash, hint, CASE access WHEN 'config' THEN 'settings' ELSE access END, boards, created_at, last_used_at, revoked_at, user_id
  FROM token ORDER BY id;
DROP TABLE token;
ALTER TABLE token_new RENAME TO token;
CREATE UNIQUE INDEX token_name_live ON token(name) WHERE revoked_at IS NULL;
DELETE FROM sqlite_sequence WHERE name IN ('token', 'token_new');
INSERT INTO sqlite_sequence (name, seq) SELECT 'token', seq FROM _token_seq;
DROP TABLE _token_seq;
