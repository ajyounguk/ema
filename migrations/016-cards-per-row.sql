-- How many cards a stage shows side by side, at most: a stage takes that many shares of the board's width.
ALTER TABLE stage ADD COLUMN cards_per_row INTEGER NOT NULL DEFAULT 1 CHECK (cards_per_row BETWEEN 1 AND 5);
