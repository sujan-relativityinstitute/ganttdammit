import { beforeEach, describe, expect, it } from "vitest";
import { addWorkdays, DEFAULT_WORK_WEEK, holidayOn, nextWorkday, setHolidays, setWorkWeek, workdaysBetween, workEnd } from "./calendar";
import { addLink, applyEntry, createTask, moveDates, resize, setMilestone } from "./ops";
import { edit, emptyProject, endOf, spanOf, type Project } from "./project";
import { parseEntry } from "../entry/parseEntry";

const D = (m: number, d: number) => new Date(2026, m - 1, d); // Dec 2026: the 1st is a Tuesday
const fmt = (x: Date) => `${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][x.getDay()]} ${x.getMonth() + 1}/${x.getDate()}`;
const last = (p: Project, id: string) => fmt(new Date(spanOf(p, id).end.getTime() - 86_400_000));

beforeEach(() => setWorkWeek(DEFAULT_WORK_WEEK));

describe("working-day calendar (Mon–Fri)", () => {
  it("5 days from a Tuesday ends the next Monday", () => {
    expect(fmt(new Date(workEnd(D(12, 1), 5).getTime() - 86_400_000))).toBe("Mon 12/7");
    expect(endOf({ start: D(12, 1), duration: 5 })).toEqual(D(12, 8));
  });
  it("counting and stepping skip weekends", () => {
    expect(workdaysBetween(D(12, 4), D(12, 8))).toBe(2); // Fri, Mon
    expect(fmt(addWorkdays(D(12, 4), 1))).toBe("Mon 12/7");
    expect(fmt(nextWorkday(D(12, 5)))).toBe("Mon 12/7");
  });
  it("a custom week (Sun–Thu)", () => {
    setWorkWeek([true, true, true, true, true, false, false]);
    expect(fmt(new Date(workEnd(D(12, 3), 3).getTime() - 86_400_000))).toBe("Mon 12/7"); // Thu, Sun, Mon
  });
  it("never allows a week with no working days", () => {
    setWorkWeek([false, false, false, false, false, false, false]);
    expect(nextWorkday(D(12, 5))).toEqual(D(12, 7));
  });
});

describe("scheduling on working days", () => {
  const two = () => {
    const ids: Record<string, string> = {};
    const { project } = edit(emptyProject(), (d) => {
      ids.A = createTask(d, { parentId: null, start: D(12, 1) });
      d.updateTask(ids.A, { duration: 4 }); // Tue–Fri
      ids.B = createTask(d, { parentId: null, start: D(12, 1) });
      d.updateTask(ids.B, { duration: 2 });
    });
    return { project, ids };
  };
  it("a task typed to start on Saturday starts Monday", () => {
    const { project, ids } = two();
    const p = edit(project, (d) => applyEntry(d, ids.A, parseEntry("A [12/5, 5]"))).project;
    expect(fmt(p.tasks[ids.A].start)).toBe("Mon 12/7");
    expect(last(p, ids.A)).toBe("Fri 12/11");
  });
  it("[start, end] counts the working days between", () => {
    const { project, ids } = two();
    const p = edit(project, (d) => applyEntry(d, ids.A, parseEntry("A [12/1, 12/8]"))).project;
    expect(p.tasks[ids.A].duration).toBe(6); // Tue–Fri + Mon–Tue
  });
  it("a successor of a task ending Friday starts Monday", () => {
    const { project, ids } = two();
    const p = edit(project, (d) => addLink(d, ids.A, ids.B)).project;
    expect(fmt(p.tasks[ids.B].start)).toBe("Mon 12/7");
    expect(last(p, ids.B)).toBe("Tue 12/8");
  });
  it("lags count working days", () => {
    const { project, ids } = two();
    const p = edit(project, (d) => addLink(d, ids.A, ids.B, 0, 2)).project;
    expect(fmt(p.tasks[ids.B].start)).toBe("Wed 12/9");
  });
  it("dropping a task on a weekend snaps it to Monday", () => {
    const { project, ids } = two();
    const p = edit(project, (d) => moveDates(d, ids.B, D(12, 6))).project;
    expect(fmt(p.tasks[ids.B].start)).toBe("Mon 12/7");
  });
  it("resizing keeps working-day lengths", () => {
    const { project, ids } = two();
    const p = edit(project, (d) => resize(d, ids.B, D(12, 1), 5)).project;
    expect(last(p, ids.B)).toBe("Mon 12/7");
  });
});

describe("milestones (Mon–Fri)", () => {
  const setup = () => {
    const ids: Record<string, string> = {};
    const { project } = edit(emptyProject(), (d) => {
      ids.A = createTask(d, { parentId: null, start: D(12, 1) });
      d.updateTask(ids.A, { duration: 4 }); // Tue–Fri 12/4
      ids.M = createTask(d, { parentId: null, start: D(12, 1) });
      d.updateTask(ids.M, { duration: 0 });
      ids.B = createTask(d, { parentId: null, start: D(12, 1) });
      d.updateTask(ids.B, { duration: 2 });
    });
    return { project, ids };
  };
  it("a milestone after a task ending Friday lands on that Friday", () => {
    const { project, ids } = setup();
    const p = edit(project, (d) => addLink(d, ids.A, ids.M)).project;
    expect(fmt(p.tasks[ids.M].start)).toBe("Fri 12/4");
  });
  it("a task after a Friday milestone starts Monday", () => {
    const { project, ids } = setup();
    let p = edit(project, (d) => addLink(d, ids.A, ids.M)).project;
    p = edit(p, (d) => addLink(d, ids.M, ids.B)).project;
    expect(fmt(p.tasks[ids.B].start)).toBe("Mon 12/7");
  });
  it("setMilestone toggles, and a summary can't be one", () => {
    const { project, ids } = setup();
    let p = edit(project, (d) => setMilestone(d, ids.B, true)).project;
    expect(p.tasks[ids.B].duration).toBe(0);
    p = edit(p, (d) => setMilestone(d, ids.B, false)).project;
    expect(p.tasks[ids.B].duration).toBe(1);
    const sub = edit(p, (d) => {
      const k = createTask(d, { parentId: ids.A, start: D(12, 1) });
      return k;
    }).project;
    expect(edit(sub, (d) => setMilestone(d, ids.A, true)).project.tasks[ids.A].duration).toBe(4);
  });
  it("[0] in quick entry makes a milestone", () => {
    const { project, ids } = setup();
    const p = edit(project, (d) => applyEntry(d, ids.B, parseEntry("Launch [12/9, 0]"))).project;
    expect(p.tasks[ids.B].duration).toBe(0);
    expect(fmt(p.tasks[ids.B].start)).toBe("Wed 12/9");
  });
});

describe("holidays", () => {
  it("days in a holiday range are days off: durations skip them, starts move past them", () => {
    setHolidays([{ id: "h", name: "Chinese NY", start: D(12, 3), end: D(12, 4) }]); // Thu–Fri
    // Tue 1, Wed 2, (Thu–Fri holiday, weekend), Mon 7, Tue 8, Wed 9
    expect(fmt(new Date(workEnd(D(12, 1), 5).getTime() - 86_400_000))).toBe("Wed 12/9");
    expect(workdaysBetween(D(12, 1), D(12, 8))).toBe(3); // Tue, Wed, Mon
    expect(fmt(nextWorkday(D(12, 3)))).toBe("Mon 12/7");
    expect(holidayOn(D(12, 4))).toBe("Chinese NY");
    expect(holidayOn(D(12, 2))).toBeUndefined();
    setHolidays([]);
  });
  it("a range typed backwards still works; several ranges add up", () => {
    setHolidays([
      { id: "a", name: "A", start: D(12, 4), end: D(12, 3) },
      { id: "b", name: "B", start: D(12, 8), end: D(12, 8) },
    ]);
    expect(workdaysBetween(D(12, 1), D(12, 10))).toBe(4); // Tue 1, Wed 2, Mon 7, Wed 9
    setHolidays([]);
  });
});
