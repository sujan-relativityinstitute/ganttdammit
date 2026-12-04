/**
 * Microsoft Project interchange: MSPDI, the XML format Microsoft Project opens and saves
 * ("XML Format (*.xml)"). Converts to and from GanttDammit's project file (ProjectBundle), so
 * import and export go through the same paths as our own .gantt.json files.
 *
 * What travels, both ways:
 *   - tasks with their nesting (OutlineLevel), names, dates, lengths in working days, % done
 *   - groups (summary tasks) and milestones; a pinned milestone ⇄ "Must Start On"
 *   - dependencies of all four kinds, with lags in working days
 *   - owners ⇄ resources assigned to the task
 *   - the baseline (Baseline 0)
 *   - the working week and holidays ⇄ calendars (one per region on export; the project's base
 *     calendar on import, since regions are set on groups here and MSP calendars on tasks)
 *   - where a task was placed by hand ⇄ "Start No Earlier Than"
 * Not carried: costs, resource rates and calendars, other baselines, notes, custom fields.
 *
 * Days are 8 hours (08:00–12:00, 13:00–17:00), as Microsoft Project's Standard calendar.
 */
import { newId, nowIso, type LinkRow, type ProjectBundle, type TaskRow } from "../data/types";
import { DEFAULT_REGION_ID, DEFAULT_WORK_WEEK, parseCalendar, workdaysBetween, type ProjectCalendar } from "../model/calendar";
import { addDays, childrenOf, hasChildren, inTaskRegion, regionOf, rollupProgress, spanOf, type Id, type LinkType } from "../model/project";
import { fromRowDate, projectFromRows, toRowDate } from "../model/persist";

const NS = "http://schemas.microsoft.com/project";
const HOURS_PER_DAY = 8;
/** Our link types (0 FS, 1 SS, 2 FF, 3 SF) ⇄ MSPDI's (0 FF, 1 FS, 2 SF, 3 SS). */
const TO_MSP: Record<LinkType, number> = { 0: 1, 1: 3, 2: 0, 3: 2 };
const FROM_MSP: Record<number, LinkType> = { 0: 2, 1: 0, 2: 3, 3: 1 };

// ---- export -----------------------------------------------------------------------------

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const ymd = (d: Date) => toRowDate(d).slice(0, 10);
const at = (d: Date, time: string) => `${ymd(d)}T${time}`;
const hours = (days: number) => `PT${Math.round(days * HOURS_PER_DAY)}H0M0S`;

/**
 * The project as MSPDI XML. Dates and lengths come from the plan as scheduled, so the
 * project's own calendar should be the one applied (it is, when exporting the open project).
 */
export function toMspdi(bundle: ProjectBundle): string {
  const p = projectFromRows(bundle.tasks, bundle.links);
  const cal: ProjectCalendar = parseCalendar(bundle.project.calendar) ?? { regions: [{ id: DEFAULT_REGION_ID, name: "Standard", workWeek: [...DEFAULT_WORK_WEEK] }], holidays: [] };
  const calUid = new Map(cal.regions.map((r, i) => [r.id, i + 1]));
  const out: string[] = [];
  const el = (tag: string, v: string | number) => `<${tag}>${typeof v === "string" ? esc(v) : v}</${tag}>`;

  // tasks in outline order, numbered 1…; the outline number ("1.2.1") from the nesting
  const order: { id: Id; level: number; outline: string }[] = [];
  const walk = (parent: Id | null, level: number, prefix: string) =>
    childrenOf(p, parent).forEach((t, i) => {
      const outline = prefix ? `${prefix}.${i + 1}` : `${i + 1}`;
      order.push({ id: t.id, level, outline });
      walk(t.id, level + 1, outline);
    });
  walk(null, 1, "");
  const uid = new Map(order.map((o, i) => [o.id, i + 1]));
  const spans = order.map((o) => spanOf(p, o.id));
  const start = spans.length ? new Date(Math.min(...spans.map((s) => s.start.getTime()))) : new Date();

  // owners → resources
  const owners = [...new Set(order.map((o) => p.tasks[o.id].owner?.trim()).filter((x): x is string => !!x))];
  const resUid = new Map(owners.map((n, i) => [n, i + 1]));

  out.push(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`, `<Project xmlns="${NS}">`);
  out.push(el("SaveVersion", 14), el("Name", `${bundle.project.name}.xml`), el("Title", bundle.project.name));
  out.push(el("ScheduleFromStart", 1), el("StartDate", at(start, "08:00:00")), el("CalendarUID", calUid.get(cal.regions[0].id) ?? 1));
  out.push(el("DefaultStartTime", "08:00:00"), el("DefaultFinishTime", "17:00:00"), el("MinutesPerDay", HOURS_PER_DAY * 60), el("MinutesPerWeek", HOURS_PER_DAY * 60 * 5), el("DaysPerMonth", 20));
  out.push(el("DurationFormat", 7), el("WorkFormat", 2), el("NewTasksAreManual", 0), el("CreationDate", at(new Date(), "08:00:00")));

  // calendars: one per region, its week and the holidays it takes
  out.push("<Calendars>");
  for (const r of cal.regions) {
    out.push("<Calendar>", el("UID", calUid.get(r.id)!), el("Name", r.name || "Standard"), el("IsBaseCalendar", 1), el("BaseCalendarUID", -1), "<WeekDays>");
    r.workWeek.forEach((working, day) => {
      out.push("<WeekDay>", el("DayType", day + 1), el("DayWorking", working ? 1 : 0));
      if (working)
        out.push("<WorkingTimes><WorkingTime><FromTime>08:00:00</FromTime><ToTime>12:00:00</ToTime></WorkingTime><WorkingTime><FromTime>13:00:00</FromTime><ToTime>17:00:00</ToTime></WorkingTime></WorkingTimes>");
      out.push("</WeekDay>");
    });
    out.push("</WeekDays>", "<Exceptions>");
    for (const h of cal.holidays) {
      if (h.regions.length && !h.regions.includes(r.id)) continue;
      out.push("<Exception>", el("EnteredByOccurrences", 0), "<TimePeriod>", el("FromDate", `${h.start}T00:00:00`), el("ToDate", `${h.end}T23:59:00`), "</TimePeriod>");
      out.push(el("Occurrences", 1), el("Name", h.name || "Holiday"), el("Type", 1), el("DayWorking", 0), "</Exception>");
    }
    out.push("</Exceptions>", "</Calendar>");
  }
  out.push("</Calendars>");

  out.push("<Tasks>");
  order.forEach((o, i) => {
    const t = p.tasks[o.id], s = spans[i], summary = hasChildren(p, o.id), ms = !summary && t.duration === 0;
    const last = addDays(s.end, -1);
    const days = summary ? inTaskRegion(p, o.id, () => workdaysBetween(s.start, s.end)) : t.duration;
    out.push("<Task>", el("UID", uid.get(o.id)!), el("ID", i + 1), el("Name", t.text), el("Type", ms ? 1 : 0), el("IsNull", 0));
    out.push(el("OutlineNumber", o.outline), el("OutlineLevel", o.level));
    // a milestone sits at the end of its day; a task runs from its first morning to its last evening
    out.push(el("Start", ms ? at(last, "17:00:00") : at(s.start, "08:00:00")), el("Finish", at(last, "17:00:00")));
    out.push(el("Duration", hours(days)), el("DurationFormat", 7), el("Milestone", ms ? 1 : 0), el("Summary", summary ? 1 : 0));
    out.push(el("PercentComplete", Math.round((summary ? rollupProgress(p, o.id) : t.progress) * 100)), el("Manual", 0));
    if (t.pinned && ms) out.push(el("ConstraintType", 2), el("ConstraintDate", at(last, "17:00:00"))); // Must Start On
    else if (!summary) out.push(el("ConstraintType", 4), el("ConstraintDate", at(t.planned, "08:00:00"))); // Start No Earlier Than: where it was placed
    else out.push(el("ConstraintType", 0));
    const region = !summary ? regionOf(p, o.id) : null;
    if (region && calUid.has(region) && region !== cal.regions[0].id) out.push(el("CalendarUID", calUid.get(region)!));
    for (const l of Object.values(p.links)) {
      if (l.target !== o.id || !uid.has(l.source)) continue;
      out.push("<PredecessorLink>", el("PredecessorUID", uid.get(l.source)!), el("Type", TO_MSP[l.type]), el("CrossProject", 0));
      out.push(el("LinkLag", Math.round(l.lag * HOURS_PER_DAY * 60 * 10)), el("LagFormat", 7), "</PredecessorLink>"); // lag: tenths of a minute
    }
    if (t.baseline && !summary) {
      const bLast = addDays(t.baseline.end, -1), bDays = inTaskRegion(p, o.id, () => workdaysBetween(t.baseline!.start, t.baseline!.end));
      const msB = t.baseline.start.getTime() >= t.baseline.end.getTime() || t.duration === 0;
      out.push("<Baseline>", el("Number", 0), el("Start", msB ? at(bLast, "17:00:00") : at(t.baseline.start, "08:00:00")), el("Finish", at(bLast, "17:00:00")), el("Duration", hours(msB ? 0 : bDays)), el("DurationFormat", 7), "</Baseline>");
    }
    out.push("</Task>");
  });
  out.push("</Tasks>");

  out.push("<Resources>");
  for (const [name, id] of resUid) out.push("<Resource>", el("UID", id), el("ID", id), el("Name", name), el("Type", 1), "</Resource>");
  out.push("</Resources>", "<Assignments>");
  let aUid = 1;
  for (const o of order) {
    const owner = p.tasks[o.id].owner?.trim();
    if (owner && resUid.has(owner) && !hasChildren(p, o.id))
      out.push("<Assignment>", el("UID", aUid++), el("TaskUID", uid.get(o.id)!), el("ResourceUID", resUid.get(owner)!), el("Units", 1), "</Assignment>");
  }
  out.push("</Assignments>", "</Project>");
  return out.join("\n");
}

// ---- import -----------------------------------------------------------------------------

/** A parsed XML element: its name (no namespace prefix), child elements and text. */
interface Node {
  name: string;
  kids: Node[];
  text: string;
}

/**
 * A small XML reader, enough for MSPDI (elements and text; attributes are ignored). Works
 * the same in the browser, the desktop app and the tests (no DOM needed).
 */
function parseXml(src: string): Node {
  const root: Node = { name: "#root", kids: [], text: "" };
  const stack: Node[] = [root];
  const decode = (s: string) =>
    s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_m, n) => String.fromCodePoint(+n)).replace(/&#x([\da-f]+);/gi, (_m, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&amp;/g, "&");
  const re = /<!\[CDATA\[([\s\S]*?)\]\]>|<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<(\/?)([\w:.-]+)[^>]*?(\/?)>|([^<]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    const top = stack[stack.length - 1];
    if (m[1] !== undefined) top.text += m[1];
    else if (m[3]) {
      const name = m[3].replace(/^.*:/, "");
      if (m[2]) {
        if (stack.length > 1) stack.pop();
      } else {
        const node: Node = { name, kids: [], text: "" };
        top.kids.push(node);
        if (!m[4]) stack.push(node);
      }
    } else if (m[5] !== undefined) top.text += decode(m[5]);
  }
  return root;
}
const kid = (n: Node | undefined, name: string) => n?.kids.find((k) => k.name === name);
const kids = (n: Node | undefined, name: string) => n?.kids.filter((k) => k.name === name) ?? [];
const txt = (n: Node | undefined, name: string) => kid(n, name)?.text.trim() ?? "";
const num = (n: Node | undefined, name: string, dflt = 0) => {
  const v = Number(txt(n, name));
  return txt(n, name) !== "" && Number.isFinite(v) ? v : dflt;
};
/** "2027-03-01T08:00:00" → local midnight of that day (null if missing). */
const day = (s: string) => (/^\d{4}-\d{2}-\d{2}/.test(s) ? fromRowDate(s.slice(0, 10)) : null);
/** "PT40H0M0S" (or with days, "P2DT4H") → hours. */
function durHours(s: string): number {
  const m = /^-?P(?:(\d+(?:\.\d+)?)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/.exec(s.trim());
  if (!m) return 0;
  return (+(m[1] ?? 0)) * 24 + (+(m[2] ?? 0)) + (+(m[3] ?? 0)) / 60 + (+(m[4] ?? 0)) / 3600;
}

/** Is this text an MSPDI (Microsoft Project XML) file? */
export const isMspdi = (text: string) => /^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*<Project[\s>]/.test(text) || /<Project[^>]*schemas\.microsoft\.com\/project/.test(text);

/**
 * An MSPDI file as a GanttDammit project file (new ids throughout; importProject re-keys them
 * again anyway). `fallbackName`: the file name, used when the XML names no project.
 */
export function fromMspdi(xml: string, fallbackName = "Imported project"): ProjectBundle {
  const doc = parseXml(xml);
  const proj = kid(doc, "Project");
  if (!proj) throw new Error("This isn't a Microsoft Project XML file (no <Project>).");
  const minutesPerDay = num(proj, "MinutesPerDay", 480) || 480;
  const hoursPerDay = minutesPerDay / 60;
  const now = nowIso(), projectId = newId();

  // calendars: the base one is the default region; any other calendar tasks use becomes a
  // region too (set on the group whose tasks all use it, below). Each has its week and holidays.
  const cals = kids(kid(proj, "Calendars"), "Calendar");
  const baseUid = num(proj, "CalendarUID", 1);
  const readCal = (c: Node | undefined) => {
    const week = [...DEFAULT_WORK_WEEK];
    const off: { name: string; start: string; end: string }[] = [];
    for (const wd of kids(kid(c, "WeekDays"), "WeekDay")) {
      const type = num(wd, "DayType", -1);
      if (type >= 1 && type <= 7) week[type - 1] = num(wd, "DayWorking") === 1;
      else if (type === 0 && num(wd, "DayWorking") === 0) {
        // older files: an exception as a WeekDay with DayType 0
        const tp = kid(wd, "TimePeriod"), from = txt(tp, "FromDate").slice(0, 10), to = txt(tp, "ToDate").slice(0, 10);
        if (from) off.push({ name: "Holiday", start: from, end: to || from });
      }
    }
    for (const ex of kids(kid(c, "Exceptions"), "Exception")) {
      if (num(ex, "DayWorking") !== 0) continue;
      const tp = kid(ex, "TimePeriod"), from = txt(tp, "FromDate").slice(0, 10), to = txt(tp, "ToDate").slice(0, 10);
      if (from) off.push({ name: txt(ex, "Name") || "Holiday", start: from, end: to || from });
    }
    return { week: week.some(Boolean) ? week : [...DEFAULT_WORK_WEEK], off, name: txt(c, "Name") };
  };
  const calByUid = new Map(cals.map((c) => [num(c, "UID", -1), c]));
  const base = calByUid.get(baseUid) ?? cals.find((c) => num(c, "IsBaseCalendar") === 1) ?? cals[0];
  const usedUids = new Set<number>();
  for (const t of kids(kid(proj, "Tasks"), "Task")) {
    const cu = num(t, "CalendarUID", -1);
    if (cu > 0 && cu !== num(base, "UID", baseUid) && calByUid.has(cu)) usedUids.add(cu);
  }
  const regionOfCal = new Map<number, string>([[num(base, "UID", baseUid), DEFAULT_REGION_ID]]);
  const regionCals: { id: string; c: ReturnType<typeof readCal> }[] = [{ id: DEFAULT_REGION_ID, c: readCal(base) }];
  for (const u of usedUids) {
    const id = newId();
    regionOfCal.set(u, id);
    regionCals.push({ id, c: readCal(calByUid.get(u)) });
  }
  // holidays: one per name and dates, listing the regions that take it (all of them: none listed)
  const hol = new Map<string, { id: string; name: string; start: string; end: string; regions: string[] }>();
  for (const { id, c } of regionCals)
    for (const o of c.off) {
      const key = `${o.name}|${o.start}|${o.end}`;
      const h = hol.get(key) ?? { id: newId(), name: o.name, start: o.start, end: o.end, regions: [] };
      h.regions.push(id);
      hol.set(key, h);
    }
  const holidays = [...hol.values()].map((h) => ({ ...h, regions: h.regions.length === regionCals.length ? [] : h.regions }));
  const calendar: ProjectCalendar = {
    regions: regionCals.map(({ id, c }, k) => ({ id, name: c.name || (k ? `Region ${k + 1}` : "Standard"), workWeek: c.week })),
    holidays,
  };

  // owners: the resources assigned to each task
  const resName = new Map(kids(kid(proj, "Resources"), "Resource").map((r) => [num(r, "UID", -1), txt(r, "Name")]));
  const ownerOf = new Map<number, string[]>();
  for (const a of kids(kid(proj, "Assignments"), "Assignment")) {
    const name = resName.get(num(a, "ResourceUID", -1));
    if (!name) continue;
    const t = num(a, "TaskUID", -1);
    ownerOf.set(t, [...(ownerOf.get(t) ?? []), name]);
  }

  // tasks, in file order, nested by outline level (the project's own summary task, level 0, is skipped)
  const tasks: TaskRow[] = [];
  const links: LinkRow[] = [];
  const idOf = new Map<number, string>();
  const stack: { level: number; id: string }[] = [];
  const order = new Map<string | null, number>();
  const pending: { target: string; pred: number; type: number; lag: number }[] = [];
  const leafRegion = new Map<string, string>(); // a task's region, from its calendar
  for (const t of kids(kid(proj, "Tasks"), "Task")) {
    if (num(t, "IsNull") === 1) continue;
    const level = num(t, "OutlineLevel", 1);
    if (level < 1) continue;
    const id = newId(), u = num(t, "UID", -1);
    idOf.set(u, id);
    while (stack.length && stack[stack.length - 1].level >= level) stack.pop();
    const parent = stack.length ? stack[stack.length - 1].id : null;
    stack.push({ level, id });
    const sortOrder = order.get(parent) ?? 0;
    order.set(parent, sortOrder + 1);
    const start = day(txt(t, "Start")) ?? day(txt(proj, "StartDate")) ?? fromRowDate(now.slice(0, 10));
    const milestone = num(t, "Milestone") === 1;
    const summary = num(t, "Summary") === 1;
    const days = milestone ? 0 : Math.max(1, Math.round(durHours(txt(t, "Duration")) / hoursPerDay) || 1);
    const constraint = num(t, "ConstraintType"), cDate = day(txt(t, "ConstraintDate"));
    const planned = constraint === 4 && cDate && cDate <= start ? cDate : start; // Start No Earlier Than: where it was placed
    const bl = kids(t, "Baseline").find((b) => num(b, "Number") === 0);
    const bStart = bl ? day(txt(bl, "Start")) : null, bFinish = bl ? day(txt(bl, "Finish")) : null;
    const owners = ownerOf.get(u);
    tasks.push({
      id, project_id: projectId, parent_id: parent, text: txt(t, "Name") || "Task",
      type: summary ? "project" : milestone ? "milestone" : "task",
      start_date: toRowDate(start), planned_start: toRowDate(planned), duration: days,
      progress: Math.min(1, Math.max(0, num(t, "PercentComplete") / 100)), progress_before: null, done_snapshot: null,
      sort_order: sortOrder, is_open: true, owner: owners?.join(", ") ?? null, color: null, region: null,
      baseline_start: bStart && !summary ? toRowDate(bStart) : null,
      baseline_end: bFinish && !summary ? toRowDate(addDays(bFinish, 1)) : null, // ours is the day after the last
      pinned: milestone && (constraint === 2 || constraint === 3), // Must Start On / Must Finish On
      created_at: now, updated_at: now,
    });
    const cu = num(t, "CalendarUID", -1);
    if (cu > 0 && regionOfCal.has(cu) && regionOfCal.get(cu) !== DEFAULT_REGION_ID) leafRegion.set(id, regionOfCal.get(cu)!);
    for (const pl of kids(t, "PredecessorLink"))
      pending.push({ target: id, pred: num(pl, "PredecessorUID", -1), type: num(pl, "Type", 1), lag: num(pl, "LinkLag") });
  }
  // Regions are set on groups here: a group whose plain tasks all use one (non-default) calendar
  // takes that region (the highest such group); a task whose group can't, stays in the default.
  const kidsOf = new Map<string | null, TaskRow[]>();
  for (const r of tasks) kidsOf.set(r.parent_id, [...(kidsOf.get(r.parent_id) ?? []), r]);
  const leafRegions = (id: string): Set<string> => {
    const ks = kidsOf.get(id);
    if (!ks?.length) return new Set([leafRegion.get(id) ?? DEFAULT_REGION_ID]);
    const all = new Set<string>();
    for (const k of ks) for (const r of leafRegions(k.id)) all.add(r);
    return all;
  };
  const setRegions = (parent: string | null) => {
    for (const r of kidsOf.get(parent) ?? []) {
      if (!kidsOf.get(r.id)?.length) continue;
      const rs = leafRegions(r.id);
      const only = rs.size === 1 ? [...rs][0] : null;
      if (only && only !== DEFAULT_REGION_ID) r.region = only;
      else setRegions(r.id);
    }
  };
  setRegions(null);

  for (const l of pending) {
    const source = idOf.get(l.pred);
    if (!source) continue;
    links.push({
      id: newId(), project_id: projectId, source_task_id: source, target_task_id: l.target,
      type: FROM_MSP[l.type] ?? 0, lag: Math.round(l.lag / (minutesPerDay * 10)), created_at: now, updated_at: now,
    });
  }
  const name = (txt(proj, "Title") || txt(proj, "Name").replace(/\.(xml|mpp)$/i, "") || fallbackName).trim();
  return {
    format: "ganttdammit", version: 1, exported_at: now,
    project: { id: projectId, name, calendar: JSON.stringify(calendar), created_at: now, updated_at: now },
    tasks, links,
  };
}
