import { isWorkday } from "../model/calendar";
import { addDays, daysBetween, startOfDay } from "../model/project";

export type ZoomLevel = "day" | "week" | "month";

const LEVELS: Record<ZoomLevel, { daysPerCol: number; min: number; max: number; pad: number }> = {
  day: { daysPerCol: 1, min: 18, max: 140, pad: 14 },
  week: { daysPerCol: 7, min: 36, max: 320, pad: 42 },
  month: { daysPerCol: 30.44, min: 40, max: 420, pad: 120 },
};

/** Column width for a slider position 0..100 (exponential: each step feels the same). */
export function columnWidth(level: ZoomLevel, value: number): number {
  const { min, max } = LEVELS[level];
  return Math.round(min * Math.pow(max / min, value / 100));
}

export const pxPerDay = (level: ZoomLevel, value: number) => columnWidth(level, value) / LEVELS[level].daysPerCol;

const ORDER: ZoomLevel[] = ["month", "week", "day"]; // coarse -> fine

/** Slider position (unclamped) that gives `ppd` pixels per day in `level`. */
function valueFor(level: ZoomLevel, ppd: number): number {
  const { min, max, daysPerCol } = LEVELS[level];
  return (100 * Math.log((ppd * daysPerCol) / min)) / Math.log(max / min);
}

/**
 * Zoom by `factor` (>1 = in), e.g. from a pinch. Moves the slider in equal
 * steps and, past either end, carries on into the next scale (Day/Week/Month)
 * at the same pixels-per-day, so pinching feels continuous.
 */
export function zoomBy(level: ZoomLevel, value: number, factor: number): { level: ZoomLevel; value: number } {
  const { min, max, daysPerCol } = LEVELS[level];
  const ppd = (min * Math.pow(max / min, value / 100) * factor) / daysPerCol;
  let i = ORDER.indexOf(level);
  let v = valueFor(level, ppd);
  while (v > 100 && i < ORDER.length - 1) v = valueFor(ORDER[++i], ppd);
  while (v < 0 && i > 0) v = valueFor(ORDER[--i], ppd);
  return { level: ORDER[i], value: Math.max(0, Math.min(100, v)) };
}

const startOfWeek = (d: Date) => addDays(startOfDay(d), -((d.getDay() + 6) % 7)); // Monday
const startOfMonth = (d: Date) => new Date(d.getFullYear(), d.getMonth(), 1);

/** Date range the timeline covers: all spans plus today, padded, on unit boundaries. */
export function timeRange(spans: { start: Date; end: Date }[], level: ZoomLevel, today = new Date()) {
  let min = startOfDay(today);
  let max = addDays(min, 1);
  for (const s of spans) {
    if (s.start < min) min = s.start;
    if (s.end > max) max = s.end;
  }
  const { pad } = LEVELS[level];
  let start = addDays(min, -pad);
  let end = addDays(max, pad * 2);
  if (level === "month") {
    start = startOfMonth(start);
    end = startOfMonth(addDays(end, 31));
  } else {
    start = startOfWeek(start);
    end = addDays(startOfWeek(end), 7);
  }
  return { start, end, days: daysBetween(start, end) };
}

export interface ScaleCell {
  start: Date;
  days: number;
  label: string;
  weekend?: boolean;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August",
  "September", "October", "November", "December"];

function isoWeek(d: Date) {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7));
  const y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return Math.ceil(((t.getTime() - y0.getTime()) / 86_400_000 + 1) / 7);
}

/** Cells of one unit across the range, clipped to it. */
function cells(start: Date, end: Date, next: (d: Date) => Date, first: (d: Date) => Date, label: (d: Date) => string) {
  const out: ScaleCell[] = [];
  for (let d = first(start); d < end; d = next(d)) {
    const s = d < start ? start : d;
    const e = next(d) > end ? end : next(d);
    out.push({ start: s, days: daysBetween(s, e), label: label(d) });
  }
  return out;
}

export function scaleRows(range: { start: Date; end: Date }, level: ZoomLevel): { top: ScaleCell[]; bottom: ScaleCell[] } {
  const { start, end } = range;
  const month = (d: Date) => new Date(d.getFullYear(), d.getMonth() + 1, 1);
  const year = (d: Date) => new Date(d.getFullYear() + 1, 0, 1);
  if (level === "month") {
    return {
      top: cells(start, end, year, (d) => new Date(d.getFullYear(), 0, 1), (d) => String(d.getFullYear())),
      bottom: cells(start, end, month, startOfMonth, (d) => MONTHS[d.getMonth()]),
    };
  }
  const top = cells(start, end, month, startOfMonth, (d) => `${MONTHS_LONG[d.getMonth()]} ${d.getFullYear()}`);
  if (level === "week") {
    return { top, bottom: cells(start, end, (d) => addDays(d, 7), startOfWeek, (d) => `W${isoWeek(d)}`) };
  }
  const bottom = cells(start, end, (d) => addDays(d, 1), startOfDay, (d) => String(d.getDate()));
  bottom.forEach((c) => (c.weekend = !isWorkday(c.start))); // shaded: non-working days (Preferences)
  return { top, bottom };
}
