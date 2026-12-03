import { beforeEach, describe, expect, it } from "vitest";
import { setWorkWeek } from "./calendar";
import { edit, emptyProject, type Id } from "./project";
import { clearBaseline, copyTasks, createTask, indent, moveDates, pasteTasks, resize, setBaseline } from "./ops";
import { baselineOf, endVariance, hasBaseline, varianceText } from "./baseline";
import { projectFromRows } from "./persist";

const D = (m: number, d: number) => new Date(2027, m - 1, d);
beforeEach(() => setWorkWeek([true, true, true, true, true, true, true]));

function twoTasks() {
  let a: Id = "", b: Id = "";
  const { project } = edit(emptyProject(), (d) => {
    a = createTask(d, { parentId: null, start: D(3, 1) });
    resize(d, a, D(3, 1), 3);
    b = createTask(d, { parentId: null, start: D(3, 10) });
    resize(d, b, D(3, 10), 2);
  });
  return { p: project, a, b };
}

describe("baseline", () => {
  it("Set baseline saves each task's dates; moving one shows how far it ends from them", () => {
    const { p: p0, a, b } = twoTasks();
    const p1 = edit(p0, (d) => setBaseline(d)).project;
    expect(hasBaseline(p1)).toBe(true);
    expect(baselineOf(p1, a)).toEqual({ start: D(3, 1), end: D(3, 4) });
    expect(p1.tasks[a].baseline?.at).toBeInstanceOf(Date); // the day it was set
    expect(endVariance(p1, a)).toBe(0);
    const p2 = edit(p1, (d) => moveDates(d, a, D(3, 5))).project; // 4 days later
    expect(endVariance(p2, a)).toBe(4);
    expect(varianceText(endVariance(p2, a))).toBe("+4d");
    const p3 = edit(p1, (d) => moveDates(d, b, D(3, 8))).project; // 2 days earlier
    expect(varianceText(endVariance(p3, b))).toBe("−2d");
  });
  it("a group's baseline spans its tasks'", () => {
    const { p: p0, b } = twoTasks();
    const p1 = edit(p0, (d) => {
      indent(d, b); // b under a: a becomes a group
      setBaseline(d);
    }).project;
    const group = p1.tasks[b].parentId!;
    expect(baselineOf(p1, group)).toEqual({ start: D(3, 10), end: D(3, 12) });
    expect(p1.tasks[group].baseline).toBeNull(); // only plain tasks keep their own
  });
  it("a task added after the baseline isn't in it; copies aren't either", () => {
    const { p: p0, a } = twoTasks();
    const p1 = edit(p0, (d) => setBaseline(d)).project;
    let c: Id = "";
    const p2 = edit(p1, (d) => {
      c = createTask(d, { parentId: null, start: D(3, 20) });
      pasteTasks(d, copyTasks(d.project, [a]), null);
    }).project;
    expect(endVariance(p2, c)).toBeNull();
    expect(varianceText(endVariance(p2, c))).toBe("");
    expect(Object.values(p2.tasks).filter((t) => t.baseline).length).toBe(2); // just the two originals
  });
  it("Clear baseline forgets it", () => {
    const { p: p0 } = twoTasks();
    const p1 = edit(edit(p0, (d) => setBaseline(d)).project, (d) => clearBaseline(d)).project;
    expect(hasBaseline(p1)).toBe(false);
  });
  it("is read back from stored rows", () => {
    const row = { id: "t", project_id: "P", parent_id: null, text: "T", type: "task" as const, start_date: "2027-03-01 00:00", duration: 3, progress: 0, sort_order: 0, is_open: true, owner: null, created_at: "", updated_at: "", baseline_start: "2027-02-27 00:00", baseline_end: "2027-03-02 00:00", pinned: 1 };
    const p = projectFromRows([row], []);
    expect(p.tasks.t.baseline).toEqual({ start: D(2, 27), end: D(3, 2) });
    expect(p.tasks.t.pinned).toBe(true);
  });
});
