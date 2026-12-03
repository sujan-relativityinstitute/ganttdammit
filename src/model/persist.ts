import type { LinkInput, LinkRow, ProjectStore, TaskInput, TaskRow } from "../data";
import { hasChildren, type Diff, type Link, type LinkType, type Project, type Task } from "./project";

/**
 * Model <-> storage rows. The row format is unchanged from earlier versions,
 * so existing browser data and exported .gantt.json files keep working.
 */

const pad = (n: number) => String(n).padStart(2, "0");
export const toRowDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} 00:00`;

/** 'YYYY-MM-DD HH:MM' (or 'YYYY-MM-DD') -> local midnight. */
export function fromRowDate(s: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (!m) return new Date(new Date().setHours(0, 0, 0, 0));
  return new Date(+m[1], +m[2] - 1, +m[3]);
}

function parseSnapshot(raw: string | null | undefined): Task["doneSnapshot"] {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw);
    return v && typeof v === "object" ? v : null;
  } catch {
    return null;
  }
}

export function projectFromRows(tasks: TaskRow[], links: LinkRow[]): Project {
  const t: Record<string, Task> = {};
  for (const r of tasks) {
    t[r.id] = {
      id: r.id,
      parentId: r.parent_id,
      text: r.text,
      start: fromRowDate(r.start_date),
      planned: fromRowDate(r.planned_start ?? r.start_date), // rows saved before this existed
      duration: r.type === "milestone" ? 0 : Math.max(1, Number(r.duration) || 1),
      progress: Number(r.progress) || 0,
      progressBefore: r.progress_before ?? null,
      doneSnapshot: parseSnapshot(r.done_snapshot),
      sortOrder: Number(r.sort_order) || 0,
      isOpen: !!r.is_open,
      owner: r.owner ?? null,
      color: r.color ?? null,
      region: r.region ?? null,
      baseline: r.baseline_start && r.baseline_end ? { start: fromRowDate(r.baseline_start), end: fromRowDate(r.baseline_end), ...(r.baseline_at ? { at: fromRowDate(r.baseline_at) } : {}) } : null,
      pinned: !!r.pinned,
    };
  }
  // A parent that no longer exists would orphan its subtree: lift it to the top.
  for (const x of Object.values(t)) if (x.parentId && !t[x.parentId]) x.parentId = null;
  const l: Record<string, Link> = {};
  for (const r of links) {
    if (!t[r.source_task_id] || !t[r.target_task_id]) continue;
    l[r.id] = {
      id: r.id,
      source: r.source_task_id,
      target: r.target_task_id,
      type: ((Number(r.type) || 0) as LinkType),
      lag: Number(r.lag) || 0,
    };
  }
  return { tasks: t, links: l };
}

function taskToRow(p: Project, t: Task, projectId: string): TaskInput {
  return {
    id: t.id,
    project_id: projectId,
    parent_id: t.parentId,
    text: t.text,
    type: hasChildren(p, t.id) ? "project" : t.duration === 0 ? "milestone" : "task",
    start_date: toRowDate(t.start),
    planned_start: toRowDate(t.planned),
    duration: t.duration,
    progress: t.progress,
    progress_before: t.progressBefore,
    done_snapshot: t.doneSnapshot ? JSON.stringify(t.doneSnapshot) : null,
    sort_order: t.sortOrder,
    is_open: t.isOpen,
    owner: t.owner,
    color: t.color,
    region: t.region,
    baseline_start: t.baseline ? toRowDate(t.baseline.start) : null,
    baseline_end: t.baseline ? toRowDate(t.baseline.end) : null,
    baseline_at: t.baseline?.at ? toRowDate(t.baseline.at) : null,
    pinned: t.pinned,
  };
}

const linkToRow = (l: Link, projectId: string): LinkInput => ({
  id: l.id,
  project_id: projectId,
  source_task_id: l.source,
  target_task_id: l.target,
  type: l.type,
  lag: l.lag,
});

/**
 * Write a diff to the store. Parents of changed tasks are re-saved too, since
 * their stored type ("project" vs "task") follows whether they have subtasks.
 */
export async function saveDiff(store: ProjectStore, projectId: string, p: Project, diff: Diff) {
  const tasks = new Set(diff.tasks);
  for (const id of diff.tasks) {
    const parent = p.tasks[id]?.parentId;
    if (parent) tasks.add(parent);
  }
  for (const id of diff.deletedLinks) await store.deleteLink(id);
  for (const id of diff.deletedTasks) await store.deleteTask(id);
  for (const id of tasks) if (p.tasks[id]) await store.saveTask(taskToRow(p, p.tasks[id], projectId));
  for (const id of diff.links) if (p.links[id]) await store.saveLink(linkToRow(p.links[id], projectId));
}
