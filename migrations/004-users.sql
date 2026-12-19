-- 004-users: the model for several users, with one default user to start with.
-- Every board has an owner. The owner can share a board with other users (board_member): they work its cards but
-- can't change its setup or share it on, and can leave it. Every token belongs to a user and never sees more than that
-- user's boards. Logins and sharing aren't built yet: until they are, every board and token belongs to the default
-- user (id 1), which the column defaults hand out.
-- Also: an index for one card's activity (get_card reads it; before, it scanned the whole log).

CREATE TABLE user (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  name          TEXT NOT NULL,
  login         TEXT UNIQUE,  -- NULL until logins exist
  password_hash TEXT,         -- salted scrypt; NULL until logins exist
  created_at    TEXT NOT NULL,
  disabled_at   TEXT          -- a user is disabled, never deleted: the log and shares keep pointing at them
);
INSERT INTO user (id, name, created_at) VALUES (1, 'Owner', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));

-- The board's order in its owner's list stays board.position; a member keeps their own order in board_member.
ALTER TABLE board ADD COLUMN owner_id INTEGER NOT NULL DEFAULT 1 REFERENCES user(id);
CREATE INDEX board_owner ON board(owner_id, position);

-- A board shared with a user. The owner adds and removes members; a member can remove only themselves (leave).
CREATE TABLE board_member (
  board_id INTEGER NOT NULL REFERENCES board(id) ON DELETE CASCADE,
  user_id  INTEGER NOT NULL REFERENCES user(id),
  position INTEGER NOT NULL DEFAULT 0, -- order in the member's board list
  added_by INTEGER NOT NULL REFERENCES user(id),
  added_at TEXT NOT NULL,
  PRIMARY KEY (board_id, user_id)
);
CREATE INDEX board_member_user ON board_member(user_id, position);

ALTER TABLE token ADD COLUMN user_id INTEGER NOT NULL DEFAULT 1 REFERENCES user(id);

CREATE INDEX activity_card ON activity(card_id, id);
