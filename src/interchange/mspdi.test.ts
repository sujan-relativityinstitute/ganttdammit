import { beforeEach, describe, expect, it } from "vitest";
import { applyCalendar, DEFAULT_REGION_ID, setWorkWeek } from "../model/calendar";
import { edit, emptyProject, spanOf, type Id, type Project } from "../model/project";
import { addLink, createTask, indent, resize, setBaseline, setOwner, setPinned, setProgress } from "../model/ops";
import { projectFromRows, toRowDate } from "../model/persist";
import { SS } from "../model/project";
import { fromMspdi, isMspdi, toMspdi } from "./mspdi";
import type { ProjectBundle } from "../data/types";

const D = (m: number, d: number) => new Date(2027, m - 1, d);
const CAL = { regions: [{ id: DEFAULT_REGION_ID, name: "Main", workWeek: [false, true, true, true, true, true, false] }], holidays: [{ id: "h", name: "Spring break", start: "2027-03-15", end: "2027-03-16", regions: [] }] };
beforeEach(() => {
  setWorkWeek([false, true, true, true, true, true, false]);
  applyCalendar(CAL);
});

/** A small plan as a bundle, the way the store exports it. */
function plan(): { bundle: ProjectBundle; ids: Record<string, Id> } {
  const ids: Record<string, Id> = {};
  const p: Project = edit(emptyProject(), (d) => {
    const g = createTask(d, { parentId: null, start: D(3, 1) }); d.updateTask(g, { text: "Build" }); ids.Build = g;
    const a = createTask(d, { parentId: null, start: D(3, 1) }); d.updateTask(a, { text: "Design" }); resize(d, a, D(3, 1), 3); ids.Design = a;
    const b = createTask(d, { parentId: null, start: D(3, 4) }); d.updateTask(b, { text: "Make" }); resize(d, b, D(3, 4), 5); ids.Make = b;
    const m = createTask(d, { parentId: null, start: D(3, 25) }); d.updateTask(m, { text: "Ship" }); resize(d, m, D(3, 25), 0); ids.Ship = m;
    indent(d, a); indent(d, b); // Design, Make under Build
    addLink(d, a, b); addLink(d, b, m, 0, 2); addLink(d, a, m, SS); // (one link per pair of tasks)
    setOwner(d, a, "Ana"); setOwner(d, b, "Raj");
    setProgress(d, a, 0.5);
    setPinned(d, m, true);
    setBaseline(d);
  }).project;
  const rows = Object.values(p.tasks).map((t) => ({
    id: t.id, project_id: "P", parent_id: t.parentId, text: t.text, type: (Object.values(p.tasks).some((x) => x.parentId === t.id) ? "project" : t.duration === 0 ? "milestone" : "task") as "task",
    start_date: toRowDate(t.start), planned_start: toRowDate(t.planned), duration: t.duration, progress: t.progress, sort_order: t.sortOrder, is_open: true, owner: t.owner, color: null, region: null,
    baseline_start: t.baseline ? toRowDate(t.baseline.start) : null, baseline_end: t.baseline ? toRowDate(t.baseline.end) : null, pinned: t.pinned, created_at: "", updated_at: "",
  }));
  const links = Object.values(p.links).map((l) => ({ id: l.id, project_id: "P", source_task_id: l.source, target_task_id: l.target, type: l.type, lag: l.lag, created_at: "", updated_at: "" }));
  return { bundle: { format: "ganttdammit", version: 1, exported_at: "", project: { id: "P", name: "Launch & go", calendar: JSON.stringify(CAL), created_at: "", updated_at: "" }, tasks: rows, links }, ids };
}

describe("MSPDI (Microsoft Project XML)", () => {
  it("exports a well-formed MSP file", () => {
    const xml = toMspdi(plan().bundle);
    expect(isMspdi(xml)).toBe(true);
    expect(xml).toContain('<Project xmlns="http://schemas.microsoft.com/project">');
    expect(xml).toContain("<Title>Launch &amp; go</Title>");
    expect(xml).toContain("<Name>Spring break</Name>");
    expect((xml.match(/<Task>/g) ?? []).length).toBe(4);
  });

  it("round-trips: nesting, dates, lengths, links, owners, progress, pins, baseline, calendar", () => {
    const { bundle } = plan();
    const back = fromMspdi(toMspdi(bundle));
    expect(back.project.name).toBe("Launch & go");
    const p = projectFromRows(back.tasks, back.links);
    const t = (n: string) => Object.values(p.tasks).find((x) => x.text === n)!;
    // nesting
    expect(t("Design").parentId).toBe(t("Build").id);
    expect(t("Make").parentId).toBe(t("Build").id);
    expect(t("Ship").parentId).toBeNull();
    // dates and lengths (working days)
    expect(t("Design").start).toEqual(D(3, 1));
    expect(t("Design").duration).toBe(3);
    expect(t("Make").duration).toBe(5);
    expect(t("Ship").duration).toBe(0);
    expect(spanOf(p, t("Make").id).start).toEqual(t("Make").start);
    // links: types and lags
    const links = Object.values(p.links).map((l) => `${p.tasks[l.source].text}>${p.tasks[l.target].text}:${l.type}:${l.lag}`).sort();
    expect(links).toEqual(["Design>Make:0:0", "Design>Ship:1:0", "Make>Ship:0:2"].sort());
    // owners, progress, pin, baseline
    expect(t("Design").owner).toBe("Ana");
    expect(t("Design").progress).toBe(0.5);
    expect(t("Ship").pinned).toBe(true);
    expect(t("Make").baseline?.start).toEqual(bundle.tasks.find((r) => r.text === "Make")!.baseline_start ? t("Make").start : undefined);
    expect(t("Make").baseline?.end).toEqual(spanOf(projectFromRows(bundle.tasks, bundle.links), bundle.tasks.find((r) => r.text === "Make")!.id).end);
    // calendar: working week and the holiday
    const cal = JSON.parse(back.project.calendar!);
    expect(cal.regions[0].workWeek).toEqual([false, true, true, true, true, true, false]);
    expect(cal.holidays).toMatchObject([{ name: "Spring break", start: "2027-03-15", end: "2027-03-16" }]);
  });

  it("reads a file saved by Microsoft Project (summary task 0, resources, older exceptions)", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<Project xmlns="http://schemas.microsoft.com/project">
  <Name>Factory move.xml</Name><MinutesPerDay>480</MinutesPerDay><CalendarUID>1</CalendarUID>
  <Calendars><Calendar><UID>1</UID><Name>Standard</Name><IsBaseCalendar>1</IsBaseCalendar><WeekDays>
    <WeekDay><DayType>1</DayType><DayWorking>0</DayWorking></WeekDay>
    <WeekDay><DayType>2</DayType><DayWorking>1</DayWorking></WeekDay><WeekDay><DayType>3</DayType><DayWorking>1</DayWorking></WeekDay>
    <WeekDay><DayType>4</DayType><DayWorking>1</DayWorking></WeekDay><WeekDay><DayType>5</DayType><DayWorking>1</DayWorking></WeekDay>
    <WeekDay><DayType>6</DayType><DayWorking>1</DayWorking></WeekDay><WeekDay><DayType>7</DayType><DayWorking>0</DayWorking></WeekDay>
    <WeekDay><DayType>0</DayType><DayWorking>0</DayWorking><TimePeriod><FromDate>2027-04-02T00:00:00</FromDate><ToDate>2027-04-02T23:59:00</ToDate></TimePeriod></WeekDay>
  </WeekDays></Calendar></Calendars>
  <Tasks>
    <Task><UID>0</UID><ID>0</ID><Name>Factory move</Name><OutlineLevel>0</OutlineLevel><Summary>1</Summary></Task>
    <Task><UID>1</UID><ID>1</ID><Name>Pack</Name><OutlineLevel>1</OutlineLevel><Start>2027-03-01T08:00:00</Start><Duration>PT16H0M0S</Duration><PercentComplete>25</PercentComplete></Task>
    <Task><UID>2</UID><ID>2</ID><Name>Truck</Name><OutlineLevel>1</OutlineLevel><Start>2027-03-03T08:00:00</Start><Duration>PT40H0M0S</Duration>
      <PredecessorLink><PredecessorUID>1</PredecessorUID><Type>1</Type><LinkLag>4800</LinkLag></PredecessorLink></Task>
    <Task><UID>3</UID><ID>3</ID><Name>Done</Name><OutlineLevel>1</OutlineLevel><Start>2027-03-10T17:00:00</Start><Duration>PT0H0M0S</Duration><Milestone>1</Milestone>
      <PredecessorLink><PredecessorUID>2</PredecessorUID><Type>1</Type></PredecessorLink></Task>
  </Tasks>
  <Resources><Resource><UID>1</UID><Name>Kim</Name></Resource></Resources>
  <Assignments><Assignment><UID>1</UID><TaskUID>2</TaskUID><ResourceUID>1</ResourceUID></Assignment></Assignments>
</Project>`;
    const b = fromMspdi(xml);
    expect(b.project.name).toBe("Factory move");
    expect(b.tasks.map((t) => t.text)).toEqual(["Pack", "Truck", "Done"]); // the project summary isn't a task here
    const truck = b.tasks.find((t) => t.text === "Truck")!;
    expect(truck).toMatchObject({ duration: 5, owner: "Kim" });
    expect(b.tasks.find((t) => t.text === "Pack")!.progress).toBe(0.25);
    expect(b.tasks.find((t) => t.text === "Done")!.type).toBe("milestone");
    expect(b.links.find((l) => l.target_task_id === truck.id)!.lag).toBe(1); // 4800 tenths of a minute = 1 day
    expect(JSON.parse(b.project.calendar!).holidays).toMatchObject([{ start: "2027-04-02", end: "2027-04-02" }]);
  });

  it("isn't fooled by our own JSON", () => {
    expect(isMspdi('{"format":"ganttdammit"}')).toBe(false);
  });
});

describe("MSPDI link types", () => {
  it("all four kinds survive the trip", () => {
    for (const type of [0, 1, 2, 3] as const) {
      const { bundle } = plan();
      bundle.links = [{ ...bundle.links[0], type, lag: 3 }];
      const back = fromMspdi(toMspdi(bundle));
      expect(back.links).toHaveLength(1);
      expect(back.links[0]).toMatchObject({ type, lag: 3 });
    }
  });
});
