-- 006-card-size: a board-wide card size. small (the compact look: a small thumbnail beside the title), medium (a
-- bigger thumbnail, wider columns) or large (the picture across the top of the card, wider columns still). Part of
-- the board's setup, so it's versioned with it. Existing boards stay small. Adds a column only: no rebuild.

ALTER TABLE board ADD COLUMN card_size TEXT NOT NULL DEFAULT 'small' CHECK (card_size IN ('small', 'medium', 'large'));
