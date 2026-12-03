/**
 * Baseline comparison: each plain task's dates saved by "Set baseline" (ops.setBaseline)
 * against where it is now. A group's baseline spans its tasks' baselines.
 */
import { workdaysBetween } from "./calendar";
import { inTaskRegion, leavesOf, spanOf, type Id, type Project } from "./project";

export const hasBaseline = (p: Project) => Object.values(p.tasks).some((t) => t.baseline);

/** The day the baseline was set (the latest, if tasks differ), or null if unknown or there's none. */
export function baselineTakenAt(p: Project): Date | null {
  let at: Date | null = null;
  for (const t of Object.values(p.tasks)) if (t.baseline?.at && (!at || t.baseline.at > at)) at = t.baseline.at;
  return at;
}

/** The baseline span (end exclusive) of a task or group, or null if none of it was in the baseline. */
export function baselineOf(p: Project, id: Id): { start: Date; end: Date } | null {
  let start: Date | null = null, end: Date | null = null;
  for (const c of leavesOf(p, id)) {
    const b = p.tasks[c]?.baseline;
    if (!b) continue;
    if (!start || b.start < start) start = b.start;
    if (!end || b.end > end) end = b.end;
  }
  return start && end ? { start, end } : null;
}

/**
 * How many working days later (+) or earlier (−) it ends than in the baseline, in its own
 * region; null if it wasn't in the baseline.
 */
export function endVariance(p: Project, id: Id): number | null {
  const b = baselineOf(p, id);
  if (!b) return null;
  const now = spanOf(p, id).end;
  if (now.getTime() === b.end.getTime()) return 0;
  return inTaskRegion(p, id, () => (now > b.end ? workdaysBetween(b.end, now) : -workdaysBetween(now, b.end)));
}

/** "+3d", "−2d", "0d", or "" (not in the baseline). */
export const varianceText = (v: number | null) => (v === null ? "" : v > 0 ? `+${v}d` : v < 0 ? `−${-v}d` : "0d");

/** A sentence for the hover note. */
export function varianceNote(v: number | null): string {
  if (v === null) return "Not in the baseline";
  if (v === 0) return "Ends on its baseline date";
  return `Ends ${Math.abs(v)} working day${Math.abs(v) === 1 ? "" : "s"} ${v > 0 ? "later" : "earlier"} than the baseline`;
}
