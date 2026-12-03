import { dayFirst } from "./dateFormat";
/**
 * Quick-entry parser for the tasklist's inline editor.
 *
 *   "Design review [11/20, 11/24]"  -> name "Design review", Nov 20 – Nov 24 (inclusive, 5 days)
 *   "Build [20 Nov, 7]"             -> name "Build", starts Nov 20, 7 days
 *   "Ship [, 3]"                    -> keep start, 3 days
 *   "Kickoff [tomorrow]"            -> starts tomorrow, keep duration
 *   "Launch [0]"                    -> a milestone (zero duration); "[3]" alone is a length
 *
 * Rules:
 * - The first [...] anywhere in the text holds the dates; the rest is the name.
 * - Inside: [start, end-or-duration]. Separator: "," or ";" or "-" (also – —).
 *   Either side may be blank. "-" inside a date (11-20-26) is read as part of the date.
 * - Second value: a plain integer (optionally "d"/"days") is a duration in working
 *   days (0 = a milestone); "2w"/"2 weeks" and "2m"/"2mo"/"2 months" are calendar weeks / months,
 *   counted in the working days they contain; anything else must be a date and is
 *   the inclusive end day.
 *   Exception: a trailing 4-digit number is read as a year ("[Nov 20, 2026]").
 * - Dates: 11/20/26, 11/20/2026, 11/20, 2026-11-20, 20 Nov, Nov 20, 20 November 2026,
 *   Nov 20 2026, 20nov, today, tomorrow, yesterday. Numeric dates are month/day (US).
 * - No year: for a task being created, the next time that date comes round, today
 *   included (typed in December, "9/12" means next September); editing an existing
 *   task, the year closest to its current date (parseEntry's `near`). An end date with no year goes with the start date
 *   ("[12/28, 1/5]" ends in January after it; see parseSecond). Editing a date cell is different: there a
 *   yearless date takes the year nearest the date it replaces (parseDate's `near`).
 */

export interface ParsedEntry {
  /** Text with the [...] removed and whitespace tidied. May be "". */
  name: string;
  /** Local midnight. */
  start?: Date;
  /** Inclusive last day, local midnight. Mutually exclusive with `duration`. */
  end?: Date;
  /** Days. */
  duration?: number;
  /** Calendar weeks; turned into working days once the start is known (`durationDays`). */
  weeks?: number;
  /** Calendar months; turned into working days once the start is known (`durationDays`). */
  months?: number;
  /** Set when the brackets couldn't be understood; name is still usable. */
  error?: string;
}

import { nextWorkday, workdaysBetween } from "../model/calendar";

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const DAY_MS = 86_400_000;

export const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

/** Whole days from a to b (local dates; DST-safe). */
export const daysBetween = (a: Date, b: Date) =>
  Math.round((startOfDay(b).getTime() - startOfDay(a).getTime()) / DAY_MS);

function monthIndex(word: string): number {
  const w = word.toLowerCase().replace(/\.$/, "");
  if (w.length < 3) return -1;
  // "sept" is a common spelling that isn't a prefix of "september" truncated to 3
  return MONTHS.findIndex((m, i) => {
    const full = ["january", "february", "march", "april", "may", "june", "july",
      "august", "september", "october", "november", "december"][i];
    return full.startsWith(w) || (w === "sept" && m === "sep");
  });
}

function makeDate(year: number | null, month: number, day: number, today: Date, near?: Date): Date | null {
  if (year !== null) {
    const y = year < 100 ? year + 2000 : year;
    const d = new Date(y, month, day);
    return d.getMonth() !== month || d.getDate() !== day ? null : d; // e.g. 2/30
  }
  // No year. Near a date (editing one): whichever year lands closest to it.
  if (near) {
    let best: Date | null = null;
    for (const y of [near.getFullYear() - 1, near.getFullYear(), near.getFullYear() + 1]) {
      const d = new Date(y, month, day);
      if (d.getMonth() !== month || d.getDate() !== day) continue;
      if (!best || Math.abs(daysBetween(d, near)) < Math.abs(daysBetween(best, near))) best = d;
    }
    return best;
  }
  // Otherwise the next time it comes round, from `today` on (Feb 29: the next leap year).
  for (let y = today.getFullYear(), n = 0; n < 9; y++, n++) {
    const d = new Date(y, month, day);
    if (d.getMonth() === month && d.getDate() === day && d >= today) return d;
  }
  return null;
}

/**
 * A typed date, or null. With no year it's the next one from `today` on, or, given `near`
 * (a date being edited), the one closest to it.
 */
export function parseDate(raw: string, today: Date = new Date(), near?: Date): Date | null {
  const s = raw
    .trim()
    .toLowerCase()
    .replace(/(\d)(st|nd|rd|th)\b/g, "$1") // 20th -> 20
    .replace(/\s+/g, " ");
  if (!s) return null;

  const t0 = startOfDay(today);
  if (s === "today" || s === "tod") return t0;
  if (s === "tomorrow" || s === "tmrw" || s === "tom") return new Date(t0.getTime() + DAY_MS);
  if (s === "yesterday") return new Date(t0.getTime() - DAY_MS);

  let m: RegExpMatchArray | null;

  // 2026-11-20
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/)))
    return makeDate(+m[1], +m[2] - 1, +m[3], t0, near);

  // 11/20, 11/20/26, 11-20-2026, 11.20.26  (month first; day first in a day-first date format)
  if ((m = s.match(/^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2}|\d{4}))?$/)))
    return dayFirst()
      ? makeDate(m[3] ? +m[3] : null, +m[2] - 1, +m[1], t0, near)
      : makeDate(m[3] ? +m[3] : null, +m[1] - 1, +m[2], t0, near);

  // 20 nov, 20nov, 20 november 2026, 20-nov-26
  if ((m = s.match(/^(\d{1,2})[ -]?([a-z]+)\.?(?:[ ,-]+(\d{2}|\d{4}))?$/))) {
    const mi = monthIndex(m[2]);
    if (mi >= 0) return makeDate(m[3] ? +m[3] : null, mi, +m[1], t0, near);
  }

  // nov 20, nov 20 2026, november 20, 2026
  if ((m = s.match(/^([a-z]+)\.?[ -]?(\d{1,2})(?:[ ,-]+(\d{2}|\d{4}))?$/))) {
    const mi = monthIndex(m[1]);
    if (mi >= 0) return makeDate(m[3] ? +m[3] : null, mi, +m[2], t0, near);
  }

  return null;
}

/** Returns a (working) day count for "5", "5d", "5 days"; otherwise null. */
export function parseDuration(raw: string): number | null {
  const m = raw.trim().toLowerCase().match(/^(\d+)\s*(d|days?)?$/);
  return m ? +m[1] : null;
}

/** Returns a week count for "2w", "2 wks", "2 weeks"; otherwise null. */
export function parseWeeks(raw: string): number | null {
  const m = raw.trim().toLowerCase().match(/^(\d+)\s*(w|wks?|weeks?)$/);
  return m ? +m[1] : null;
}

/** A typed length: working days, calendar weeks or calendar months; null if it isn't one. */
export function parseLength(raw: string): Pick<ParsedEntry, "duration" | "weeks" | "months"> | null {
  const mo = parseMonths(raw);
  if (mo !== null) return mo >= 1 ? { months: mo } : null;
  const w = parseWeeks(raw);
  if (w !== null) return w >= 1 ? { weeks: w } : null;
  const n = parseDuration(raw);
  return n !== null ? { duration: n } : null; // 0 = milestone
}

/** Returns a month count for "4m", "4mo", "4 mos", "4 months"; otherwise null. */
export function parseMonths(raw: string): number | null {
  const m = raw.trim().toLowerCase().match(/^(\d+)\s*(m|mos?|mths?|months?)$/);
  return m ? +m[1] : null;
}

/** `start` plus `n` calendar months; a day the month lacks clamps to its end (Jan 31 + 1 = Feb 28). */
export function addMonths(start: Date, n: number): Date {
  const y = start.getFullYear(), m = start.getMonth() + n;
  const last = new Date(y, m + 1, 0).getDate();
  return new Date(y, m, Math.min(start.getDate(), last));
}

/**
 * The entry's length in working days for a task starting on `start`, or
 * undefined if it sets none. Days are working days; weeks and months are
 * calendar spans, counted in the working days they contain.
 */
export function durationDays(p: Pick<ParsedEntry, "duration" | "weeks" | "months">, start: Date): number | undefined {
  if (p.duration !== undefined) return p.duration; // 0 = milestone
  const s = nextWorkday(start);
  if (p.weeks) return Math.max(1, workdaysBetween(s, new Date(s.getFullYear(), s.getMonth(), s.getDate() + 7 * p.weeks)));
  if (p.months) return Math.max(1, workdaysBetween(s, addMonths(s, p.months)));
  return undefined;
}

type Second = { end: Date } | Pick<ParsedEntry, "duration" | "weeks" | "months"> | null;

function parseSecond(raw: string, today: Date, start?: Date): Second | "bad" {
  if (!raw.trim()) return null;
  // Looks like a length ("5", "2w", "3m")? Then it must be a valid one (0 isn't).
  if ((parseMonths(raw) ?? parseWeeks(raw) ?? parseDuration(raw)) !== null) return parseLength(raw) ?? "bad";
  // A yearless end date goes with the start: the year that lands it from a month before the
  // start to 11 months after ("[12/28, 1/5]" ends in January; "[11/24, 11/20]" is still a typo).
  const d = parseDate(raw, today, start ? new Date(start.getFullYear(), start.getMonth(), start.getDate() + 150) : undefined);
  return d ? { end: d } : "bad";
}

/**
 * `near`: set when the entry edits an existing task (its current start). Then a yearless
 * start date takes the year closest to it, as in a date cell; the "next time it comes
 * round" rule is only for a task being created.
 */
export function parseEntry(input: string, today: Date = new Date(), near?: Date): ParsedEntry {
  const open = input.indexOf("[");
  const close = open >= 0 ? input.indexOf("]", open) : -1;
  const tidy = (s: string) => s.replace(/\s+/g, " ").trim();

  if (open < 0) return { name: tidy(input) };
  if (close < 0) return { name: tidy(input.slice(0, open)), error: "Missing ]" };

  const name = tidy(input.slice(0, open) + " " + input.slice(close + 1));
  const inside = input.slice(open + 1, close);
  if (!inside.trim()) return { name };
  // Just a length: "[3]", "[2w]", "[0]" (a milestone). Keeps the start.
  const len = parseLength(inside);
  if (len) return { name, ...len };

  // Separators can also appear inside dates ("Nov 20, 2026", "11-20-26"), so
  // build candidate readings in priority order and take the first where both
  // halves make sense:
  //   1. split at a ";"            (never part of a date)
  //   2. whole thing as one date, if it ends in ", 2026"-style year
  //   3. split at a ","
  //   4. whole thing as one date   ("11-20-26", "2026-11-20", "20-nov-26")
  //   5. split at a "-", "–" or "—"
  const at = (re: RegExp): [string, string][] =>
    [...inside.matchAll(re)].map((x) => [inside.slice(0, x.index!), inside.slice(x.index! + x[0].length)]);
  const whole: [string, string] = [inside, ""];
  const splits: [string, string][] = [
    ...at(/;/g),
    ...(/,\s*\d{4}\s*$/.test(inside) ? [whole] : []),
    ...at(/,/g),
    whole,
    ...at(/[-–—]/g),
  ];

  for (const [a, b] of splits) {
    const start = a.trim() ? parseDate(a, today, near) : undefined;
    if (start === null) continue;
    const second = parseSecond(b, today, start);
    if (second === "bad") continue;
    if (start && second && "end" in second && second.end < start)
      return { name, error: "End date is before start date" };
    return { name, start, ...(second ?? {}) };
  }

  // Report against the most likely intended split: first separator found.
  const [a, b] = splits.find((s) => s !== whole) ?? whole;
  if (a.trim() && !parseDate(a, today, near)) return { name, error: `Can't read date "${a.trim()}"` };
  return { name, error: `Can't read "${b.trim()}" as an end date or a length (5, 5d, 2w, 3m)` };
}
