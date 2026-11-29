-- A ticked summary's snapshot of its tasks (JSON), restored when it's unticked.
ALTER TABLE tasks ADD COLUMN done_snapshot TEXT;
