// Row shapes mirror src-tauri/migrations/*.sql exactly. Keep them in sync.

export interface Project {
  id: string;
  name: string;
  /** JSON: the project's regions and holidays (see ProjectCalendar); null before regions existed. */
  calendar?: string | null;
  created_at: string;
  updated_at: string;
}

export type TaskType = "task" | "project" | "milestone";

export interface TaskRow {
  id: string;
  project_id: string;
  parent_id: string | null;
  text: string;
  type: TaskType;
  /** 'YYYY-MM-DD HH:MM', local time — matches gantt.config.date_format */
  start_date: string;
  /** Where the user put it before any dependency pushed it later (same format). */
  planned_start?: string | null;
  duration: number;
  progress: number;
  /** Progress before the done checkbox was ticked (restored on untick); null otherwise. */
  progress_before?: number | null;
  /** JSON: a ticked summary's snapshot of its tasks, restored when unticked. */
  done_snapshot?: string | null;
  sort_order: number;
  is_open: boolean;
  /** Who's responsible. Free text for now (a user id once multi-user exists). */
  owner: string | null;
  /** Palette key chosen for the task, or null to follow its phase (rows before colours: missing). */
  color?: string | null;
  /** A group's region id (its tasks follow it), or null to follow the group it's in. */
  region?: string | null;
  /** The baseline's start and (exclusive) end, same date format; null when not in the baseline. */
  baseline_start?: string | null;
  baseline_end?: string | null;
  /** The day the baseline was set (same date format). */
  baseline_at?: string | null;
  /** A pinned milestone (1) holds its date. */
  pinned?: boolean | number | null;
  created_at: string;
  updated_at: string;
}

/** 0 FS, 1 SS, 2 FF, 3 SF (dhtmlx convention) */
export type LinkType = 0 | 1 | 2 | 3;

export interface LinkRow {
  id: string;
  project_id: string;
  source_task_id: string;
  target_task_id: string;
  type: LinkType;
  lag: number;
  created_at: string;
  updated_at: string;
}

/** Fields the caller supplies; the store stamps created_at / updated_at. */
export type TaskInput = Omit<TaskRow, "created_at" | "updated_at">;
export type LinkInput = Omit<LinkRow, "created_at" | "updated_at">;

export interface ProjectData {
  tasks: TaskRow[];
  links: LinkRow[];
}

/** On-disk export format (File > Export). Versioned so imports can migrate. */
export interface ProjectBundle {
  format: "ganttdammit";
  version: 1;
  exported_at: string;
  project: Project;
  tasks: TaskRow[];
  links: LinkRow[];
}

export const newId = (): string => crypto.randomUUID();
export const nowIso = (): string => new Date().toISOString();
