import { durationDays, type ParsedEntry } from "../entry/parseEntry";
import { newId } from "../data/types";
import {
  childrenOf,
  descendantsOf,
  Draft,
  FS,
  hasChildren,
  isAncestor,
  spanOf,
  startOfDay,
  type Id,
  type LinkType,
  type Task,
} from "./project";
import { enforce, linkProblem, relax, type EnforceResult } from "./schedule";
import { addWorkdays, nextWorkday, workdaysBetween, workdaysThrough } from "./calendar";

/**
 * Every change the UI can make, as functions on a Draft. Each one leaves the
 * project consistent: sibling order renumbered, dependencies enforced. Edits
 * that move or remove things re-settle what's downstream (`relax`): each
 * dependent sits as early as its gating tasks allow, but never earlier than
 * where the user last put it.
 */

export const DEFAULT_TASK_NAME = "Task name";
export const DEFAULT_DURATION = 5;

export type OpResult = EnforceResult & { error?: string };

const siblings = (d: Draft, parentId: Id | null) => childrenOf(d.project, parentId).map((t) => t.id);

/** New task in `parentId` at `index` (default: end), defaults applied. Returns its id. */
export function createTask(
  d: Draft,
  opts: { parentId: Id | null; index?: number; start?: Date; id?: Id },
): Id {
  const id = opts.id ?? newId();
  const order = siblings(d, opts.parentId);
  const index = Math.max(0, Math.min(opts.index ?? order.length, order.length));
  d.putTask({
    id,
    parentId: opts.parentId,
    text: DEFAULT_TASK_NAME,
    start: nextWorkday(startOfDay(opts.start ?? new Date())),
    planned: nextWorkday(startOfDay(opts.start ?? new Date())),
    duration: DEFAULT_DURATION,
    progress: 0,
    sortOrder: index,
    isOpen: true,
    owner: null,
  });
  order.splice(index, 0, id);
  d.setOrder(order);
  if (opts.parentId) d.updateTask(opts.parentId, { isOpen: true });
  enforce(d, [id]);
  return id;
}

/** New task right below `id`, same level. */
export function createBelow(d: Draft, id: Id, start?: Date): Id {
  const t = d.task(id);
  const index = siblings(d, t.parentId).indexOf(id) + 1;
  return createTask(d, { parentId: t.parentId, index, start });
}

/** Delete a task with all its subtasks and every link touching them. */
export function deleteTask(d: Draft, id: Id) {
  const t = d.tasks[id];
  if (!t) return;
  const doomed = new Set([id, ...descendantsOf(d.project, id)]);
  const freed: Id[] = [];
  for (const l of Object.values(d.links)) {
    if (!doomed.has(l.source) && !doomed.has(l.target)) continue;
    d.removeLink(l.id);
    if (!doomed.has(l.target)) freed.push(l.target);
  }
  for (const x of doomed) d.removeTask(x);
  d.setOrder(siblings(d, t.parentId));
  // Tasks this one was holding back (directly, or through a summary that
  // just shrank) go back toward where they were.
  return relax(d, t.parentId && d.tasks[t.parentId] ? [...freed, t.parentId] : freed);
}

/** Drop links between a task and its own parent/child: they mean nothing. Returns their targets. */
function dropAncestorLinks(d: Draft, id: Id): Id[] {
  const freed: Id[] = [];
  for (const l of Object.values(d.links)) {
    if (l.source !== id && l.target !== id) continue;
    const other = l.source === id ? l.target : l.source;
    if (isAncestor(d.project, other, id) || isAncestor(d.project, id, other)) {
      d.removeLink(l.id);
      freed.push(l.target);
    }
  }
  return freed;
}

/** Move `id` to `parentId` at `index`. Refuses to move a task into its own subtree. */
export function moveTo(d: Draft, id: Id, parentId: Id | null, index: number): OpResult {
  const t = d.task(id);
  if (parentId === id || (parentId && isAncestor(d.project, id, parentId))) return { error: "Can't move a task into itself." };
  const from = siblings(d, t.parentId).filter((x) => x !== id);
  if (t.parentId !== parentId) d.setOrder(from);
  const to = (t.parentId === parentId ? from : siblings(d, parentId)).filter((x) => x !== id);
  const at = Math.max(0, Math.min(index, to.length));
  to.splice(at, 0, id);
  d.updateTask(id, { parentId });
  d.setOrder(to);
  if (parentId) d.updateTask(parentId, { isOpen: true });
  const freed = dropAncestorLinks(d, id);
  // The old parent may have shrunk, the new one grown: re-settle everything near.
  return relax(d, [id, ...(t.parentId ? [t.parentId] : []), ...(parentId ? [parentId] : []), ...freed]);
}

/**
 * Swap `id` with its sibling above (dir -1) or below (+1), subtree and all.
 * At the top/bottom of its group it stays put (Tab/Shift+Tab change level).
 */
export function moveStep(d: Draft, id: Id, dir: -1 | 1): OpResult {
  const t = d.task(id);
  const sibs = siblings(d, t.parentId);
  const i = sibs.indexOf(id);
  const j = i + dir;
  if (j < 0 || j >= sibs.length) return {};
  return moveTo(d, id, t.parentId, j);
}

/** Make `id` a subtask of the task above it (same level). */
export function indent(d: Draft, id: Id): OpResult {
  const t = d.task(id);
  const sibs = siblings(d, t.parentId);
  const i = sibs.indexOf(id);
  if (i <= 0) return { error: "Nothing above to indent under." };
  const newParent = sibs[i - 1];
  return moveTo(d, id, newParent, siblings(d, newParent).length);
}

/** Move `id` out one level, to just below its current parent. */
export function outdent(d: Draft, id: Id): OpResult {
  const t = d.task(id);
  if (!t.parentId) return { error: "Already at the top level." };
  const parent = d.task(t.parentId);
  const index = siblings(d, parent.parentId).indexOf(parent.id) + 1;
  return moveTo(d, id, parent.parentId, index);
}

/** Apply a parsed quick entry ("Name [start, end|days]") to a task. */
export function applyEntry(d: Draft, id: Id, p: ParsedEntry): OpResult {
  const t = d.task(id);
  const patch: Partial<Task> = {};
  if (p.name) patch.text = p.name;
  if (!p.error) {
    const start = p.start ? nextWorkday(p.start) : t.start;
    if (p.start) patch.start = start;
    const days = durationDays(p, start);
    if (days !== undefined) patch.duration = days; // 0 = milestone
    else if (p.end) {
      if (p.end < start) return { error: "End date is before the task's start date" };
      patch.duration = workdaysThrough(start, p.end);
    }
  }
  d.updateTask(id, patch);
  return relax(d, [id]);
}

/** Problem with a quick entry for this task, or null. (Same checks applyEntry makes.) */
export function entryProblem(d: { tasks: Record<Id, Task> }, id: Id, p: ParsedEntry): string | null {
  if (p.error) return p.error;
  if (p.end && !p.start && p.end < startOfDay(d.tasks[id].start)) return "End date is before the task's start date";
  return null;
}

/** Turn a task into a milestone (◆, zero duration) or back into a 1-day task. Not for summaries. */
export function setMilestone(d: Draft, id: Id, on: boolean): OpResult {
  if (hasChildren(d.project, id)) return { error: "A task with subtasks can't be a milestone." };
  const t = d.task(id);
  if ((t.duration === 0) === on) return {};
  d.updateTask(id, { duration: on ? 0 : 1 });
  return relax(d, [id]);
}

export function setOwner(d: Draft, id: Id, owner: string) {
  d.updateTask(id, { owner: owner.trim() || null });
}

export function setOpen(d: Draft, id: Id, isOpen: boolean) {
  d.updateTask(id, { isOpen });
}

/** Move a task (summary: all its subtasks) so its span starts on `start`. */
export function moveDates(d: Draft, id: Id, start: Date): OpResult {
  const p = d.project;
  const to = nextWorkday(startOfDay(start)); // tasks start on working days
  if (!hasChildren(p, id)) {
    if (to.getTime() === d.task(id).start.getTime()) return {};
    d.updateTask(id, { start: to });
    return relax(d, [id]);
  }
  // Moving a summary shifts every subtask by the same number of working days,
  // carrying each one's remembered position along with it.
  const delta = workdaysBetween(spanOf(p, id).start, to);
  if (!delta) return {};
  const leaves = descendantsOf(p, id).filter((c) => !hasChildren(p, c));
  for (const c of leaves) {
    const t = d.task(c);
    d.updateTask(c, {
      start: addWorkdays(nextWorkday(t.start), delta),
      planned: addWorkdays(nextWorkday(t.planned), delta),
    });
  }
  return relax(d, [id, ...leaves]);
}

/** Change a plain task's start and/or duration (bar resize). */
export function resize(d: Draft, id: Id, start: Date, duration: number): OpResult {
  if (hasChildren(d.project, id)) return { error: "A summary's length comes from its subtasks." };
  // 0 makes it a milestone (typed "0" or the ◆ toggle); drags always give 1+.
  d.updateTask(id, { start: nextWorkday(startOfDay(start)), duration: Math.max(0, Math.round(duration)) });
  return relax(d, [id]);
}

export function addLink(d: Draft, source: Id, target: Id, type: LinkType = FS, lag = 0): OpResult & { id?: Id } {
  const problem = linkProblem(d.project, { source, target, type });
  if (problem) return { error: problem };
  const id = newId();
  d.putLink({ id, source, target, type, lag });
  return { ...enforce(d, [target]), id };
}

/**
 * Remove a dependency. Tasks it had pushed later go back to where they were
 * before (as far as their other dependencies allow), and so does everything
 * downstream of them.
 */
export function deleteLink(d: Draft, id: Id): OpResult {
  const l = d.links[id];
  if (!l) return {};
  d.removeLink(id);
  return relax(d, [l.target]);
}

/**
 * Tasklist drag-reorder: put `id` just before `beforeId` as its sibling, or at
 * the end of the top level when `beforeId` is null.
 */
export function moveBefore(d: Draft, id: Id, beforeId: Id | null): OpResult {
  if (beforeId === id) return {};
  if (!beforeId) return moveTo(d, id, null, Number.MAX_SAFE_INTEGER);
  const before = d.task(beforeId);
  const order = siblings(d, before.parentId).filter((x) => x !== id);
  return moveTo(d, id, before.parentId, order.indexOf(beforeId));
}
