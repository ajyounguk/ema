-- Every board has at least one lane, and boards no longer rename their stages and lanes (Ema 0.11.0).
-- 1. Lanes: A board without lanes gets one called "Main", in which all its
-- cards are put, keeping their stage and order. A board with one lane shows no lane header, so it looks as it did.
-- Then a card's lane is required: the card table is rebuilt (the SQLite way) with lane_id NOT NULL, keeping every
-- row, id and index, and the card id counter (so ids are never reused).
-- 2. Labels: a board's own word for its stages and lanes ("Status", "Kind") is dropped: the UI and MCP say Stage and
-- Lane everywhere, and the stage and lane names say the rest. Old config snapshots keep the labels; rollback ignores them.
INSERT INTO lane (board_id, name, position)
  SELECT b.id, 'Main', 1 FROM board b WHERE NOT EXISTS (SELECT 1 FROM lane l WHERE l.board_id = b.id) ORDER BY b.id;

UPDATE card SET lane_id = (SELECT MIN(l.id) FROM lane l WHERE l.board_id = card.board_id AND l.position =
  (SELECT MIN(position) FROM lane WHERE board_id = card.board_id))
WHERE lane_id IS NULL;

CREATE TEMP TABLE _card_seq AS SELECT seq FROM sqlite_sequence WHERE name = 'card';

CREATE TABLE card_new (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  board_id    INTEGER NOT NULL REFERENCES board(id) ON DELETE CASCADE,
  stage_id    INTEGER NOT NULL REFERENCES stage(id),
  lane_id     INTEGER NOT NULL REFERENCES lane(id), -- every board has a lane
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
INSERT INTO card_new (id, board_id, stage_id, lane_id, position, title, description, fields, external_id, version,
    archived_at, created_at, updated_at)
  SELECT id, board_id, stage_id, lane_id, position, title, description, fields, external_id, version,
    archived_at, created_at, updated_at FROM card ORDER BY id;
DROP TABLE card;
ALTER TABLE card_new RENAME TO card;
CREATE UNIQUE INDEX card_external_id ON card(board_id, external_id) WHERE external_id IS NOT NULL;
CREATE INDEX card_cell ON card(board_id, stage_id, lane_id, position);

DELETE FROM sqlite_sequence WHERE name IN ('card', 'card_new');
INSERT INTO sqlite_sequence (name, seq) SELECT 'card', seq FROM _card_seq;
DROP TABLE _card_seq;

ALTER TABLE board DROP COLUMN stage_label;
ALTER TABLE board DROP COLUMN lane_label;
