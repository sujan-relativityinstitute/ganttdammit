/**
 * Working-day calendar. Task durations and dependency lags count working days;
 * start dates land on working days. Default: Monday–Friday, minus any named
 * holidays (date ranges set in Preferences).
 *
 * Regions: a project can have several, each a calendar of its own (a working
 * week, plus the holidays for all regions and its own). A group's tasks count
 * their days in the group's region (model: regionOf). The first region is the
 * default, for everything not in a group with a region.
 *
 * Dates are local midnights. Spans are half-open: a task covers
 * [start, end), so `end` is the day after its last working day.
 *
 * The calendars are module state (set from the project), and the date maths
 * below works in the *current* region: `inRegion(id, fn)` runs `fn` in a task's
 * region; outside it, the default region applies. That keeps the region out of
 * every call while each task still counts its own days.
 */

/** Index = Date.getDay(): 0 Sunday … 6 Saturday. */
export type WorkWeek = readonly boolean[];
export const DEFAULT_WORK_WEEK: WorkWeek = [false, true, true, true, true, true, false];

// Holidays could, in theory, cover every remaining working day; stepping
// functions below give up after this many days rather than loop forever.
const MAX_STEPS = 100_000;

const day = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const dayKey = (d: Date) => d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();

/** A named holiday: every day from `start` to `end`, inclusive, is a day off. */
export interface Holiday {
  id: string;
  name: string;
  start: Date;
  end: Date;
}

// ---- the project's calendar, as stored ------------------------------------------------------

/** A region: a name and its working week (index = Date.getDay()). */
export interface Region {
  id: string;
  name: string;
  workWeek: boolean[];
}
/** A holiday as stored and edited: dates "YYYY-MM-DD", inclusive; the regions that take it (none listed = every region). */
export interface HolidaySpec {
  id: string;
  name: string;
  start: string;
  end: string;
  regions: string[];
}
/** A project's working calendar. regions[0] is the default region; there's always at least one. */
export interface ProjectCalendar {
  regions: Region[];
  holidays: HolidaySpec[];
}
export const DEFAULT_REGION_ID = "main";
export const defaultCalendar = (): ProjectCalendar => ({
  regions: [{ id: DEFAULT_REGION_ID, name: "Main", workWeek: [...DEFAULT_WORK_WEEK] }],
  holidays: [],
});

const fromIso = (s: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s ?? "");
  return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
};
const validWeek = (w: unknown): w is boolean[] => Array.isArray(w) && w.length === 7 && w.some(Boolean);

/** A stored calendar, made safe to use (null if it isn't one). */
export function parseCalendar(json: string | null | undefined): ProjectCalendar | null {
  if (!json) return null;
  try {
    const v = JSON.parse(json);
    const regions: Region[] = (Array.isArray(v?.regions) ? v.regions : [])
      .filter((r: any) => r && typeof r.id === "string")
      .map((r: any) => ({ id: r.id, name: String(r.name ?? ""), workWeek: validWeek(r.workWeek) ? r.workWeek.map(Boolean) : [...DEFAULT_WORK_WEEK] }));
    if (!regions.length) return null;
    const ids = new Set(regions.map((r) => r.id));
    const holidays: HolidaySpec[] = (Array.isArray(v?.holidays) ? v.holidays : [])
      .filter((h: any) => h && typeof h.start === "string")
      .map((h: any) => {
        // Saved before a holiday could have several regions: one `region` (null = all).
        const listed: string[] = Array.isArray(h.regions) ? h.regions : h.region ? [h.region] : [];
        return { id: String(h.id ?? crypto.randomUUID()), name: String(h.name ?? ""), start: h.start, end: h.end || h.start, regions: listed.filter((r) => ids.has(r)) };
      });
    return { regions, holidays };
  } catch {
    return null;
  }
}

/** What the schedule depends on (weeks and holiday dates per region, not names): changes re-settle it. */
export const calendarKey = (c: ProjectCalendar) =>
  c.regions.map((r) => `${r.id}:${r.workWeek.map(Number).join("")}`).join(",") +
  "|" + c.holidays.map((h) => `${h.start}~${h.end}@${h.regions.join("+")}`).join(",");

// ---- the calendars in use -------------------------------------------------------------------

interface Cal {
  week: boolean[];
  holidays: Map<number, string>; // day → holiday name
}
const mkCal = (week: WorkWeek): Cal => ({ week: [...week], holidays: new Map() });
let def: Cal = mkCal(DEFAULT_WORK_WEEK);
let cals = new Map<string, Cal>([[DEFAULT_REGION_ID, def]]);
let names = new Map<string, string>([[DEFAULT_REGION_ID, "Main"]]);
let cur: Cal = def;
let applied: ProjectCalendar | null = null;

const addHoliday = (c: Cal, a0: Date, b0: Date, name: string) => {
  let a = day(a0, 0), b = day(b0, 0);
  if (b < a) [a, b] = [b, a];
  for (let x = a, n = 0; x <= b && n < 3660; x = day(x, 1), n++) c.holidays.set(dayKey(x), name || "Holiday");
};

/** Use a project's calendar for all the date maths (cheap to call again with the same one). */
export function applyCalendar(c: ProjectCalendar) {
  if (c === applied) return;
  applied = c;
  cals = new Map();
  names = new Map();
  for (const r of c.regions) {
    cals.set(r.id, mkCal(validWeek(r.workWeek) ? r.workWeek : DEFAULT_WORK_WEEK));
    names.set(r.id, r.name);
  }
  if (!cals.size) cals.set(DEFAULT_REGION_ID, mkCal(DEFAULT_WORK_WEEK));
  def = cals.values().next().value!;
  cur = def;
  for (const h of c.holidays) {
    const a = fromIso(h.start), b = fromIso(h.end || h.start);
    if (!a || !b) continue;
    const listed = h.regions.filter((r) => cals.has(r));
    for (const x of listed.length ? listed.map((r) => cals.get(r)!) : cals.values()) addHoliday(x, a, b, h.name);
  }
}

/** Run `fn` with the date maths in region `id` (unknown or null: the default region). */
export function inRegion<T>(id: string | null | undefined, fn: () => T): T {
  const prev = cur;
  cur = (id && cals.get(id)) || def;
  try {
    return fn();
  } finally {
    cur = prev;
  }
}
/** How many regions the calendar has (region UI only shows once there are two). */
export const regionCount = () => cals.size;
/** A region that exists and isn't the default one (the first). */
export const isOtherRegion = (id: string | null | undefined) => !!id && cals.has(id) && id !== cals.keys().next().value;
export const regionName = (id: string | null | undefined) => names.get((id && cals.has(id) ? id : null) ?? [...cals.keys()][0]) ?? "";

/** Set the default region's working week (tests; the app sets whole calendars). */
export function setWorkWeek(w: WorkWeek) {
  // At least one working day, or nothing could ever be scheduled.
  def.week = w.length === 7 && w.some(Boolean) ? [...w] : [...DEFAULT_WORK_WEEK];
  applied = null;
}
export const getWorkWeek = (): WorkWeek => cur.week;

/** Set the default region's holidays (tests; the app sets whole calendars). */
export function setHolidays(list: readonly Holiday[]) {
  def.holidays = new Map();
  for (const h of list) addHoliday(def, h.start, h.end, h.name);
  applied = null;
}
/** The holiday on `d` in the current region, if any (its name). */
export const holidayOn = (d: Date): string | undefined => cur.holidays.get(dayKey(d));

const workIn = (c: Cal, d: Date) => c.week[d.getDay()] && !c.holidays.has(dayKey(d));
/** A working day in the current region: on in its working week, and not a holiday. */
export const isWorkday = (d: Date) => workIn(cur, d);
/** A day off in every region: only these get the narrow, shaded day columns. */
export const isOffEverywhere = (d: Date) => {
  for (const c of cals.values()) if (workIn(c, d)) return false;
  return true;
};
/**
 * A narrow, shaded day column: a day off, in a project with one region. With several
 * regions no column narrows (even a day off in all of them, which looked odd); each
 * row shades its own region's days off instead.
 */
export const isNarrowDay = (d: Date) => cals.size === 1 && isOffEverywhere(d);
/** Off in region `id` while some other region works: shaded in that region's rows only. */
export const isRegionOnlyOff = (id: string | null | undefined, d: Date) => {
  const c = (id && cals.get(id)) || def;
  return !workIn(c, d) && !isOffEverywhere(d);
};
/** Every holiday on `d`, for the header's note: "Name", or "Name (Region)" for one region's. */
export function holidayLabel(d: Date): string | undefined {
  if (!applied) return def.holidays.get(dayKey(d));
  const k = dayKey(d);
  const out: string[] = [];
  for (const h of applied.holidays) {
    const a = fromIso(h.start), b = fromIso(h.end || h.start);
    if (!a || !b) continue;
    const lo = Math.min(dayKey(a), dayKey(b)), hi = Math.max(dayKey(a), dayKey(b));
    if (k < lo || k > hi) continue;
    const name = h.name || "Holiday";
    const listed = h.regions.filter((r) => cals.has(r));
    out.push(listed.length && cals.size > 1 ? `${name} (${listed.map((r) => names.get(r)).join(", ")})` : name);
  }
  return out.length ? [...new Set(out)].join(", ") : undefined;
}

/** `d` if it's a working day, else the next one. */
export function nextWorkday(d: Date): Date {
  let x = day(d, 0);
  for (let n = 0; !isWorkday(x) && n < MAX_STEPS; n++) x = day(x, 1);
  return x;
}

/** `d` if it's a working day, else the previous one. */
export function prevWorkday(d: Date): Date {
  let x = day(d, 0);
  for (let n = 0; !isWorkday(x) && n < MAX_STEPS; n++) x = day(x, -1);
  return x;
}

/**
 * Move `n` working days from `d` (n may be negative). From a working day,
 * +1 is the next working day. Used for exclusive ends and lags.
 */
export function addWorkdays(d: Date, n: number): Date {
  let x = day(d, 0);
  const step = n < 0 ? -1 : 1;
  let left = Math.abs(n);
  for (let guard = 0; left > 0 && guard < MAX_STEPS; guard++) {
    x = day(x, step);
    if (isWorkday(x)) left--;
  }
  return x;
}

/** Exclusive end of a task of `duration` working days starting `start`: the day after its last working day. */
export function workEnd(start: Date, duration: number): Date {
  const first = nextWorkday(start);
  const last = addWorkdays(first, Math.max(1, duration) - 1);
  return day(last, 1);
}

/** Working days in [a, b). Negative if b is before a. */
export function workdaysBetween(a: Date, b: Date): number {
  if (b < a) return -workdaysBetween(b, a);
  let n = 0;
  for (let x = day(a, 0); x < b; x = day(x, 1)) if (isWorkday(x)) n++;
  return n;
}

/** Working days from `start` through `last`, inclusive (at least 1). */
export const workdaysThrough = (start: Date, last: Date) => Math.max(1, workdaysBetween(start, day(last, 1)));
