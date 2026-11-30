/**
 * Working-day calendar. Task durations and dependency lags count working days;
 * start dates land on working days. Default: Monday–Friday, minus any named
 * holidays (date ranges set in Preferences).
 *
 * Dates are local midnights. Spans are half-open: a task covers
 * [start, end), so `end` is the day after its last working day.
 *
 * The active calendar is module state (set from Preferences) so the pure date
 * maths below doesn't need it threaded through every call.
 */

/** Index = Date.getDay(): 0 Sunday … 6 Saturday. */
export type WorkWeek = readonly boolean[];
export const DEFAULT_WORK_WEEK: WorkWeek = [false, true, true, true, true, true, false];

let week: WorkWeek = DEFAULT_WORK_WEEK;

export function setWorkWeek(w: WorkWeek) {
  // At least one working day, or nothing could ever be scheduled.
  week = w.length === 7 && w.some(Boolean) ? [...w] : DEFAULT_WORK_WEEK;
}

// Holidays could, in theory, cover every remaining working day; stepping
// functions below give up after this many days rather than loop forever.
const MAX_STEPS = 100_000;
export const getWorkWeek = (): WorkWeek => week;

const day = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const dayKey = (d: Date) => d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();

/** A named holiday: every day from `start` to `end`, inclusive, is a day off. */
export interface Holiday {
  id: string;
  name: string;
  start: Date;
  end: Date;
}
let holidays = new Map<number, string>(); // day → holiday name

export function setHolidays(list: readonly Holiday[]) {
  const m = new Map<number, string>();
  for (const h of list) {
    let a = day(h.start, 0), b = day(h.end, 0);
    if (b < a) [a, b] = [b, a];
    for (let x = a, n = 0; x <= b && n < 3660; x = day(x, 1), n++) m.set(dayKey(x), h.name || "Holiday");
  }
  holidays = m;
}
/** The holiday on `d`, if any (its name). */
export const holidayOn = (d: Date): string | undefined => holidays.get(dayKey(d));

/** A working day: on in the working week, and not a holiday. */
export const isWorkday = (d: Date) => week[d.getDay()] && !holidays.has(dayKey(d));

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
