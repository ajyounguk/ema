-- Card sizes choose the fields a card shows; a stage can have a size of its own; an image field has its own picture size.

-- A stage's own card size, or NULL to follow the board's.
ALTER TABLE stage ADD COLUMN card_size TEXT CHECK (card_size IN ('small', 'medium', 'large'));

-- Which card sizes show a field (a JSON list), in place of on_card. A field that was on the card shows at every size, so
-- the cards on a board look as they did.
ALTER TABLE field ADD COLUMN show_on TEXT NOT NULL DEFAULT '[]';
UPDATE field SET show_on = '["small","medium","large"]' WHERE on_card = 1;
ALTER TABLE field DROP COLUMN on_card;

-- Image fields only: how big the picture is on the card. It used to follow the board's card size.
ALTER TABLE field ADD COLUMN picture_size TEXT CHECK (picture_size IN ('small', 'medium', 'large'));
UPDATE field SET picture_size = (SELECT card_size FROM board WHERE board.id = field.board_id) WHERE type = 'image';

-- Small cards with one short field or none are now a list. Small was the default, so without this a board nobody picked a
-- size for could turn into one. Every size shows the same fields after the lines above, so nothing else changes.
UPDATE board SET card_size = 'medium' WHERE card_size = 'small';
