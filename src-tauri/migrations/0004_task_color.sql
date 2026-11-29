-- Palette key chosen for a task ("blue", "teal", …); NULL follows its phase.
ALTER TABLE tasks ADD COLUMN color TEXT;
