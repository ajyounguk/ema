-- 008-field-colour: a select or multi-select field can colour its options on the card face, each option a palette
-- colour by its place in the option list. Part of the board's setup. Existing fields stay grey. Adds a column only.

ALTER TABLE field ADD COLUMN colour INTEGER NOT NULL DEFAULT 0;
