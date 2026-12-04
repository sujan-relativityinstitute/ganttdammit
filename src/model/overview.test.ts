import { beforeEach, describe, expect, it } from "vitest";
import { setWorkWeek } from "./calendar";
import { edit, emptyProject, type Id } from "./project";
import { createTask, resize, setPinned, setProgress } from "./ops";
import { buildOverview } from "./overview";

const D = (m: number, d: number) => new Date(2027, m - 1, d);
beforeEach(() => setWorkWeek([true, true, true, true, true, true, true]));

type Draft = Parameters<Parameters<typeof edit>[1]>[0];
const task = (d: Draft, parentId: Id | null, name: string, start: Date, days: number) => {
  const id = createTask(d, { parentId, start });
  resize(d, id, start, days);
  d.updateTask(id, { text: name });
  return id;
};

describe("overview", () => {
  it("a plan with groups: each top-level group is a row, its inner groups and tasks are its bars", () => {
    let g1: Id = "", inner: Id = "", deep: Id = "", ms: Id = "";
    const { project } = edit(emptyProject(), (d) => {
      g1 = task(d, null, "Build", D(3, 1), 1);
      inner = task(d, g1, "Assembly", D(3, 1), 1);
      deep = task(d, inner, "Step 1", D(3, 1), 4); // deeper: rolls up into Assembly
      task(d, inner, "Step 2", D(3, 5), 4);
      task(d, g1, "Review", D(3, 2), 3);
      ms = task(d, g1, "Receipt", D(3, 12), 0);
      setPinned(d, ms, true);
      setProgress(d, deep, 1);
    });
    const rm = buildOverview(project, "My plan");
    expect(rm.rows.map((r) => r.name)).toEqual(["Build"]);
    const row = rm.rows[0];
    expect(row.bars.map((b) => b.name).sort()).toEqual(["Assembly", "Review"]); // no Step 1/2, no milestone bar
    const assembly = row.bars.find((b) => b.id === inner)!;
    expect(assembly.isGroup).toBe(true);
    expect(assembly.start).toEqual(D(3, 1));
    expect(assembly.end).toEqual(D(3, 9));
    expect(assembly.progress).toBeCloseTo(0.5);
    expect(row.lanes).toBe(2); // Review overlaps Assembly
    expect(row.milestones.map((m) => m.id)).toEqual([ms]);
    expect(rm.keyDates).toEqual([expect.objectContaining({ id: ms, name: "Receipt", pinned: true })]);
  });
  it("a flat plan is one row named after the project, packed into as few lines as fit", () => {
    const { project } = edit(emptyProject(), (d) => {
      task(d, null, "A", D(3, 1), 3); // 1–4
      task(d, null, "B", D(3, 2), 3); // overlaps A
      task(d, null, "C", D(3, 4), 2); // starts as A ends: A's line
      task(d, null, "Go live", D(3, 9), 0);
    });
    const rm = buildOverview(project, "My plan");
    expect(rm.rows).toHaveLength(1);
    expect(rm.rows[0].name).toBe("My plan");
    expect(rm.rows[0].lanes).toBe(2);
    const lane = (n: string) => rm.rows[0].bars.find((b) => b.name === n)!.lane;
    expect([lane("A"), lane("B"), lane("C")]).toEqual([0, 1, 0]);
    expect(rm.keyDates.map((k) => k.name)).toEqual(["Go live"]);
  });
  it("loose top-level tasks beside groups get their own row after the groups", () => {
    const { project } = edit(emptyProject(), (d) => {
      const g = task(d, null, "Design", D(3, 1), 1);
      task(d, g, "Sketch", D(3, 1), 2);
      task(d, null, "Kickoff", D(2, 25), 1);
    });
    expect(buildOverview(project, "My plan").rows.map((r) => r.name)).toEqual(["Design", "My plan"]);
  });
  it("milestones that share a name are told apart on the key-dates strip by their row", () => {
    const { project } = edit(emptyProject(), (d) => {
      for (const [g, day] of [["Phase 1", 1], ["Phase 2", 20]] as const) {
        const id = task(d, null, g, D(3, day), 1);
        task(d, id, "Work", D(3, day), 2);
        task(d, id, "Receipt", D(3, day + 5), 0);
      }
    });
    expect(buildOverview(project, "P").keyDates.map((k) => k.name)).toEqual(["Receipt (Phase 1)", "Receipt (Phase 2)"]);
  });
  it("an empty plan has no rows", () => {
    expect(buildOverview(emptyProject(), "P").rows).toEqual([]);
  });
});
