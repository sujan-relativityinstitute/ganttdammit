-- GanttDammit schema v1.
--
-- Designed to map 1:1 onto Postgres/Supabase later:
--   * every id is a client-generated UUID (TEXT here, uuid there), so rows from
--     different machines never collide when they're merged into a shared DB;
--   * created_at / updated_at are ISO-8601 UTC strings and become the
--     last-write-wins conflict field once multi-user sync exists.
-- No user/sharing columns yet on purpose; those arrive with project_members.

CREATE TABLE projects (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL,
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL
);

CREATE TABLE tasks (
    id          TEXT PRIMARY KEY,
    project_id  TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    -- Not a foreign key: the Gantt deletes children itself, and imports would
    -- otherwise need a topological insert order.
    parent_id   TEXT,
    text        TEXT NOT NULL DEFAULT '',
    type        TEXT NOT NULL DEFAULT 'task',      -- task | project | milestone
    start_date  TEXT NOT NULL,                     -- 'YYYY-MM-DD HH:MM' (local)
    duration    INTEGER NOT NULL DEFAULT 1,        -- in days
    progress    REAL NOT NULL DEFAULT 0,           -- 0..1
    sort_order  INTEGER NOT NULL DEFAULT 0,
    is_open     INTEGER NOT NULL DEFAULT 1,
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL
);
CREATE INDEX idx_tasks_project ON tasks(project_id);
CREATE INDEX idx_tasks_parent ON tasks(parent_id);

-- Dependencies. Kept as their own rows (not a column on tasks) so they sync
-- independently of the tasks they connect.
CREATE TABLE task_links (
    id              TEXT PRIMARY KEY,
    project_id      TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    source_task_id  TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    target_task_id  TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    -- dhtmlx link types: 0 finish-to-start, 1 start-to-start,
    --                    2 finish-to-finish, 3 start-to-finish
    type            INTEGER NOT NULL DEFAULT 0,
    lag             INTEGER NOT NULL DEFAULT 0,    -- in days
    created_at      TEXT NOT NULL,
    updated_at      TEXT NOT NULL
);
CREATE INDEX idx_links_project ON task_links(project_id);
