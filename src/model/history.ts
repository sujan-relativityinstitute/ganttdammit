import type { Diff, Id, Link, Project, Task } from "./project";

/** How many steps Undo can go back, by default. */
export const UNDO_LIMIT = 30;
let undoLevels = UNDO_LIMIT;
/** Undo levels (Preferences → Editing); applies to every project's history. */
export function setUndoLevels(n: number) {
  undoLevels = Number.isInteger(n) && n >= 1 ? n : UNDO_LIMIT;
}

interface Entry {
  before: Project;
  after: Project;
  diff: Diff;
}

const emptyDiff = (): Diff => ({ tasks: new Set(), deletedTasks: new Set(), links: new Set(), deletedLinks: new Set() });

const union = (a: Diff, b: Diff): Diff => ({
  tasks: new Set([...a.tasks, ...b.tasks]),
  deletedTasks: new Set([...a.deletedTasks, ...b.deletedTasks]),
  links: new Set([...a.links, ...b.links]),
  deletedLinks: new Set([...a.deletedLinks, ...b.deletedLinks]),
});

const taskIds = (d: Diff) => new Set([...d.tasks, ...d.deletedTasks]);
const linkIds = (d: Diff) => new Set([...d.links, ...d.deletedLinks]);

function same<T extends Task | Link>(a: T | undefined, b: T | undefined): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (Object.keys(a) as (keyof T)[]).every((k) => {
    const x = a[k], y = b[k];
    return x instanceof Date && y instanceof Date ? x.getTime() === y.getTime() : x === y;
  });
}

/**
 * Undo/redo for project edits. Each entry remembers the tasks/links one user
 * action touched, before and after. Undo writes the "before" versions of just
 * those rows onto the *current* project (so changes kept out of history, such
 * as expanding/collapsing, aren't reverted), and returns the diff to save.
 */
export class History {
  private past: Entry[] = [];
  private future: Entry[] = [];
  // The step most recently pushed out by the limit. If the step that pushed it
  // out turns into a no-op and is dropped (add a row, then Escape it), it comes
  // back, so a full history keeps all its real steps.
  private evicted: Entry | null = null;

  /** A fixed limit (tests), or the Preferences setting. */
  constructor(private fixed?: number) {}
  private get limit() {
    return this.fixed ?? undoLevels;
  }

  get canUndo() {
    return this.past.length > 0;
  }
  get canRedo() {
    return this.future.length > 0;
  }
  get size() {
    return { undo: this.past.length, redo: this.future.length };
  }

  /**
   * Record an edit. `merge` folds it into the previous step (e.g. naming a
   * task you just added); a merged step that ends up changing nothing (add a
   * row, then Escape it) is dropped.
   */
  record(before: Project, after: Project, diff: Diff, merge = false) {
    this.future = [];
    const last = this.past[this.past.length - 1];
    if (merge && last) {
      last.after = after;
      last.diff = union(last.diff, diff);
      if (this.isNoop(last)) {
        this.past.pop();
        if (this.evicted) this.past.unshift(this.evicted);
      }
      this.evicted = null;
      return;
    }
    this.past.push({ before, after, diff });
    this.evicted = this.past.length > this.limit ? this.past.shift()! : null;
    while (this.past.length > this.limit) this.past.shift(); // the setting was lowered
  }

  undo(current: Project): { project: Project; diff: Diff } | null {
    this.evicted = null;
    const e = this.past.pop();
    if (!e) return null;
    this.future.push(e);
    return apply(current, e.before, e.diff);
  }

  redo(current: Project): { project: Project; diff: Diff } | null {
    this.evicted = null;
    const e = this.future.pop();
    if (!e) return null;
    this.past.push(e);
    return apply(current, e.after, e.diff);
  }

  private isNoop(e: Entry) {
    for (const id of taskIds(e.diff)) if (!same(e.before.tasks[id], e.after.tasks[id])) return false;
    for (const id of linkIds(e.diff)) if (!same(e.before.links[id], e.after.links[id])) return false;
    return true;
  }
}

/** Put `source`'s version of every row named in `diff` onto `current`. */
function apply(current: Project, source: Project, diff: Diff): { project: Project; diff: Diff } {
  const tasks: Record<Id, Task> = { ...current.tasks };
  const links: Record<Id, Link> = { ...current.links };
  const out = emptyDiff();
  for (const id of taskIds(diff)) {
    const t = source.tasks[id];
    if (t) {
      tasks[id] = t;
      out.tasks.add(id);
    } else if (tasks[id]) {
      delete tasks[id];
      out.deletedTasks.add(id);
    }
  }
  for (const id of linkIds(diff)) {
    const l = source.links[id];
    if (l) {
      links[id] = l;
      out.links.add(id);
    } else if (links[id]) {
      delete links[id];
      out.deletedLinks.add(id);
    }
  }
  return { project: { tasks, links }, diff: out };
}
