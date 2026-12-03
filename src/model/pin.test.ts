import { beforeEach, describe, expect, it } from "vitest";
import { setWorkWeek } from "./calendar";
import { edit, emptyProject, type Id } from "./project";
import { addLink, createTask, resize, setMilestone, setPinned } from "./ops";
import { pinOverrun } from "./schedule";
import { criticalPath } from "./critical";

const D = (m: number, d: number) => new Date(2027, m - 1, d);
beforeEach(() => setWorkWeek([true, true, true, true, true, true, true]));

/** A (3 days from 3/1, last day 3/3) → Ship, a milestone on 3/5 (two days to spare). */
function base() {
  let a: Id = "", ship: Id = "";
  const { project } = edit(emptyProject(), (d) => {
    a = createTask(d, { parentId: null, start: D(3, 1) });
    resize(d, a, D(3, 1), 3);
    ship = createTask(d, { parentId: null, start: D(3, 5) });
    resize(d, ship, D(3, 5), 0);
    addLink(d, a, ship);
  });
  return { p: project, a, ship };
}

describe("pinned milestones", () => {
  it("a pinned milestone isn't pushed; the overrun is counted instead", () => {
    const { p: p0, a, ship } = base();
    const p1 = edit(p0, (d) => setPinned(d, ship, true)).project;
    expect(p1.tasks[ship].pinned).toBe(true);
    const p2 = edit(p1, (d) => resize(d, a, D(3, 1), 7)).project; // A now ends on 3/7
    expect(p2.tasks[ship].start).toEqual(D(3, 5)); // held
    expect(pinOverrun(p2, ship)).toBe(2); // the work reaches 3/7
    // without the pin, it would have been pushed
    const p3 = edit(p0, (d) => resize(d, a, D(3, 1), 7)).project;
    expect(p3.tasks[ship].start).toEqual(D(3, 7));
  });
  it("no overrun while the work finishes in time", () => {
    const { p: p0, ship } = base();
    expect(pinOverrun(edit(p0, (d) => setPinned(d, ship, true)).project, ship)).toBe(0);
  });
  it("unpinning lets it be pushed again", () => {
    const { p: p0, a, ship } = base();
    const p1 = edit(p0, (d) => {
      setPinned(d, ship, true);
      resize(d, a, D(3, 1), 7);
    }).project;
    const p2 = edit(p1, (d) => setPinned(d, ship, false)).project;
    expect(p2.tasks[ship].start).toEqual(D(3, 7));
  });
  it("only a milestone can be pinned; turning it into a task unpins it", () => {
    const { p: p0, a, ship } = base();
    let err: string | undefined;
    edit(p0, (d) => (err = setPinned(d, a, true).error));
    expect(err).toMatch(/milestone/);
    const p1 = edit(edit(p0, (d) => setPinned(d, ship, true)).project, (d) => setMilestone(d, ship, false)).project;
    expect(p1.tasks[ship].pinned).toBe(false);
  });
  it("the critical path keeps a pinned milestone on its date", () => {
    const { p: p0, a, ship } = base();
    const p1 = edit(p0, (d) => setPinned(d, ship, true)).project;
    const c = criticalPath(p1);
    expect(c.critical.has(ship)).toBe(true); // it ends the plan
    expect(c.slack.get(a)).toBe(2); // A has two days before the pinned date
  });
});
