import { durationDays, type ParsedEntry } from "../entry/parseEntry";
import type { OutlineRow } from "../entry/pasteOutline";
import { newId } from "../data/types";
import {
  childrenOf,
  descendantsOf,
  Draft,
  FS,
  hasChildren,
  isAncestor,
  leavesOf,
  spanOf,
  startOfDay,
  type Id,
  type Link,
  type LinkType,
  type Project,
  type Task,
  inTaskRegion,
  incomingLinks,
} from "./project";
import { dropGroupLinks, earliestStart, enforce, linkProblem, relax, settleFreed, type EnforceResult } from "./schedule";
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
let newTaskDays = DEFAULT_DURATION;
/** Length of a new task, in working days (Preferences → Editing). */
export function setNewTaskDays(n: number) {
  newTaskDays = Number.isInteger(n) && n >= 1 ? n : DEFAULT_DURATION;
}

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
  const start = inTaskRegion(d.project, opts.parentId, () => nextWorkday(startOfDay(opts.start ?? new Date()))); // its group's working days
  d.putTask({
    id,
    parentId: opts.parentId,
    text: DEFAULT_TASK_NAME,
    start,
    planned: start,
    duration: newTaskDays,
    progress: 0,
    progressBefore: null,
    doneSnapshot: null,
    sortOrder: index,
    isOpen: true,
    owner: null,
    color: null,
    region: null,
    baseline: null,
    pinned: false,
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

/**
 * The ⋮ menu's + (and the insert hotkey): a new task chained into the plan.
 *
 * After a plain task `id`: right below it, starting where it ends, gated by it. If a
 * task follows in the nest, the new one gates it (A → B becomes A → new → B). If `id`
 * was the last in its nest, the new task takes over everything `id` gated, so the
 * chain carries on through it (A → X becomes A → new → X).
 *
 * On a group: the new task goes in as the group's last task, chained after the one
 * that was last (the same rules). If that's a group itself, it just starts where that
 * one ends (groups take no dependencies).
 *
 * `replaced`: the links the new task took over, so cancelling the new row can put
 * them back.
 */
export function insertAfter(d: Draft, id: Id): { id: Id; replaced: Link[] } {
  if (hasChildren(d.project, id)) {
    const kids = siblings(d, id);
    const last = kids[kids.length - 1];
    if (!hasChildren(d.project, last)) return insertAfter(d, last);
    return { id: createTask(d, { parentId: id, start: spanOf(d.project, last).end }), replaced: [] };
  }
  const nid = createBelow(d, id, spanOf(d.project, id).end);
  const sibs = siblings(d, d.task(nid).parentId);
  const next = sibs[sibs.indexOf(nid) + 1];
  const replaced: Link[] = [];
  if (next && !hasChildren(d.project, next)) {
    const old = Object.values(d.links).find((l) => l.source === id && l.target === next);
    if (old) {
      replaced.push(old);
      d.removeLink(old.id);
    }
    addLink(d, id, nid);
    addLink(d, nid, next);
  } else if (!next) {
    // Last in its nest: whatever `id` gated, the new task gates now.
    const out = Object.values(d.links).filter((l) => l.source === id);
    for (const l of out) {
      replaced.push(l);
      d.removeLink(l.id);
    }
    addLink(d, id, nid);
    for (const l of out) if (!linkProblem(d.project, { source: nid, target: l.target, type: l.type })) addLink(d, nid, l.target, l.type, l.lag);
  } else addLink(d, id, nid);
  return { id: nid, replaced };
}

/**
 * Before deleting `doomed`: the finish-to-start links that should bridge the
 * gap, so a chain stays a chain (A → N → B, deleting N, gives A → B). From each
 * outside task gating a doomed one, follow links through doomed tasks to the
 * outside tasks they gate.
 */
function bridges(d: Draft, doomed: Set<Id>): [Id, Id][] {
  const out: [Id, Id][] = [];
  const links = Object.values(d.links);
  for (const l of links) {
    if (doomed.has(l.source) || !doomed.has(l.target) || l.type !== FS) continue;
    const seen = new Set<Id>();
    const stack = [l.target];
    while (stack.length) {
      const x = stack.pop()!;
      if (seen.has(x)) continue;
      seen.add(x);
      for (const m of links) {
        if (m.source !== x || m.type !== FS) continue;
        if (doomed.has(m.target)) stack.push(m.target);
        else out.push([l.source, m.target]);
      }
    }
  }
  return out;
}
/** Add the bridging links found by `bridges`, where still allowed. */
function addBridges(d: Draft, pairs: [Id, Id][]) {
  for (const [a, b] of pairs) if (d.tasks[a] && d.tasks[b] && !linkProblem(d.project, { source: a, target: b, type: FS })) addLink(d, a, b);
}

/** Delete a task with all its subtasks and every link touching them (a chain through it is bridged). */
export function deleteTask(d: Draft, id: Id) {
  const t = d.tasks[id];
  if (!t) return;
  const doomed = new Set([id, ...descendantsOf(d.project, id)]);
  const bridge = bridges(d, doomed);
  const freed: Id[] = [];
  for (const l of Object.values(d.links)) {
    if (!doomed.has(l.source) && !doomed.has(l.target)) continue;
    d.removeLink(l.id);
    if (!doomed.has(l.target)) freed.push(l.target);
  }
  for (const x of doomed) d.removeTask(x);
  d.setOrder(siblings(d, t.parentId));
  addBridges(d, bridge);
  // Tasks this one was holding back (directly, or through a summary that
  // just shrank) go back toward where they were.
  settleFreed(d, freed);
  return t.parentId && d.tasks[t.parentId] ? relax(d, [t.parentId]) : {};
}

/**
 * Delete several tasks at once (each with its subtasks) and every link touching
 * them. Tasks they were holding back go back toward where they were. One edit,
 * so a single undo restores everything exactly. Returns how many tasks went.
 */
export function deleteMany(d: Draft, ids: Iterable<Id>): number {
  const doomed = new Set<Id>();
  for (const id of ids) {
    if (!d.tasks[id]) continue;
    doomed.add(id);
    for (const c of descendantsOf(d.project, id)) doomed.add(c);
  }
  if (!doomed.size) return 0;
  const bridge = bridges(d, doomed);
  const parents = new Set<Id | null>();
  for (const id of doomed) {
    const p = d.task(id).parentId;
    if (!p || !doomed.has(p)) parents.add(p);
  }
  const freed: Id[] = [];
  for (const l of Object.values(d.links)) {
    if (!doomed.has(l.source) && !doomed.has(l.target)) continue;
    d.removeLink(l.id);
    if (!doomed.has(l.target)) freed.push(l.target);
  }
  for (const id of doomed) d.removeTask(id);
  for (const p of parents) d.setOrder(siblings(d, p));
  addBridges(d, bridge);
  settleFreed(d, freed);
  relax(d, [...parents].filter((p): p is Id => !!p && !!d.tasks[p]));
  return doomed.size;
}

/**
 * `group` just became a group with `child` as its first subtask: its links move
 * to the child. A gate into the group (A → group) becomes A → child, and a link
 * out of it (group → B) becomes child → B. A link that wouldn't be allowed on
 * the child (a loop, a duplicate) is left for dropGroupLinks to remove.
 */
function handOverLinks(d: Draft, group: Id, child: Id) {
  for (const l of Object.values(d.links)) {
    if (l.source !== group && l.target !== group) continue;
    const moved = l.target === group ? { ...l, target: child } : { ...l, source: child };
    d.removeLink(l.id);
    if (!linkProblem(d.project, moved)) d.putLink(moved);
    else d.putLink(l); // put it back; dropGroupLinks takes it away with the rest
  }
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
  // Is the new parent about to become a group (its first subtask)? Then its links
  // move to this task below: groups take no dependencies, but its gates still apply.
  const becomesGroup = !!parentId && !hasChildren(d.project, parentId);
  const to = (t.parentId === parentId ? from : siblings(d, parentId)).filter((x) => x !== id);
  const at = Math.max(0, Math.min(index, to.length));
  to.splice(at, 0, id);
  d.updateTask(id, { parentId });
  d.setOrder(to);
  if (parentId) d.updateTask(parentId, { isOpen: true });
  const freed = dropAncestorLinks(d, id);
  if (becomesGroup) handOverLinks(d, parentId!, id);
  // Anything still on a group (couldn't be handed over) goes: groups take no dependencies.
  freed.push(...dropGroupLinks(d));
  // The old parent may have shrunk, the new one grown: re-settle everything near.
  settleFreed(d, freed);
  return relax(d, [id, ...(t.parentId ? [t.parentId] : []), ...(parentId ? [parentId] : [])]);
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

/** The selected tasks that aren't inside another selected task, in outline order. */
function selectionRoots(d: Draft, ids: Iterable<Id>): Id[] {
  const set = new Set([...ids].filter((id) => d.tasks[id]));
  const out: Id[] = [];
  const walk = (parent: Id | null) => {
    for (const t of childrenOf(d.project, parent)) {
      if (set.has(t.id)) out.push(t.id); // its subtree moves with it
      else walk(t.id);
    }
  };
  walk(null);
  return out;
}

/**
 * Tab on several tasks: each moves under the nearest *unselected* task above
 * it at its level, so a selected run lands together, in order, in one parent.
 */
export function indentMany(d: Draft, ids: Iterable<Id>): OpResult {
  const roots = selectionRoots(d, ids);
  const set = new Set(roots);
  let last: OpResult = {}, moved = 0;
  for (const id of roots) {
    const t = d.task(id);
    const sibs = siblings(d, t.parentId);
    const above = sibs.slice(0, sibs.indexOf(id)).reverse().find((s) => !set.has(s));
    if (!above) continue;
    last = moveTo(d, id, above, siblings(d, above).length);
    moved++;
  }
  return moved ? last : { error: "Nothing above to indent under." };
}

/** Shift+Tab on several tasks: each moves out one level, keeping their order. */
export function outdentMany(d: Draft, ids: Iterable<Id>): OpResult {
  // Bottom-up, so each lands just below its old parent above the ones already moved.
  const roots = selectionRoots(d, ids).filter((id) => d.task(id).parentId).reverse();
  let last: OpResult = {};
  for (const id of roots) last = outdent(d, id);
  return roots.length ? last : { error: "Already at the top level." };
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
  return inTaskRegion(d.project, id, () => applyEntryHere(d, id, p));
}
function applyEntryHere(d: Draft, id: Id, p: ParsedEntry): OpResult {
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
  d.updateTask(id, { duration: on ? 0 : 1, ...(on ? {} : { pinned: false }) }); // only a milestone can be pinned
  return relax(d, [id]);
}

/**
 * Pin a milestone to its date (dependencies can't push it; running past it shows as an
 * overrun, schedule.pinOverrun), or unpin it (it's pushed as usual again).
 */
export function setPinned(d: Draft, id: Id, on: boolean): OpResult {
  const t = d.task(id);
  if (on && (t.duration !== 0 || hasChildren(d.project, id))) return { error: "Only a milestone can be pinned." };
  if (t.pinned === on) return {};
  d.updateTask(id, { pinned: on });
  return on ? {} : enforce(d, [id]);
}

/** Set a plain task's progress (0..1, whole percents). Summaries roll up from their subtasks. */
export function setProgress(d: Draft, id: Id, progress: number): OpResult {
  if (hasChildren(d.project, id)) return { error: "A summary's progress comes from its subtasks." };
  // A value set by hand is the new truth: forget what a tick would have restored.
  d.updateTask(id, { progress: Math.max(0, Math.min(1, Math.round(progress * 100) / 100)), progressBefore: null });
  return {};
}

/**
 * The done checkbox.
 *
 * A plain task: ticking remembers its progress and sets 100%; unticking puts
 * that back (0% if it was never ticked, e.g. set to 100% by hand).
 *
 * A summary: ticking sets every plain task inside to 100% and keeps a
 * snapshot of each as it was at that moment, including its own tick memory,
 * on the summary. Unticking restores that snapshot, so tasks that were already
 * ticked stay ticked and the rest get their earlier progress back. A task
 * changed by hand since (no longer 100%) keeps its new value. Nested summaries
 * keep their own snapshots.
 */
export function setDone(d: Draft, id: Id, done: boolean) {
  const leaves = leavesOf(d.project, id);
  const summary = hasChildren(d.project, id);
  if (done) {
    if (summary) {
      const snap: Record<Id, { p: number; b: number | null }> = {};
      for (const c of leaves) snap[c] = { p: d.task(c).progress, b: d.task(c).progressBefore };
      d.updateTask(id, { doneSnapshot: snap });
    }
    for (const c of leaves) {
      const t = d.task(c);
      if (t.progress === 1) continue; // already done: keep its own memory
      d.updateTask(c, { progressBefore: t.progressBefore ?? t.progress, progress: 1 });
    }
    return;
  }
  const snap = summary ? d.task(id).doneSnapshot : null;
  if (summary) d.updateTask(id, { doneSnapshot: null });
  for (const c of leaves) {
    const t = d.task(c);
    if (t.progress !== 1) continue; // changed by hand since: keep it
    const s = snap?.[c];
    if (s) d.updateTask(c, { progress: s.p, progressBefore: s.b });
    else d.updateTask(c, { progress: t.progressBefore ?? 0, progressBefore: null });
  }
}

/** Set a task's colour (palette key), or null to follow its phase. */
export function setColor(d: Draft, id: Id, color: string | null) {
  d.updateTask(id, { color });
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
  const to = inTaskRegion(p, id, () => nextWorkday(startOfDay(start))); // tasks start on working days (their region's)
  if (!hasChildren(p, id)) {
    if (to.getTime() === d.task(id).start.getTime()) return {};
    d.updateTask(id, { start: to });
    return relax(d, [id]);
  }
  // Moving a summary shifts every subtask by the same number of working days (counted in
  // the summary's region, stepped in each subtask's own), carrying each one's remembered
  // position along with it.
  return shiftMany(d, [id], inTaskRegion(p, id, () => workdaysBetween(spanOf(p, id).start, to)));
}

/**
 * Shift several tasks together by `delta` working days (negative: earlier), as one edit. A group
 * brings everything inside it, so a task inside a selected group moves once, not twice. Each task
 * steps in its own region's working days. Links still rule: a task can't go before what gates it,
 * and what it gates is pushed later as needed.
 *
 * Where a task was placed (its remembered start) moves with it when everything gating it moves
 * too, so it keeps its place relative to them. A task gated from outside the moved set moves from
 * where it actually is, taking that as where it's now placed: shifting it is a deliberate move,
 * like dragging it (else one held at its gate would shift its remembered start, still behind the
 * gate, and snap straight back). Only when moving later: see below.
 */
export function shiftMany(d: Draft, ids: Id[], delta: number): OpResult {
  const p = d.project;
  if (!delta) return {};
  const leaves = new Set<Id>();
  for (const id of ids) {
    if (!p.tasks[id]) continue;
    if (hasChildren(p, id)) for (const c of descendantsOf(p, id)) { if (!hasChildren(p, c)) leaves.add(c); }
    else leaves.add(id);
  }
  for (const c of leaves) {
    const t = d.task(c);
    // (Earlier, its remembered start just steps back too: it can't pass the gate anyway, and
    // keeping where it was placed lets it follow the gate back later.)
    const outside = delta > 0 && incomingLinks(p, c).some((l) => !leaves.has(l.source));
    inTaskRegion(p, c, () => {
      const start = addWorkdays(nextWorkday(t.start), delta);
      d.updateTask(c, { start, planned: outside ? start : addWorkdays(nextWorkday(t.planned), delta) });
    });
  }
  return relax(d, [...leaves]);
}

/**
 * Put a group (and so every task in it that doesn't sit in a group of its own region) in
 * region `region`, or null to follow the group it's in. Durations keep their working days,
 * now counted in the new region; starts that land on its days off move to its next
 * working day, and dependents follow.
 */
export function setRegion(d: Draft, id: Id, region: string | null): OpResult {
  if (!hasChildren(d.project, id)) return { error: "Regions are set on groups." };
  if ((d.task(id).region ?? null) === region) return {};
  d.updateTask(id, { region });
  const leaves = descendantsOf(d.project, id).filter((c) => !hasChildren(d.project, c));
  for (const c of leaves) {
    const t = d.task(c);
    inTaskRegion(d.project, c, () => {
      const start = nextWorkday(t.start), planned = nextWorkday(t.planned);
      if (start.getTime() !== t.start.getTime() || planned.getTime() !== t.planned.getTime()) d.updateTask(c, { start, planned });
    });
  }
  return relax(d, leaves);
}

/** Change a plain task's start and/or duration (bar resize). */
export function resize(d: Draft, id: Id, start: Date, duration: number): OpResult {
  if (hasChildren(d.project, id)) return { error: "A summary's length comes from its subtasks." };
  // 0 makes it a milestone (typed "0" or the ◆ toggle); drags always give 1+.
  d.updateTask(id, { start: inTaskRegion(d.project, id, () => nextWorkday(startOfDay(start))), duration: Math.max(0, Math.round(duration)) });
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
 * Remove a dependency. The task it gated snaps back to its latest remaining
 * gate, or, with none left, stays where it is (see settleFreed).
 */
export function deleteLink(d: Draft, id: Id): OpResult {
  const l = d.links[id];
  if (!l) return {};
  d.removeLink(id);
  return settleFreed(d, [l.target]);
}

/**
 * Change a dependency's kind and/or lag (whole working days; negative overlaps the two). The task it
 * gates follows the edit: pushed later if the link now asks more; if less, it snaps to the earliest
 * its links allow (even before where it was placed: editing the link says where it should go).
 */
export function updateLink(d: Draft, id: Id, patch: { type?: LinkType; lag?: number }): OpResult {
  const l = d.links[id];
  if (!l) return {};
  const type = patch.type ?? l.type;
  const lag = Math.round(patch.lag ?? l.lag ?? 0);
  if (type === l.type && lag === (l.lag ?? 0)) return {};
  d.putLink({ ...l, type, lag });
  // Asking less (a smaller lag, an overlap, another kind): the task snaps to what its links now
  // allow, as when one of its links is removed; asking more pushes it.
  const req = earliestStart(d.project, l.target);
  if (req && req < d.task(l.target).start) return settleFreed(d, [l.target]);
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

// ---- copy / paste -----------------------------------------------------------------------

/** A copied set of tasks: snapshots in outline order, plus the links among them. */
export interface Clip {
  tasks: Task[];
  links: { source: Id; target: Id; type: LinkType; lag: number }[];
}

/**
 * Copy `ids` (a selected super-task brings everything inside it). Only links
 * between copied tasks are kept; links to or from anything else are dropped.
 */
export function copyTasks(p: Project, ids: Iterable<Id>): Clip {
  const take = new Set<Id>();
  for (const id of ids) {
    if (!p.tasks[id]) continue;
    take.add(id);
    for (const c of descendantsOf(p, id)) take.add(c);
  }
  // Outline order, so pasting keeps the same sequence and nesting.
  const order: Id[] = [];
  const walk = (parent: Id | null) => {
    for (const t of childrenOf(p, parent)) {
      if (take.has(t.id)) order.push(t.id);
      walk(t.id);
    }
  };
  walk(null);
  return {
    tasks: order.map((id) => ({ ...p.tasks[id] })),
    links: Object.values(p.links)
      .filter((l) => take.has(l.source) && take.has(l.target))
      .map(({ source, target, type, lag }) => ({ source, target, type, lag })),
  };
}

/**
 * Paste a Clip right after `afterId`, as its siblings (at the end of the top
 * level when null). Copied tasks keep their nesting, dates, lengths, owners and
 * progress, and recolour automatically for where they land; links among them are recreated. Returns the new ids
 * of the pasted top-level tasks.
 */
export function pasteTasks(d: Draft, clip: Clip, afterId: Id | null): Id[] {
  if (!clip.tasks.length) return [];
  const inClip = new Set(clip.tasks.map((t) => t.id));
  const idMap = new Map(clip.tasks.map((t) => [t.id, newId()])); // old id → new id
  const after = afterId && d.tasks[afterId] ? d.task(afterId) : null;
  const parent = after ? after.parentId : null;
  const order = siblings(d, parent);
  let at = after ? order.indexOf(after.id) + 1 : order.length;
  const roots: Id[] = [];
  for (const t of clip.tasks) {
    const isRoot = !t.parentId || !inClip.has(t.parentId);
    const id = idMap.get(t.id)!;
    // A ticked summary's snapshot names the originals' ids: copies start without one.
    // Copies also go back to automatic colour, so they take on the colours of where they land.
    d.putTask({ ...t, id, parentId: isRoot ? parent : idMap.get(t.parentId!)!, doneSnapshot: null, color: null, baseline: null }); // copies weren't in the baseline
    if (isRoot) {
      order.splice(at++, 0, id);
      roots.push(id);
    }
  }
  d.setOrder(order);
  if (parent) d.updateTask(parent, { isOpen: true });
  for (const l of clip.links) {
    const source = idMap.get(l.source), target = idMap.get(l.target);
    if (source && target) d.putLink({ id: newId(), source, target, type: l.type, lag: l.lag });
  }
  enforce(d, [...idMap.values()]);
  return roots;
}

// ---- paste-to-timeline ------------------------------------------------------------------

/**
 * Add a pasted outline (entry/pasteOutline.ts) as new tasks, in one go: right after
 * `afterId` as its siblings, or at the end of the plan when null. Nesting follows the rows'
 * levels; a row with rows under it becomes a group (its own dates don't apply).
 *
 * Dates, as when typing a list: a row with a start date goes there, unlinked; every other
 * plain task is chained after the plain task before it in the paste (finish-to-start). The
 * first one follows `afterId` (a group's last plain task), or the plan's last plain task
 * when adding at the end; in an empty plan it starts today. Lengths and end dates apply as
 * typed; otherwise the new-task length. Returns the new top-level ids.
 */
export function addOutline(d: Draft, rows: OutlineRow[], afterId: Id | null, today: Date = new Date()): Id[] {
  if (!rows.length) return [];
  const after = afterId && d.tasks[afterId] ? d.task(afterId) : null;
  const parent = after ? after.parentId : null;
  const order = siblings(d, parent);
  let at = after ? order.indexOf(after.id) + 1 : order.length;
  // what the first undated task follows
  let prev: Id | null = null;
  if (after) prev = leavesOf(d.project, after.id).pop() ?? null; // after a group: its last plain task
  else {
    const leaves: Id[] = [];
    const walk = (p: Id | null) => {
      for (const t of childrenOf(d.project, p)) hasChildren(d.project, t.id) ? walk(t.id) : leaves.push(t.id);
    };
    walk(null);
    prev = leaves[leaves.length - 1] ?? null;
  }
  const ids = rows.map(() => newId());
  const parents: (Id | null)[] = [];
  const stack: Id[] = []; // the open group at each level
  const roots: Id[] = [];
  rows.forEach((r, i) => {
    stack.length = r.level;
    const pid = r.level ? stack[r.level - 1] : parent;
    parents.push(pid);
    stack[r.level] = ids[i];
  });
  const isGroup = (i: number) => rows[i + 1] !== undefined && rows[i + 1].level > rows[i].level;
  const base = startOfDay(today);
  rows.forEach((r, i) => {
    const id = ids[i], pid = parents[i];
    const start = inTaskRegion(d.project, pid, () => nextWorkday(startOfDay(r.entry.start ?? (prev ? spanOf(d.project, prev).end : base))));
    d.putTask({
      id, parentId: pid, text: r.entry.name || DEFAULT_TASK_NAME, start, planned: start, duration: newTaskDays,
      progress: 0, progressBefore: null, doneSnapshot: null, sortOrder: 0, isOpen: true,
      owner: r.owner ?? null, color: null, region: null, baseline: null, pinned: false,
    });
    if (pid === parent) {
      order.splice(at++, 0, id);
      roots.push(id);
    } else d.setOrder([...siblings(d, pid).filter((x) => x !== id), id]);
    if (isGroup(i)) return; // a group: its span comes from what's inside
    if (!r.entry.error) {
      const days = inTaskRegion(d.project, id, () => durationDays(r.entry, start));
      if (days !== undefined) d.updateTask(id, { duration: days });
      else if (r.entry.end && r.entry.end >= start) d.updateTask(id, { duration: inTaskRegion(d.project, id, () => workdaysThrough(start, r.entry.end!)) });
    }
    if (!r.entry.start && prev && d.tasks[prev] && !linkProblem(d.project, { source: prev, target: id, type: FS })) addLink(d, prev, id);
    prev = id;
  });
  d.setOrder(order);
  if (parent) d.updateTask(parent, { isOpen: true });
  enforce(d, ids);
  return roots;
}

// ---- baseline ---------------------------------------------------------------------------

/** "Set baseline": every plain task's dates as they are now become the baseline (replacing any before). */
export function setBaseline(d: Draft, today: Date = new Date()) {
  const at = startOfDay(today);
  for (const t of Object.values(d.tasks)) {
    if (hasChildren(d.project, t.id)) {
      if (t.baseline) d.updateTask(t.id, { baseline: null });
      continue;
    }
    const s = spanOf(d.project, t.id);
    if (t.baseline?.start.getTime() !== s.start.getTime() || t.baseline?.end.getTime() !== s.end.getTime() || t.baseline?.at?.getTime() !== at.getTime())
      d.updateTask(t.id, { baseline: { start: s.start, end: s.end, at } });
  }
}

/** Forget the baseline. */
export function clearBaseline(d: Draft) {
  for (const t of Object.values(d.tasks)) if (t.baseline) d.updateTask(t.id, { baseline: null });
}
