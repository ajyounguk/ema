-- A colour per stage (Ema 0.10.0): one of the palette's six colours, or none (NULL, the default: today's look). Shown
-- as the stage title in that colour and a thin bar across the top of the stage. Part of the setup: versioned and
-- rolled back with it. Nothing else changes.
ALTER TABLE stage ADD COLUMN colour INTEGER; -- 1-6 or NULL (checked by the core)
