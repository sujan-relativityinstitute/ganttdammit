/**
 * The Overview view's content: a summary of the plan for presenting, worked out from the plan
 * as it is (always live; nothing extra is saved). Facts only: dates, how much is done, which
 * dates are pinned. No judgement about delays: reading the plan is the PM's job.
 *
 * Rows come from the plan's own structure, whatever it is:
 *   - each top-level group is a row; its bars are what's directly inside it (inner groups as
 *     their span, plain tasks as themselves); anything deeper rolls up into its group's bar
 *   - plain tasks at the top level (outside any group) share one row named after the project;
 *     a plan with no groups at all is just that row
 *   - milestones show in their row, and every milestone is also on the key-dates strip
 * Bars in a row are packed into as few lines as fit: one joins a line once the bar before it
 * on that line has ended.
 */
import { childrenOf, descendantsOf, hasChildren, isMilestone, nameWithRegion, regionOf, rollupProgress, spanOf, usesRegions, type Id, type Project } from "./project";
import { regionName } from "./calendar";

export interface OverviewBar {
  id: Id;
  name: string;
  start: Date;
  end: Date; // exclusive
  /** 0..1 */
  progress: number;
  /** Packed line within its row, 0 = top. */
  lane: number;
  isGroup: boolean;
}
export interface OverviewMilestone {
  id: Id;
  name: string;
  /** The milestone's day (it sits at the end of it). */
  date: Date;
  pinned: boolean;
  done: boolean;
}
export interface OverviewRow {
  id: Id | "loose";
  name: string;
  /** 0..1, by working time */
  progress: number;
  /** Region names in the row (only once the plan uses regions). */
  regions: string[];
  bars: OverviewBar[];
  lanes: number;
  milestones: OverviewMilestone[];
}
export interface Overview {
  rows: OverviewRow[];
  /** Every milestone, by date; names made unique with their row's name where two share one. */
  keyDates: OverviewMilestone[];
  start: Date;
  end: Date;
}

/** Pack bars into lines: each goes on the first line whose last bar has ended. Returns the line count. */
function pack(bars: OverviewBar[]): number {
  const ends: Date[] = [];
  for (const b of [...bars].sort((a, c) => a.start.getTime() - c.start.getTime() || c.end.getTime() - a.end.getTime())) {
    let k = ends.findIndex((e) => e <= b.start);
    if (k < 0) {
      k = ends.length;
      ends.push(b.end);
    } else ends[k] = b.end;
    b.lane = k;
  }
  return Math.max(1, ends.length);
}

export function buildOverview(p: Project, projectName: string): Overview {
  const regionsOn = usesRegions(p);
  const milestone = (id: Id): OverviewMilestone => {
    const s = spanOf(p, id);
    return { id, name: p.tasks[id].text, date: s.start, pinned: p.tasks[id].pinned, done: p.tasks[id].progress >= 1 };
  };
  const bar = (id: Id): OverviewBar => {
    const s = spanOf(p, id), group = hasChildren(p, id);
    return { id, name: nameWithRegion(p, id, regionsOn), start: s.start, end: s.end, progress: group ? rollupProgress(p, id) : p.tasks[id].progress, lane: 0, isGroup: group };
  };
  const rows: OverviewRow[] = [];
  const loose: Id[] = [];
  const msRow = new Map<Id, string>(); // milestone → its row's name
  for (const t of childrenOf(p, null)) {
    if (!hasChildren(p, t.id)) {
      if (!isMilestone(p, t.id)) loose.push(t.id);
      continue;
    }
    const bars = childrenOf(p, t.id).filter((c) => !isMilestone(p, c.id)).map((c) => bar(c.id));
    const milestones = descendantsOf(p, t.id).filter((id) => isMilestone(p, id)).map(milestone);
    milestones.forEach((m) => msRow.set(m.id, t.text));
    const regions = regionsOn ? [...new Set([t.id, ...descendantsOf(p, t.id)].filter((id) => !hasChildren(p, id)).map((id) => regionName(regionOf(p, id))))] : [];
    rows.push({ id: t.id, name: t.text, progress: rollupProgress(p, t.id), regions, bars, lanes: pack(bars), milestones });
  }
  if (loose.length) {
    const bars = loose.map(bar);
    let done = 0, total = 0;
    for (const id of loose) {
      done += p.tasks[id].duration * p.tasks[id].progress;
      total += p.tasks[id].duration;
    }
    const looseRow: OverviewRow = { id: "loose", name: projectName, progress: total ? done / total : 0, regions: [], bars, lanes: pack(bars), milestones: [] };
    // with groups as well, the project's own loose tasks come after them; alone, it's the only row
    rows.push(looseRow);
  }
  // key dates: every milestone in the plan, by date
  const all = Object.keys(p.tasks).filter((id) => isMilestone(p, id)).map(milestone).sort((a, b) => a.date.getTime() - b.date.getTime());
  const count = new Map<string, number>();
  for (const m of all) count.set(m.name, (count.get(m.name) ?? 0) + 1);
  const keyDates = all.map((m) => (count.get(m.name)! > 1 && msRow.has(m.id) ? { ...m, name: `${m.name} (${msRow.get(m.id)})` } : m));
  // the span shown: every bar and milestone
  const times = [...rows.flatMap((r) => r.bars.flatMap((b) => [b.start.getTime(), b.end.getTime()])), ...all.map((m) => m.date.getTime())];
  const now = new Date();
  const start = times.length ? new Date(Math.min(...times)) : now, end = times.length ? new Date(Math.max(...times)) : now;
  return { rows, keyDates, start, end };
}
