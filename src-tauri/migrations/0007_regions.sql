-- Regions: each project's working calendar (regions with their own working week, and
-- holidays for all regions or just one) as JSON; a group's region on its row.
ALTER TABLE projects ADD COLUMN calendar TEXT;
ALTER TABLE tasks ADD COLUMN region TEXT;
