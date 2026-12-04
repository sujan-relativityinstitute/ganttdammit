import { inRegion, isOtherRegion, regionName, workEnd } from "./calendar";
/**
 * In-memory project model. Pure TypeScript: no UI, no library.
 *
 * Dates are local midnights; a task covers [start, end) where `duration` counts
 * working days (calendar.ts) and `end` is the day after the last one.
 * A task with subtasks is a *summary*: its displayed span is computed from its
 * subtasks, while its own start/duration are kept (and come back if it stops
 * being a summary).
 */

export type Id = string;

/** 0 finish-to-start, 1 start-to-start, 2 finish-to-finish, 3 start-to-finish */
export type LinkType = 0 | 1 | 2 | 3;
export const FS: LinkType = 0;
export const SS: LinkType = 1;
export const FF: LinkType = 2;
export const SF: LinkType = 3;

export interface Task {
  id: Id;
  parentId: Id | null;
  text: string;
  start: Date;
  /**
   * Where the user last put the task. `start` can be later than this when a
   * dependency pushed it; removing that dependency lets it go back here.
   */
  planned: Date;
  duration: number; // working days; 0 = a milestone (a point in time at the end of its start day)
  progress: number; // 0..1; a summary's is rolled up from its subtasks (see rollupProgress)
  /** Progress before it was ticked done, restored when unticked; null when not ticked via the checkbox. */
  progressBefore: number | null;
  /**
   * On a summary ticked done: every plain task inside as it was at that moment
   * (progress `p`, its own tick memory `b`), restored when the summary is unticked.
   */
  doneSnapshot: Record<Id, { p: number; b: number | null }> | null;
  sortOrder: number;
  isOpen: boolean;
  owner: string | null;
  /** Palette key ("blue", "teal", …) chosen for this task, or null to follow its phase. */
  color: string | null;
  /** Region id set on a group (its tasks follow it), or null to follow the group it's in. See regionOf. */
  region: string | null;
  /** The dates saved by "Set baseline" (end exclusive), to compare the plan against; null if it wasn't in the baseline. Plain tasks only. */
  baseline: { start: Date; end: Date; at?: Date } | null; // at: the day "Set baseline" was used
  /** A milestone pinned to its date: dependencies can't push it; running past it shows as an overrun. */
  pinned: boolean;
}

export interface Link {
  id: Id;
  source: Id;
  target: Id;
  type: LinkType;
  lag: number; // days
}

export interface Project {
  tasks: Readonly<Record<Id, Task>>;
  links: Readonly<Record<Id, Link>>;
}

export const emptyProject = (): Project => ({ tasks: {}, links: {} });

// ---- dates -------------------------------------------------------------------

export const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
export const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
/** Whole days from a to b (DST-safe). */
export const daysBetween = (a: Date, b: Date) =>
  Math.round((startOfDay(b).getTime() - startOfDay(a).getTime()) / 86_400_000);
/** Exclusive end: the day after the last working day (durations count working days; see calendar.ts). */
export const endOf = (t: { start: Date; duration: number }) => workEnd(t.start, t.duration);

// ---- tree queries --------------------------------------------------------------

export function childrenOf(p: Project, parentId: Id | null): Task[] {
  return Object.values(p.tasks)
    .filter((t) => t.parentId === parentId)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
}

export const hasChildren = (p: Project, id: Id) => Object.values(p.tasks).some((t) => t.parentId === id);

/**
 * A milestone is a plain task with zero duration: a point in time at the end
 * of its date. Its span is that one day, so summaries include it and tasks
 * that follow it start the next working day.
 */
export const isMilestone = (p: Project, id: Id) => p.tasks[id]?.duration === 0 && !hasChildren(p, id);

export function ancestorsOf(p: Project, id: Id): Id[] {
  const out: Id[] = [];
  let cur = p.tasks[id]?.parentId ?? null;
  while (cur) {
    out.push(cur);
    cur = p.tasks[cur]?.parentId ?? null;
  }
  return out;
}

export function descendantsOf(p: Project, id: Id): Id[] {
  const out: Id[] = [];
  const walk = (pid: Id) => {
    for (const c of childrenOf(p, pid)) {
      out.push(c.id);
      walk(c.id);
    }
  };
  walk(id);
  return out;
}

export const isAncestor = (p: Project, ancestor: Id, id: Id) => ancestorsOf(p, id).includes(ancestor);

/**
 * The region a task counts its days in: the nearest region set on it or a group it's in
 * (regions are set on groups), or null for the default region.
 */
export function regionOf(p: Project, id: Id | null): string | null {
  for (let t = id ? p.tasks[id] : undefined, n = 0; t && n < 1000; t = t.parentId ? p.tasks[t.parentId] : undefined, n++)
    if (t.region) return t.region;
  return null;
}
/**
 * Whether the plan uses regions at all: some group is set to a region other than the default.
 * Until then region names stay out of the way (timeline names, exports).
 */
export const usesRegions = (p: Project) => Object.values(p.tasks).some((t) => isOtherRegion(t.region));
/** A group's name with its region after it, "Assembly (TW)", when `on` (see usesRegions); plain tasks keep their name. */
export const nameWithRegion = (p: Project, id: Id, on: boolean): string => {
  const t = p.tasks[id];
  if (!t) return "";
  return on && hasChildren(p, id) ? `${t.text} (${regionName(regionOf(p, id))})` : t.text;
};
/** Run date maths for task `id` in its own region (calendar.ts). */
export const inTaskRegion = <T,>(p: Project, id: Id | null, fn: () => T): T => inRegion(regionOf(p, id), fn);

/** Displayed span: own dates for a plain task, min..max of subtasks for a summary. */
export function spanOf(p: Project, id: Id): { start: Date; end: Date } {
  const t = p.tasks[id];
  const kids = childrenOf(p, id);
  if (!kids.length) return { start: t.start, end: inTaskRegion(p, id, () => endOf(t)) };
  let start: Date | null = null;
  let end: Date | null = null;
  for (const k of kids) {
    const s = spanOf(p, k.id);
    if (!start || s.start < start) start = s.start;
    if (!end || s.end > end) end = s.end;
  }
  return { start: start!, end: end! };
}

/**
 * Where a task was placed, before its links pushed it: its planned start, and that plus its length
 * (in its region's working days). A group's spans its tasks' planned dates.
 */
export function plannedSpanOf(p: Project, id: Id): { start: Date; end: Date } {
  const t = p.tasks[id];
  const kids = childrenOf(p, id);
  if (!kids.length) return { start: t.planned, end: inTaskRegion(p, id, () => endOf({ start: t.planned, duration: t.duration })) };
  let start: Date | null = null;
  let end: Date | null = null;
  for (const k of kids) {
    const s = plannedSpanOf(p, k.id);
    if (!start || s.start < start) start = s.start;
    if (!end || s.end > end) end = s.end;
  }
  return { start: start!, end: end! };
}

/**
 * Progress shown for a task: its own for a plain task; for a summary, its
 * subtasks' progress weighted by their working-day length.
 */
/**
 * A group's percent done: its plain tasks' done time over their total time (working days), so a
 * long task counts for more than a short one; milestones carry no weight. `live` overrides one
 * task's progress, e.g. while its handle is being dragged.
 */
export function rollupProgress(p: Project, id: Id, live?: { id: Id; value: number } | null): number {
  if (!hasChildren(p, id)) return live?.id === id ? live.value : p.tasks[id]?.progress ?? 0;
  let done = 0, total = 0;
  for (const c of descendantsOf(p, id)) {
    if (hasChildren(p, c)) continue;
    const t = p.tasks[c];
    const w = t.duration; // milestones (0) carry no weight
    done += w * (live?.id === c ? live.value : t.progress);
    total += w;
  }
  return total ? done / total : 0;
}

/** Every plain task under `id` (or `id` itself if it has no subtasks). */
export const leavesOf = (p: Project, id: Id): Id[] =>
  hasChildren(p, id) ? descendantsOf(p, id).filter((c) => !hasChildren(p, c)) : [id];

/** Done = 100%: a plain task, or every plain task in a summary. */
export const isDone = (p: Project, id: Id) => leavesOf(p, id).every((c) => p.tasks[c]?.progress === 1);

export interface Row {
  task: Task;
  level: number;
  isSummary: boolean;
}

/** Rows as shown in the tasklist: depth-first, skipping children of collapsed summaries. */
export function visibleRows(p: Project): Row[] {
  const rows: Row[] = [];
  const walk = (parentId: Id | null, level: number) => {
    for (const t of childrenOf(p, parentId)) {
      const isSummary = hasChildren(p, t.id);
      rows.push({ task: t, level, isSummary });
      if (isSummary && t.isOpen) walk(t.id, level + 1);
    }
  };
  walk(null, 0);
  return rows;
}

/** Every row in outline order, collapsed groups' contents included (for search). */
export function outlineRows(p: Project): Row[] {
  const rows: Row[] = [];
  const walk = (parentId: Id | null, level: number) => {
    for (const t of childrenOf(p, parentId)) {
      const isSummary = hasChildren(p, t.id);
      rows.push({ task: t, level, isSummary });
      if (isSummary) walk(t.id, level + 1);
    }
  };
  walk(null, 0);
  return rows;
}

/** Search: a task's name or owner contains `q`, ignoring case and accents. */
const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
export function findTasks(p: Project, q: string): Id[] {
  const needle = fold(q.trim());
  if (!needle) return [];
  return outlineRows(p)
    .filter((r) => fold(r.task.text).includes(needle) || (!!r.task.owner && fold(r.task.owner).includes(needle)))
    .map((r) => r.task.id);
}

export const incomingLinks = (p: Project, id: Id) => Object.values(p.links).filter((l) => l.target === id);
export const outgoingLinks = (p: Project, id: Id) => Object.values(p.links).filter((l) => l.source === id);

// ---- editing: copy-on-write draft that records what changed ---------------------

export interface Diff {
  tasks: Set<Id>; // added or changed
  deletedTasks: Set<Id>;
  links: Set<Id>;
  deletedLinks: Set<Id>;
}

export class Draft {
  tasks: Record<Id, Task>;
  links: Record<Id, Link>;
  readonly diff: Diff = { tasks: new Set(), deletedTasks: new Set(), links: new Set(), deletedLinks: new Set() };

  constructor(base: Project) {
    this.tasks = { ...base.tasks };
    this.links = { ...base.links };
  }

  get project(): Project {
    return { tasks: this.tasks, links: this.links };
  }

  task(id: Id): Task {
    const t = this.tasks[id];
    if (!t) throw new Error(`No task ${id}`);
    return t;
  }

  putTask(t: Task) {
    this.tasks[t.id] = t;
    this.diff.tasks.add(t.id);
    this.diff.deletedTasks.delete(t.id);
  }

  /**
   * Change a task. A new `start` also becomes its `planned` start (the user
   * put it there) unless the patch gives `planned` itself, as a dependency
   * push does to keep remembering where the task was.
   */
  updateTask(id: Id, patch: Partial<Task>) {
    const cur = this.task(id);
    if (patch.start && !("planned" in patch) && patch.start.getTime() !== cur.start.getTime())
      patch = { ...patch, planned: patch.start };
    const next = { ...cur, ...patch };
    const changed = (Object.keys(patch) as (keyof Task)[]).some((k) => {
      const a = cur[k];
      const b = next[k];
      return a instanceof Date && b instanceof Date ? a.getTime() !== b.getTime() : a !== b;
    });
    if (changed) this.putTask(next);
  }

  removeTask(id: Id) {
    delete this.tasks[id];
    this.diff.tasks.delete(id);
    this.diff.deletedTasks.add(id);
  }

  putLink(l: Link) {
    this.links[l.id] = l;
    this.diff.links.add(l.id);
    this.diff.deletedLinks.delete(l.id);
  }

  removeLink(id: Id) {
    delete this.links[id];
    this.diff.links.delete(id);
    this.diff.deletedLinks.add(id);
  }

  /** Renumber a branch 0..n in the given order, touching only tasks whose order changed. */
  setOrder(ids: Id[]) {
    ids.forEach((id, i) => this.updateTask(id, { sortOrder: i }));
  }
}

export function edit(base: Project, fn: (d: Draft) => void): { project: Project; diff: Diff } {
  const d = new Draft(base);
  fn(d);
  return { project: d.project, diff: d.diff };
}

export const isEmptyDiff = (d: Diff) =>
  !d.tasks.size && !d.deletedTasks.size && !d.links.size && !d.deletedLinks.size;
