-- Baselines (a saved copy of each task's dates, to compare the plan against) and pinned milestones.
ALTER TABLE tasks ADD COLUMN baseline_start TEXT;
ALTER TABLE tasks ADD COLUMN baseline_end TEXT;
ALTER TABLE tasks ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0;
