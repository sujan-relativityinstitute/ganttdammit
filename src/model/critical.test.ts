import { beforeEach, describe, expect, it } from "vitest";
import { setWorkWeek } from "./calendar";
import { edit, emptyProject, type Id, type Project } from "./project";
import { addLink, createTask, moveDates, resize } from "./ops";
import { criticalPath } from "./critical";

const D = (m: number, d: number) => new Date(2027, m - 1, d);
beforeEach(() => setWorkWeek([true, true, true, true, true, true, true])); // every day works: easy counting

/** Build tasks by name: [name, start, duration]; then links [from, to]. */
function plan(tasks: [string, Date, number][], links: [string, string][] = []) {
  const ids: Record<string, Id> = {};
  const { project } = edit(emptyProject(), (d) => {
    for (const [name, start, dur] of tasks) {
      const id = createTask(d, { parentId: null, start });
      d.updateTask(id, { text: name });
      resize(d, id, start, dur);
      ids[name] = id;
    }
    for (const [a, b] of links) addLink(d, ids[a], ids[b]);
  });
  return { p: project, ids };
}
const crit = (p: Project, ids: Record<string, Id>) => {
  const c = criticalPath(p);
  const name = (id: Id) => Object.keys(ids).find((k) => ids[k] === id)!;
  return { critical: [...c.critical].map(name).sort(), slack: Object.fromEntries([...c.slack].map(([id, s]) => [name(id), s])) };
};

describe("criticalPath", () => {
  it("the longest chain is critical; a short side task has slack", () => {
    const { p, ids } = plan([["A", D(3, 1), 3], ["B", D(3, 4), 4], ["C", D(3, 8), 2], ["Side", D(3, 1), 2]], [["A", "B"], ["B", "C"]]);
    const r = crit(p, ids);
    expect(r.critical).toEqual(["A", "B", "C"]);
    expect(r.slack.Side).toBe(7); // ends 3/3, plan ends 3/10 (exclusive)
  });
  it("a branch that finishes early has slack; its shared start is still critical", () => {
    const { p, ids } = plan([["A", D(3, 1), 2], ["Long", D(3, 3), 5], ["Short", D(3, 3), 2]], [["A", "Long"], ["A", "Short"]]);
    const r = crit(p, ids);
    expect(r.critical).toEqual(["A", "Long"]);
    expect(r.slack.Short).toBe(3);
  });
  it("a dependent placed later by hand still counts at its earliest: the chain stays critical", () => {
    const { p: p0, ids } = plan([["A", D(3, 1), 2], ["B", D(3, 3), 2]], [["A", "B"]]);
    const { project: p } = edit(p0, (d) => moveDates(d, ids.B, D(3, 6))); // 3 days later than A allows
    expect(crit(p, ids).critical).toEqual(["A", "B"]);
  });
  it("an unlinked task keeps the date it was placed on", () => {
    const { p, ids } = plan([["A", D(3, 1), 2], ["B", D(3, 3), 2], ["Late", D(3, 10), 1]], [["A", "B"]]);
    const r = crit(p, ids);
    expect(r.critical).toEqual(["Late"]); // it ends last, and nothing moves it
    expect(r.slack.B).toBe(6);
  });
  it("critical links join critical tasks and hold the dependent in place", () => {
    const { p, ids } = plan([["A", D(3, 1), 2], ["B", D(3, 3), 2], ["C", D(3, 1), 1]], [["A", "B"], ["C", "B"]]);
    const c = criticalPath(p);
    const ab = Object.values(p.links).find((l) => l.source === ids.A)!.id;
    const cb = Object.values(p.links).find((l) => l.source === ids.C)!.id;
    expect(c.criticalLinks.has(ab)).toBe(true);
    expect(c.criticalLinks.has(cb)).toBe(false); // C has a day to spare before B
  });
  it("a milestone at the end is critical with what drives it", () => {
    // a milestone after a task sits on that task's last day (the end of 3/3)
    const { p, ids } = plan([["A", D(3, 1), 3], ["Ship", D(3, 3), 0]], [["A", "Ship"]]);
    expect(crit(p, ids).critical).toEqual(["A", "Ship"]);
    // placed a day later by hand: still the same chain
    const later = plan([["A", D(3, 1), 3], ["Ship", D(3, 4), 0]], [["A", "Ship"]]);
    expect(crit(later.p, later.ids).critical).toEqual(["A", "Ship"]);
  });
  it("an empty plan: nothing", () => {
    expect(criticalPath(emptyProject()).critical.size).toBe(0);
  });
});
