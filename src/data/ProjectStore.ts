import type {
  LinkInput,
  Project,
  ProjectBundle,
  ProjectData,
  TaskInput,
} from "./types";

/**
 * The only thing the UI talks to for persistence.
 *
 * v1 implementations: SqliteStore (desktop, via tauri-plugin-sql) and
 * LocalStorageStore (plain browser, for `npm run dev`). When multi-user
 * arrives, add a SupabaseStore implementing this same interface — the UI
 * shouldn't need to change.
 */
export interface ProjectStore {
  listProjects(): Promise<Project[]>;
  createProject(name: string): Promise<Project>;
  renameProject(id: string, name: string): Promise<void>;
  deleteProject(id: string): Promise<void>;

  loadProject(id: string): Promise<ProjectData>;

  /** The project's calendar (regions + holidays) as JSON, or null if it has none yet. */
  loadCalendar(id: string): Promise<string | null>;
  saveCalendar(id: string, calendar: string): Promise<void>;

  /** Insert or update by id. created_at is preserved on update. */
  saveTask(task: TaskInput): Promise<void>;
  deleteTask(id: string): Promise<void>;

  saveLink(link: LinkInput): Promise<void>;
  deleteLink(id: string): Promise<void>;

  exportProject(id: string): Promise<ProjectBundle>;
  /** Always imports as a *new* project with fresh ids, so re-importing is safe. */
  importProject(bundle: ProjectBundle): Promise<Project>;
}
