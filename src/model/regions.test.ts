import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { applyCalendar, calendarKey, defaultCalendar, holidayLabel, isNarrowDay, isOffEverywhere, isRegionOnlyOff, parseCalendar, type ProjectCalendar } from "./calendar";
import { addLink, createTask, moveDates, setRegion } from "./ops";
import { edit, emptyProject, regionOf, spanOf, type Project } from "./project";

// Two regions, both Mon–Fri. China takes Oct 1–7 2026 off (Golden Week), the US works.
// Dec 25 is off everywhere.
const CAL: ProjectCalendar = {
  regions: [
    { id: "us", name: "US", workWeek: [false, true, true, true, true, true, false] },
    { id: "cn", name: "China", workWeek: [false, true, true, true, true, true, false] },
  ],
  holidays: [
    { id: "h1", name: "Golden Week", start: "2026-10-01", end: "2026-10-07", regions: ["cn"] },
    { id: "h2", name: "Christmas", start: "2026-12-25", end: "2026-12-25", regions: [] },
  ],
};
const D = (m: number, d: number) => new Date(2026, m - 1, d);
beforeEach(() => applyCalendar({ ...CAL }));
afterEach(() => applyCalendar(defaultCalendar()));

/** A US group and a China group, each with one 5-day task starting Mon Sep 28. */
function setup() {
  let p: Project = emptyProject();
  const ids: Record<string, string> = {};
  p = edit(p, (d) => {
    ids.us = createTask(d, { parentId: null, start: D(9, 28) });
    ids.usTask = createTask(d, { parentId: ids.us, start: D(9, 28) });
    ids.cn = createTask(d, { parentId: null, start: D(9, 28) });
    ids.cnTask = createTask(d, { parentId: ids.cn, start: D(9, 28) });
    setRegion(d, ids.cn, "cn");
  }).project;
  return { p, ids };
}

describe("regions", () => {
  it("a task counts working days in its group's region", () => {
    const { p, ids } = setup();
    expect(regionOf(p, ids.cnTask)).toBe("cn");
    expect(regionOf(p, ids.usTask)).toBe(null); // the default region
    expect(spanOf(p, ids.usTask).end).toEqual(D(10, 3)); // Mon–Fri, ends after Fri Oct 2
    expect(spanOf(p, ids.cnTask).end).toEqual(D(10, 10)); // Mon 28, Tue 29, Wed 30, Golden Week, then Thu 8, Fri 9
  });

  it("holidays for every region apply everywhere", () => {
    let p: Project = emptyProject();
    let a = "";
    p = edit(p, (d) => { a = createTask(d, { parentId: null, start: D(12, 24) }); }).project;
    expect(spanOf(p, a).end).toEqual(new Date(2027, 0, 1)); // Thu 24, (Fri 25 off), Mon 28 … Thu 31
  });

  it("a link into another region lands on that region's next working day", () => {
    let { p, ids } = setup();
    p = edit(p, (d) => {
      d.updateTask(ids.usTask, { duration: 3 }); // US: Mon 28 – Wed 30
      addLink(d, ids.usTask, ids.cnTask);
    }).project;
    // Next China working day after Wed Sep 30 is Thu Oct 8 (Oct 1–7 off)
    expect(p.tasks[ids.cnTask].start).toEqual(D(10, 8));
  });

  it("moving a group into a region moves starts off its days off", () => {
    let p: Project = emptyProject();
    let g = "", t = "";
    p = edit(p, (d) => {
      g = createTask(d, { parentId: null, start: D(10, 2) });
      t = createTask(d, { parentId: g, start: D(10, 2) }); // Fri Oct 2: a US working day
    }).project;
    p = edit(p, (d) => setRegion(d, g, "cn")).project;
    expect(p.tasks[t].start).toEqual(D(10, 8)); // first China working day
  });

  it("dragging a China task keeps it on China working days", () => {
    let { p, ids } = setup();
    p = edit(p, (d) => moveDates(d, ids.cnTask, D(10, 5))).project;
    expect(p.tasks[ids.cnTask].start).toEqual(D(10, 8));
  });

  it("with several regions nothing is narrow; region-only days off are shaded per region", () => {
    expect(isOffEverywhere(D(10, 3))).toBe(true); // Saturday
    expect(isNarrowDay(D(10, 3))).toBe(false); // ...but no narrow column with two regions
    applyCalendar(defaultCalendar());
    expect(isNarrowDay(D(10, 3))).toBe(true); // one region: weekends are narrow
    applyCalendar({ ...CAL });
    expect(isOffEverywhere(D(10, 5))).toBe(false); // US works
    expect(isRegionOnlyOff("cn", D(10, 5))).toBe(true);
    expect(isRegionOnlyOff(null, D(10, 5))).toBe(false);
    expect(isOffEverywhere(D(12, 25))).toBe(true);
    expect(holidayLabel(D(10, 5))).toBe("Golden Week (China)");
    expect(holidayLabel(D(12, 25))).toBe("Christmas");
  });

  it("stored calendars round-trip; a holiday whose region is gone applies to every region", () => {
    const c = parseCalendar(JSON.stringify(CAL))!;
    expect(calendarKey(c)).toBe(calendarKey(CAL));
    const orphan = parseCalendar(JSON.stringify({ ...CAL, regions: [CAL.regions[0]] }))!;
    expect(orphan.holidays.find((h) => h.id === "h1")!.regions).toEqual([]);
    // saved before holidays could have several regions
    const old = parseCalendar(JSON.stringify({ regions: CAL.regions, holidays: [{ id: "x", name: "GW", start: "2026-10-01", end: "2026-10-07", region: "cn" }] }))!;
    expect(old.holidays[0].regions).toEqual(["cn"]);
    expect(parseCalendar("nope")).toBe(null);
  });

  it("one holiday can belong to several regions", () => {
    applyCalendar({
      regions: [...CAL.regions, { id: "tw", name: "TW", workWeek: [false, true, true, true, true, true, false] }],
      holidays: [{ id: "cny", name: "Chinese New Year", start: "2027-02-08", end: "2027-02-12", regions: ["cn", "tw"] }],
    });
    const mon = new Date(2027, 1, 8);
    expect(isRegionOnlyOff("cn", mon)).toBe(true);
    expect(isRegionOnlyOff("tw", mon)).toBe(true);
    expect(isRegionOnlyOff("us", mon)).toBe(false);
    expect(isOffEverywhere(mon)).toBe(false);
    expect(holidayLabel(mon)).toBe("Chinese New Year (China, TW)");
  });
});
