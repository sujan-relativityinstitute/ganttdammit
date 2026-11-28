-- Where the user put a task before a dependency pushed it later; removing the
-- dependency moves it back there. NULL (older rows) means the same as start_date.
ALTER TABLE tasks ADD COLUMN planned_start TEXT;
