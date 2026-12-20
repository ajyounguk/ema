-- A colour mode per select field (Ema 0.9.0): none (grey chips), option (each option its own palette colour, by its
-- place in the list: the old colour switch) or field (every chip of the field in the field's one colour). Fields with
-- the switch on become "option", so nothing changes on the card face. Every select field gets a palette colour now
-- (1-6, in board order, wrapping past 6; the palette's grey is mode none), ready for when it is switched to "field".
ALTER TABLE field ADD COLUMN colour_mode TEXT NOT NULL DEFAULT 'none'; -- none, option, field (checked by the core)
ALTER TABLE field ADD COLUMN field_colour INTEGER;                     -- 1-6, select and multiselect only

UPDATE field SET colour_mode = 'option' WHERE colour = 1;

-- The lead select (the first select on the card face of a board without lanes) coloured the card stripe per option
-- whatever its switch said; it now follows its mode, so today's lead selects become "option" and keep their stripe.
UPDATE field SET colour_mode = 'option' WHERE colour_mode = 'none' AND id IN (
  SELECT (SELECT f.id FROM field f WHERE f.board_id = b.id AND f.type = 'select' AND f.on_face = 1 AND f.retired_at IS NULL
          ORDER BY f.position, f.id LIMIT 1)
  FROM board b WHERE NOT EXISTS (SELECT 1 FROM lane l WHERE l.board_id = b.id)
);

UPDATE field SET field_colour = (
  SELECT (x.r - 1) % 6 + 1 FROM (
    SELECT id, ROW_NUMBER() OVER (PARTITION BY board_id ORDER BY retired_at IS NOT NULL, position, id) AS r
    FROM field WHERE type IN ('select', 'multiselect')
  ) x WHERE x.id = field.id
) WHERE type IN ('select', 'multiselect');

ALTER TABLE field DROP COLUMN colour;
