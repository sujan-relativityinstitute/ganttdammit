import type { GanttStatic, Link, Task } from "dhtmlx-gantt";
import type { LinkInput, LinkRow, LinkType, TaskInput, TaskRow, TaskType } from "../data";

export const DATE_FORMAT = "%Y-%m-%d %H:%i";
const ROOT = 0;

// ---- store -> gantt -------------------------------------------------------

export function rowToGanttTask(t: TaskRow): Task {
  return {
    id: t.id,
    text: t.text,
    type: t.type,
    start_date: t.start_date as unknown as Date, // string in DATE_FORMAT; gantt parses it
    duration: t.duration,
    progress: t.progress,
    parent: t.parent_id ?? ROOT,
    open: t.is_open,
    owner: t.owner ?? null,
  } as Task;
}

export function rowToGanttLink(l: LinkRow): Link {
  return {
    id: l.id,
    source: l.source_task_id,
    target: l.target_task_id,
    type: String(l.type),
    lag: l.lag,
  } as Link;
}

// ---- gantt -> store -------------------------------------------------------

/** The DataProcessor may hand us Date objects or already-serialized strings. */
function toDateString(gantt: GanttStatic, v: unknown): string {
  if (v instanceof Date) return gantt.date.date_to_str(DATE_FORMAT)(v);
  return String(v);
}

export function ganttTaskToRow(
  gantt: GanttStatic,
  data: Record<string, any>,
  ids: { id: string; projectId: string; parentId: string | null; sortOrder: number; isOpen?: boolean },
): TaskInput {
  return {
    id: ids.id,
    project_id: ids.projectId,
    parent_id: ids.parentId,
    text: String(data.text ?? ""),
    type: (data.type || "task") as TaskType,
    start_date: toDateString(gantt, data.start_date),
    duration: Number(data.duration) || 0,
    progress: Number(data.progress) || 0,
    sort_order: ids.sortOrder,
    // gantt tracks expanded/collapsed in $open; `open` is only the initial value
    is_open: ids.isOpen ?? (data.open === true || data.open === "true" || data.open === 1),
    owner: typeof data.owner === "string" && data.owner.trim() ? data.owner.trim() : null,
  };
}

export function ganttLinkToRow(
  data: Record<string, any>,
  ids: { id: string; projectId: string; source: string; target: string },
): LinkInput {
  return {
    id: ids.id,
    project_id: ids.projectId,
    source_task_id: ids.source,
    target_task_id: ids.target,
    type: (Number(data.type) || 0) as LinkType,
    lag: Number(data.lag) || 0,
  };
}

export const isRoot = (parent: unknown) =>
  parent === undefined || parent === null || parent === ROOT || parent === "0" || parent === "";
