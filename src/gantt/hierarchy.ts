import type { GanttStatic } from "dhtmlx-gantt";

type Id = string | number;

/** True if `ancestor` is a parent, grandparent, ... of `id`. */
export function isAncestor(gantt: GanttStatic, ancestor: Id, id: Id): boolean {
  let p = gantt.getParent(id);
  while (p != null && p != gantt.config.root_id) {
    if (p == ancestor) return true;
    p = gantt.getParent(p);
  }
  return false;
}

export interface HierarchyApi {
  /** Make the task a subtask of the task above it (same level). */
  indent(id?: Id): boolean;
  /** Move the task out one level, to just below its current parent. */
  outdent(id?: Id): boolean;
}

/**
 * Super-tasks (parents) and sub-tasks (children) in the tasklist.
 *
 * - indent / outdent move a task one level in or out (Tab / Shift+Tab, the
 *   toolbar buttons, or dragging a row onto another level in the tasklist).
 * - A task that has subtasks becomes a "project" (summary) task: its bar spans
 *   its subtasks automatically. When its last subtask leaves, it turns back
 *   into a normal task, keeping the dates it had.
 */
export function installHierarchy(gantt: GanttStatic): HierarchyApi & { dispose(): void } {
  const root = () => gantt.config.root_id as Id;
  const isRoot = (id: Id) => id == null || id == root();

  // A task's own dates from before it became a summary, so they come back
  // when its last subtask leaves (this session only).
  const ownDates = new Map<Id, { start: Date; duration: number }>();

  /** Keep a task's type in line with whether it has children. */
  const syncType = (id: Id) => {
    if (isRoot(id) || !gantt.isTaskExists(id)) return;
    const t = gantt.getTask(id);
    const hasKids = gantt.hasChild(id);
    if (hasKids && t.type !== gantt.config.types.project) {
      ownDates.set(id, { start: new Date(t.start_date as Date), duration: t.duration as number });
      t.type = gantt.config.types.project as string;
      gantt.updateTask(id);
    } else if (!hasKids && t.type === gantt.config.types.project) {
      t.type = gantt.config.types.task as string;
      const own = ownDates.get(id);
      ownDates.delete(id);
      if (own) {
        t.start_date = own.start;
        t.duration = own.duration;
        t.end_date = gantt.calculateEndDate({ start_date: own.start, duration: own.duration });
      }
      gantt.updateTask(id);
    }
  };

  /** A dependency between a task and its own parent means nothing; drop it. */
  const dropLinksWith = (id: Id, other: Id) => {
    if (isRoot(other)) return;
    for (const l of gantt.getLinks())
      if ((l.source == id && l.target == other) || (l.source == other && l.target == id)) gantt.deleteLink(l.id);
  };

  /** Re-save every child of a branch so sort_order matches what's on screen. */
  const resaveBranch = (parent: Id) => {
    for (const child of gantt.getChildren(parent)) gantt.updateTask(child);
  };

  const move = (id: Id, index: number, newParent: Id) => {
    const oldParent = gantt.getParent(id);
    // Expand first: a row moving into a collapsed parent is briefly hidden,
    // which would close an open name field on it.
    if (!isRoot(newParent)) gantt.open(newParent);
    gantt.moveTask(id, index, newParent);
    dropLinksWith(id, newParent);
    syncType(newParent);
    syncType(oldParent);
    resaveBranch(newParent);
    if (oldParent != newParent) resaveBranch(oldParent);
  };

  const current = (id?: Id) => id ?? (gantt.getSelectedId() as Id | null) ?? null;

  const api: HierarchyApi = {
    indent(id) {
      const t = current(id);
      if (t == null || !gantt.isTaskExists(t)) return false;
      const prev = gantt.getPrevSibling(t);
      if (prev == null || !gantt.isTaskExists(prev)) return false; // first in its branch: nowhere to go
      move(t, gantt.getChildren(prev).length, prev);
      return true;
    },
    outdent(id) {
      const t = current(id);
      if (t == null || !gantt.isTaskExists(t)) return false;
      const parent = gantt.getParent(t);
      if (isRoot(parent)) return false; // already top level
      move(t, gantt.getTaskIndex(parent) + 1, gantt.getParent(parent));
      return true;
    },
  };

  // Other ways the tree changes: dragging rows, adding a subtask, deleting.
  let dragFrom: Id | null = null;
  gantt.attachEvent("onRowDragStart", (id: Id) => {
    dragFrom = gantt.getParent(id);
    return true;
  });
  gantt.attachEvent("onRowDragEnd", (id: Id) => {
    const to = gantt.getParent(id);
    syncType(to);
    if (dragFrom !== null && dragFrom != to) {
      syncType(dragFrom);
      resaveBranch(dragFrom);
    }
    dragFrom = null;
  });
  gantt.attachEvent("onAfterTaskAdd", (id: Id) => {
    syncType(gantt.getParent(id));
  });
  // Data saved before summaries existed (or imported) may have parents stored
  // as plain tasks: fix them up once a project is loaded.
  gantt.attachEvent("onParse", () => {
    setTimeout(() => gantt.eachTask((t: any) => syncType(t.id)));
  });
  gantt.attachEvent("onAfterTaskDelete", (_id: Id, task: any) => {
    // the parent may already be gone if it was deleted along with this task
    setTimeout(() => syncType(task.parent));
  });

  // Tab / Shift+Tab on a selected row (when not typing in the inline field).
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== "Tab" || e.altKey || e.ctrlKey || e.metaKey) return;
    if (gantt.ext.inlineEditors?.isVisible?.()) return; // the field handles its own Tab
    if (gantt.getSelectedId() == null) return;
    const target = e.target as HTMLElement | null;
    if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
    e.preventDefault();
    if (e.shiftKey) api.outdent();
    else api.indent();
  };
  document.addEventListener("keydown", onKey, true);

  return {
    ...api,
    // Explicit cleanup (called from the component's unmount): without it, every
    // remount (dev hot-reload, StrictMode) would leave a stale Tab listener behind.
    dispose: () => document.removeEventListener("keydown", onKey, true),
  };
}
