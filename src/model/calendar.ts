/**
 * Working-day calendar. Task durations and dependency lags count working days;
 * start dates land on working days. Default: Monday–Friday.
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
export const getWorkWeek = (): WorkWeek => week;

const day = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

export const isWorkday = (d: Date) => week[d.getDay()];

/** `d` if it's a working day, else the next one. */
export function nextWorkday(d: Date): Date {
  let x = day(d, 0);
  while (!isWorkday(x)) x = day(x, 1);
  return x;
}

/** `d` if it's a working day, else the previous one. */
export function prevWorkday(d: Date): Date {
  let x = day(d, 0);
  while (!isWorkday(x)) x = day(x, -1);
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
  while (left > 0) {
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
