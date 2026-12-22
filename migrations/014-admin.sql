-- The admin looks after the app as a whole: backs it up, restores it, exports every board. The first user is one.
ALTER TABLE user ADD COLUMN admin INTEGER NOT NULL DEFAULT 0;
UPDATE user SET admin = 1 WHERE id = 1;
