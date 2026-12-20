-- A colour mode per select field (Ema 0.9.0): none (grey chips), option (each option its own palette colour, by its
-- place in the list: the old colour switch) or field (every chip of the field in the field's one colour). Fields with
-- the switch on become "option", so nothing changes on the card face. Every select field gets a palette colour now
-- (1-7, in board order, wrapping past 7), ready for when it is switched to "field".
ALTER TABLE field ADD COLUMN colour_mode TEXT NOT NULL DEFAULT 'none'; -- none, option, field (checked by the core)
ALTER TABLE field ADD COLUMN field_colour INTEGER;                     -- 1-7, select and multiselect only

UPDATE field SET colour_mode = 'option' WHERE colour = 1;

UPDATE field SET field_colour = (
  SELECT (x.r - 1) % 7 + 1 FROM (
    SELECT id, ROW_NUMBER() OVER (PARTITION BY board_id ORDER BY retired_at IS NOT NULL, position, id) AS r
    FROM field WHERE type IN ('select', 'multiselect')
  ) x WHERE x.id = field.id
) WHERE type IN ('select', 'multiselect');

ALTER TABLE field DROP COLUMN colour;
