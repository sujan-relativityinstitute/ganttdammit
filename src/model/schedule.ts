import {
  addDays,
  ancestorsOf,
  descendantsOf,
  Draft,
  FF,
  FS,
  hasChildren,
  incomingLinks,
  isMilestone,
  isAncestor,
  outgoingLinks,
  spanOf,
  SF,
  SS,
  type Id,
  type Link,
  type Project,
  inTaskRegion,
} from "./project";
import { addWorkdays, nextWorkday, prevWorkday, workdaysBetween } from "./calendar";

/**
 * Dependency rules. A dependent task may never start (or finish) earlier than
 * its gating task allows:
 *
 *   FS  successor.start >= predecessor.end   + lag
 *   SS  successor.start >= predecessor.start + lag
 *   FF  successor.end   >= predecessor.end   + lag
 *   SF  successor.end   >= predecessor.start + lag
 *
 * Lags count working days, and starts land on working days (calendar.ts).
 *
 * `enforce` only pushes later. `relax` lets pushed tasks come back toward
 * where the user put them when a constraint loosens. Summaries move by
 * shifting all their subtasks.
 */

/** Earliest start `id` may have given its incoming links, or null if unconstrained. */
export function earliestStart(p: Project, id: Id): Date | null {
  // In the task's own region: its start must be one of its working days, lags count them.
  return inTaskRegion(p, id, () => earliestStartHere(p, id));
}
function earliestStartHere(p: Project, id: Id): Date | null {
  let best: Date | null = null;
  for (const l of incomingLinks(p, id)) {
    const start = linkStartHere(p, l);
    if (start && (!best || start > best)) best = start;
  }
  return best;
}

/**
 * A pinned milestone holds its date even when its links would push it later: how many
 * working days past it they reach (0 when they don't, or it isn't pinned).
 */
export function pinOverrun(p: Project, id: Id): number {
  const t = p.tasks[id];
  if (!t?.pinned) return 0;
  const req = earliestStart(p, id);
  return req && req > t.start ? inTaskRegion(p, id, () => workdaysBetween(t.start, req)) : 0;
}

/** The earliest start link `l` alone allows its target (in the target's region), or null if its source is gone. */
export function linkRequiredStart(p: Project, l: Link): Date | null {
  return inTaskRegion(p, l.target, () => linkStartHere(p, l));
}
function linkStartHere(p: Project, l: Link): Date | null {
  const id = l.target;
  if (!p.tasks[l.source] || !p.tasks[id]) return null;
  const pred = spanOf(p, l.source);
  if (isMilestone(p, id)) {
    // A milestone sits at the end of its day, so after a task it lands on
    // that task's last day (finishing Friday → milestone on Friday).
    const at =
      l.type === SS ? nextWorkday(pred.start)
      : l.type === SF ? prevWorkday(addDays(pred.start, -1))
      : addDays(pred.end, -1); // FS / FF: the predecessor's last working day
    return addWorkdays(prevWorkday(at), l.lag);
  }
  // Lags count working days; starts land on working days.
  if (l.type === FS) return addWorkdays(nextWorkday(pred.end), l.lag);
  if (l.type === SS) return addWorkdays(nextWorkday(pred.start), l.lag);
  // FF / SF: our last working day may be no earlier than this one.
  const own = spanOf(p, id);
  const length = workdaysBetween(own.start, own.end); // working days
  const last =
    l.type === FF
      ? addWorkdays(addDays(pred.end, -1), l.lag) // pred.end - 1 is its last working day
      : addWorkdays(nextWorkday(pred.start), l.lag - 1);
  return addWorkdays(prevWorkday(last), -(length - 1));
}

/** Move a task so its span starts at `start`. Returns every task whose dates changed. */
function shiftTo(d: Draft, id: Id, start: Date): Id[] {
  const p = d.project;
  // Shift by working days, so every subtask keeps its weekday rhythm.
  // Counted in its own region, each subtask stepped in its own.
  const delta = inTaskRegion(p, id, () => workdaysBetween(spanOf(p, id).start, nextWorkday(start)));
  if (!delta) return [];
  const leaves = hasChildren(p, id) ? descendantsOf(p, id).filter((c) => !hasChildren(p, c)) : [id];
  // A push moves `start` only: `planned` keeps where the user had it.
  for (const c of leaves)
    inTaskRegion(p, c, () => d.updateTask(c, { start: addWorkdays(nextWorkday(d.task(c).start), delta), planned: d.task(c).planned }));
  return leaves;
}

export interface EnforceResult {
  /** Set if a dependency loop stopped the pass (names a task in it). */
  loopAt?: Id;
}

/**
 * Push everything downstream of `seeds` (and clamp the seeds themselves to
 * their predecessors) until every link is satisfied.
 */
export function enforce(d: Draft, seeds: Iterable<Id>): EnforceResult {
  // Tasks caught in a dependency loop (only possible in old/imported data:
  // linkProblem refuses new loops) are left alone instead of being pushed
  // round and round.
  const looped = tasksInLoops(d.project);
  let loopAt: Id | undefined = looped.values().next().value;
  const queue: Id[] = [];
  const visit = (id: Id) => queue.push(id, ...ancestorsOf(d.project, id));
  const moves = new Map<Id, number>();
  const limit = Math.max(10, Object.keys(d.tasks).length);

  const clamp = (id: Id): boolean => {
    if (!d.tasks[id] || looped.has(id) || d.tasks[id].pinned) return true; // a pinned milestone holds its date (see pinOverrun)
    const req = earliestStart(d.project, id);
    if (!req || req <= spanOf(d.project, id).start) return true;
    const n = (moves.get(id) ?? 0) + 1;
    moves.set(id, n);
    if (n > limit) return false; // backstop: shouldn't happen once loops are excluded
    shiftTo(d, id, req).forEach(visit);
    visit(id);
    return true;
  };

  for (const id of seeds) {
    if (!d.tasks[id]) continue;
    if (!clamp(id)) return { loopAt: id };
    visit(id);
  }
  while (queue.length) {
    const id = queue.shift()!;
    if (!d.tasks[id]) continue;
    for (const l of outgoingLinks(d.project, id)) {
      if (!clamp(l.target)) return { loopAt: l.target };
    }
  }
  return loopAt ? { loopAt } : {};
}

/**
 * Re-settle `seeds` and everything downstream of them after an edit that may
 * have loosened a constraint (a link removed, a gating task moved earlier or
 * shortened): each one goes back to its planned (pre-push) start, then the
 * remaining links push it as far as they require. So dependents follow a
 * gating task back, unless another gating task holds them. Only tasks that
 * had been pushed can move earlier, and never earlier than their planned start.
 */
export function relax(d: Draft, seeds: Iterable<Id>): EnforceResult {
  const p = d.project;
  const looped = tasksInLoops(p);
  const down = new Set<Id>();
  const stack = [...seeds];
  while (stack.length) {
    const id = stack.pop()!;
    if (down.has(id) || !d.tasks[id]) continue;
    down.add(id);
    stack.push(...descendantsOf(p, id), ...influenced(p, id));
  }
  if (!down.size) return {};
  for (const id of down) {
    if (looped.has(id) || hasChildren(p, id)) continue;
    const t = d.task(id);
    if (t.planned < t.start) d.updateTask(id, { start: t.planned, planned: t.planned });
  }
  return enforce(d, down);
}

/**
 * After links into `freed` are removed (a link severed, a gating task deleted):
 *   - a task with other gates left snaps back to the latest of them (never
 *     later than it is now);
 *   - a task with no gates left stays exactly where it is (that becomes its
 *     placed position).
 * Tasks it gates follow it back if it moved (as when a gate is dragged earlier).
 */
export function settleFreed(d: Draft, freed: Iterable<Id>): EnforceResult {
  const moved: Id[] = [];
  for (const id of new Set(freed)) {
    const t = d.tasks[id];
    if (!t || hasChildren(d.project, id)) continue;
    const req = earliestStart(d.project, id);
    if (!req) {
      if (t.planned.getTime() !== t.start.getTime()) d.updateTask(id, { planned: t.start }); // free now: it stays put
      continue;
    }
    const to = req < t.start ? req : t.start; // snap to the latest remaining gate, never later
    if (to.getTime() !== t.start.getTime()) {
      d.updateTask(id, { start: to, planned: t.planned }); // the reverse of a push: keeps where it was placed
      moved.push(id);
    }
  }
  const downstream = moved.flatMap((id) => outgoingLinks(d.project, id).map((l) => l.target));
  return downstream.length ? relax(d, downstream) : enforce(d, moved);
}

/** Tasks whose change can ripple back to themselves (dependency loops). */
export function tasksInLoops(p: Project): Set<Id> {
  const out = new Set<Id>();
  // Only tasks with links can be in a loop; skip the rest cheaply.
  const linked = new Set<Id>();
  for (const l of Object.values(p.links)) linked.add(l.source).add(l.target);
  for (const id of Object.keys(p.tasks)) {
    if (!linked.has(id) && !descendantsOf(p, id).some((c) => linked.has(c))) continue;
    if (influenced(p, id).some((n) => n !== id && reaches(p, n, id))) out.add(id);
  }
  // Moving a summary moves its subtasks, so a summary containing a looped
  // task must be left alone too.
  for (const id of [...out]) for (const a of ancestorsOf(p, id)) out.add(a);
  return out;
}

/**
 * Remove every link that touches a group (a task with subtasks): groups take no
 * dependencies. Returns the targets that were freed, to re-settle them.
 */
export function dropGroupLinks(d: Draft): Id[] {
  const freed: Id[] = [];
  for (const l of Object.values(d.links)) {
    if (!hasChildren(d.project, l.source) && !hasChildren(d.project, l.target)) continue;
    d.removeLink(l.id);
    if (d.tasks[l.target] && !hasChildren(d.project, l.target)) freed.push(l.target);
  }
  return freed;
}

/** Every task in the project, for a whole-project pass (e.g. after loading). */
export const allIds = (p: Project) => Object.keys(p.tasks);

// ---- link validation -------------------------------------------------------------

/**
 * Tasks whose dates can change when `id` moves: its link targets (and every
 * subtask of a summary target), plus its own summaries.
 */
function influenced(p: Project, id: Id): Id[] {
  const out: Id[] = [...ancestorsOf(p, id)];
  for (const l of outgoingLinks(p, id)) {
    out.push(l.target);
    if (p.tasks[l.target]) out.push(...descendantsOf(p, l.target));
  }
  return out;
}

function reaches(p: Project, from: Id, to: Id): boolean {
  const seen = new Set<Id>();
  const stack = [from];
  while (stack.length) {
    const id = stack.pop()!;
    if (id === to) return true;
    if (seen.has(id) || !p.tasks[id]) continue;
    seen.add(id);
    stack.push(...influenced(p, id));
  }
  return false;
}

/** Why a link can't be added, or null if it can. */
export function linkProblem(p: Project, link: Pick<Link, "source" | "target" | "type">): string | null {
  const { source, target } = link;
  if (!p.tasks[source] || !p.tasks[target]) return "Both tasks must exist.";
  if (source === target) return "A task can't depend on itself.";
  // Groups are a visual grouping only: dependencies go between actual tasks.
  if (hasChildren(p, source) || hasChildren(p, target))
    return "Groups don't take dependencies: link a task inside it instead.";
  if (isAncestor(p, source, target) || isAncestor(p, target, source))
    return "A task can't depend on its own parent or subtask.";
  if (Object.values(p.links).some((l) => l.source === source && l.target === target))
    return "Those tasks are already linked.";
  const moved = [target, ...descendantsOf(p, target)];
  if (moved.some((t) => reaches(p, t, source))) return "That link would create a loop.";
  return null;
}
