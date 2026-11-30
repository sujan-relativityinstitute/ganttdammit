import { beforeEach, describe, expect, it } from "vitest";
import { setWorkWeek } from "./calendar";

// These tests count calendar days: every day is a working day here (calendar.test.ts covers Mon–Fri).
beforeEach(() => setWorkWeek([true, true, true, true, true, true, true]));
import { History, UNDO_LIMIT, setUndoLevels } from "./history";
import { createTask, deleteTask, moveDates, setOpen } from "./ops";
import { edit, emptyProject, visibleRows, type Draft, type Project } from "./project";

/** A tiny harness: applies edits like useProject does, recording history. */
function harness() {
  const h = new History();
  let p: Project = emptyProject();
  const act = <T,>(fn: (d: Draft) => T, opts: { merge?: boolean; history?: boolean } = {}) => {
    let out!: T;
    const r = edit(p, (d) => (out = fn(d)));
    if (opts.history !== false) h.record(p, r.project, r.diff, opts.merge);
    p = r.project;
    return out;
  };
  const undo = () => { const r = h.undo(p); if (r) p = r.project; return !!r; };
  const redo = () => { const r = h.redo(p); if (r) p = r.project; return !!r; };
  const names = () => visibleRows(p).map((r) => r.task.text);
  return { h, act, undo, redo, names, get p() { return p; } };
}

const D = (m: number, d: number) => new Date(2026, m - 1, d);

describe("undo / redo", () => {
  it("undoes and redoes a sequence", () => {
    const x = harness();
    const a = x.act((d) => createTask(d, { parentId: null, start: D(12, 1) }));
    x.act((d) => d.updateTask(a, { text: "A" }), { merge: true }); // naming merges with adding
    const b = x.act((d) => createTask(d, { parentId: null, start: D(12, 1) }));
    x.act((d) => d.updateTask(b, { text: "B" }), { merge: true });
    x.act((d) => moveDates(d, a, D(12, 5)));
    expect(x.names()).toEqual(["A", "B"]);
    expect(x.undo()).toBe(true); // the move
    expect(x.p.tasks[a].start).toEqual(D(12, 1));
    expect(x.undo()).toBe(true); // B (added + named = one step)
    expect(x.names()).toEqual(["A"]);
    expect(x.undo()).toBe(true);
    expect(x.names()).toEqual([]);
    expect(x.undo()).toBe(false);
    x.redo();
    x.redo();
    expect(x.names()).toEqual(["A", "B"]);
    x.redo();
    expect(x.p.tasks[a].start).toEqual(D(12, 5));
  });

  it(`keeps at most ${UNDO_LIMIT} steps`, () => {
    const x = harness();
    for (let i = 0; i < UNDO_LIMIT + 5; i++) x.act((d) => createTask(d, { parentId: null }));
    let n = 0;
    while (x.undo()) n++;
    expect(n).toBe(UNDO_LIMIT);
    expect(x.names()).toHaveLength(5);
  });

  it("a full history keeps all its steps when an added row is Escaped", () => {
    const x = harness();
    for (let i = 0; i < UNDO_LIMIT; i++) x.act((d) => createTask(d, { parentId: null }));
    const t = x.act((d) => createTask(d, { parentId: null })); // pushes the oldest out...
    x.act((d) => deleteTask(d, t), { merge: true }); // ...Escape drops it: oldest comes back
    expect(x.h.size.undo).toBe(UNDO_LIMIT);
    let n = 0;
    while (x.undo()) n++;
    expect(x.names()).toHaveLength(0);
    expect(n).toBe(UNDO_LIMIT);
  });

  it("a new edit clears redo", () => {
    const x = harness();
    x.act((d) => createTask(d, { parentId: null }));
    x.undo();
    expect(x.h.canRedo).toBe(true);
    x.act((d) => createTask(d, { parentId: null }));
    expect(x.h.canRedo).toBe(false);
  });

  it("add-then-Escape leaves no empty step behind", () => {
    const x = harness();
    x.act((d) => createTask(d, { parentId: null }));
    const t = x.act((d) => createTask(d, { parentId: null }));
    x.act((d) => deleteTask(d, t), { merge: true });
    expect(x.h.size.undo).toBe(1);
  });

  it("undo restores a deleted subtree with its links", () => {
    const x = harness();
    const p = x.act((d) => createTask(d, { parentId: null, start: D(12, 1) }));
    const k = x.act((d) => createTask(d, { parentId: p, start: D(12, 1) }));
    const y = x.act((d) => createTask(d, { parentId: null, start: D(12, 20) }));
    x.act((d) => d.putLink({ id: "L", source: k, target: y, type: 0, lag: 0 }));
    x.act((d) => deleteTask(d, p));
    expect(Object.keys(x.p.tasks)).toEqual([y]);
    x.undo();
    expect(Object.keys(x.p.tasks).sort()).toEqual([p, k, y].sort());
    expect(x.p.links.L).toBeDefined();
  });

  it("changes kept out of history (collapse) survive an undo", () => {
    const x = harness();
    const p = x.act((d) => createTask(d, { parentId: null }));
    x.act((d) => createTask(d, { parentId: p }));
    const other = x.act((d) => createTask(d, { parentId: null }));
    x.act((d) => setOpen(d, p, false), { history: false });
    x.undo(); // removes `other` only
    expect(x.p.tasks[other]).toBeUndefined();
    expect(x.p.tasks[p].isOpen).toBe(false);
  });
});

describe("undo levels setting", () => {
  it("History follows the Preferences setting, and trims when it's lowered", () => {
    const t = harness();
    setUndoLevels(5);
    for (let i = 0; i < 8; i++) t.act((d) => createTask(d, { parentId: null, start: D(12, 1) }));
    expect(t.h.size.undo).toBe(5);
    setUndoLevels(2);
    t.act((d) => createTask(d, { parentId: null, start: D(12, 1) }));
    expect(t.h.size.undo).toBe(2);
    setUndoLevels(UNDO_LIMIT);
  });
});
