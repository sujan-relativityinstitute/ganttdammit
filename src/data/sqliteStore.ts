import Database from "@tauri-apps/plugin-sql";
import type { ProjectStore } from "./ProjectStore";
import { makeBundle, rekeyBundle } from "./bundle";
import {
  newId,
  nowIso,
  type LinkInput,
  type LinkRow,
  type Project,
  type ProjectBundle,
  type ProjectData,
  type TaskInput,
  type TaskRow,
} from "./types";

/** Must match the db url the migrations are registered under in src-tauri/src/lib.rs. */
export const DB_URL = "sqlite:ganttdammit.db";

// SQLite has no boolean; is_open comes back as 0/1.
type TaskDbRow = Omit<TaskRow, "is_open"> & { is_open: number };

export class SqliteStore implements ProjectStore {
  private constructor(private db: Database) {}

  static async open(): Promise<SqliteStore> {
    return new SqliteStore(await Database.load(DB_URL));
  }

  listProjects(): Promise<Project[]> {
    return this.db.select<Project[]>(
      "SELECT * FROM projects ORDER BY updated_at DESC",
    );
  }

  async createProject(name: string): Promise<Project> {
    const now = nowIso();
    const p: Project = { id: newId(), name, created_at: now, updated_at: now };
    await this.insertProject(p);
    return p;
  }

  async renameProject(id: string, name: string): Promise<void> {
    await this.db.execute(
      "UPDATE projects SET name = $1, updated_at = $2 WHERE id = $3",
      [name, nowIso(), id],
    );
  }

  async deleteProject(id: string): Promise<void> {
    // tasks and task_links go with it via ON DELETE CASCADE
    await this.db.execute("DELETE FROM projects WHERE id = $1", [id]);
  }

  async loadProject(id: string): Promise<ProjectData> {
    const [tasks, links] = await Promise.all([
      this.db.select<TaskDbRow[]>(
        "SELECT * FROM tasks WHERE project_id = $1 ORDER BY sort_order, created_at",
        [id],
      ),
      this.db.select<LinkRow[]>(
        "SELECT * FROM task_links WHERE project_id = $1",
        [id],
      ),
    ]);
    return {
      tasks: tasks.map((t) => ({ ...t, is_open: !!t.is_open })),
      links,
    };
  }

  async loadCalendar(id: string): Promise<string | null> {
    const [row] = await this.db.select<{ calendar: string | null }[]>("SELECT calendar FROM projects WHERE id = $1", [id]);
    return row?.calendar ?? null;
  }

  async saveCalendar(id: string, calendar: string): Promise<void> {
    await this.db.execute("UPDATE projects SET calendar = $1, updated_at = $2 WHERE id = $3", [calendar, nowIso(), id]);
  }

  async saveTask(t: TaskInput): Promise<void> {
    const now = nowIso();
    await this.db.execute(
      `INSERT INTO tasks (id, project_id, parent_id, text, type, start_date,
                          duration, progress, sort_order, is_open, owner, planned_start, color, progress_before, done_snapshot, region, baseline_start, baseline_end, pinned, baseline_at, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $11, $11)
       ON CONFLICT(id) DO UPDATE SET
         parent_id = excluded.parent_id, text = excluded.text, type = excluded.type,
         start_date = excluded.start_date, duration = excluded.duration,
         progress = excluded.progress, sort_order = excluded.sort_order,
         is_open = excluded.is_open, owner = excluded.owner,
         planned_start = excluded.planned_start, color = excluded.color,
         progress_before = excluded.progress_before, done_snapshot = excluded.done_snapshot, region = excluded.region,
         baseline_start = excluded.baseline_start, baseline_end = excluded.baseline_end, pinned = excluded.pinned, baseline_at = excluded.baseline_at, updated_at = excluded.updated_at`,
      [t.id, t.project_id, t.parent_id, t.text, t.type, t.start_date,
       t.duration, t.progress, t.sort_order, t.is_open ? 1 : 0, now, t.owner, t.planned_start ?? null, t.color ?? null, t.progress_before ?? null, t.done_snapshot ?? null, t.region ?? null, t.baseline_start ?? null, t.baseline_end ?? null, t.pinned ? 1 : 0, t.baseline_at ?? null],
    );
    await this.touchProject(t.project_id, now);
  }

  async deleteTask(id: string): Promise<void> {
    await this.db.execute("DELETE FROM tasks WHERE id = $1", [id]);
  }

  async saveLink(l: LinkInput): Promise<void> {
    const now = nowIso();
    await this.db.execute(
      `INSERT INTO task_links (id, project_id, source_task_id, target_task_id,
                               type, lag, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $7)
       ON CONFLICT(id) DO UPDATE SET
         source_task_id = excluded.source_task_id,
         target_task_id = excluded.target_task_id,
         type = excluded.type, lag = excluded.lag, updated_at = excluded.updated_at`,
      [l.id, l.project_id, l.source_task_id, l.target_task_id, l.type, l.lag, now],
    );
    await this.touchProject(l.project_id, now);
  }

  async deleteLink(id: string): Promise<void> {
    await this.db.execute("DELETE FROM task_links WHERE id = $1", [id]);
  }

  async exportProject(id: string): Promise<ProjectBundle> {
    const [project] = await this.db.select<Project[]>(
      "SELECT * FROM projects WHERE id = $1",
      [id],
    );
    if (!project) throw new Error(`No project ${id}`);
    const { tasks, links } = await this.loadProject(id);
    return makeBundle(project, tasks, links);
  }

  async importProject(bundle: ProjectBundle): Promise<Project> {
    // Note: tauri-plugin-sql uses a connection pool, so BEGIN/COMMIT across
    // separate execute() calls isn't reliable. Inserts are sequential instead;
    // if one fails, the half-imported project can simply be deleted.
    const { project, tasks, links } = rekeyBundle(bundle);
    await this.insertProject(project);
    for (const t of tasks) await this.saveTask(t);
    for (const l of links) await this.saveLink(l);
    return project;
  }

  private async insertProject(p: Project) {
    await this.db.execute(
      "INSERT INTO projects (id, name, calendar, created_at, updated_at) VALUES ($1, $2, $3, $4, $5)",
      [p.id, p.name, p.calendar ?? null, p.created_at, p.updated_at],
    );
  }

  private async touchProject(id: string, now: string) {
    await this.db.execute("UPDATE projects SET updated_at = $1 WHERE id = $2", [now, id]);
  }
}
