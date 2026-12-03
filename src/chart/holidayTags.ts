import type { ProjectCalendar } from "../model/calendar";
import { addDays, isAncestor, regionOf, spanOf, type Id, type Project, type Row } from "../model/project";

/** A holiday's name shown in a group row (row index `row`), over [start, end). */
export interface HolidayTag {
  key: string;
  name: string;
  start: Date;
  end: Date;
  row: number;
}

/**
 * Holiday names on the timeline: in a group row, each holiday of its region that falls in the
 * group's span. A holiday shows on the innermost group that covers it (a shown subgroup in the
 * same region takes it), so it isn't repeated down the tree. Shared by the timeline and exports.
 */
export function holidayTags(p: Project, rows: Row[], calendar: ProjectCalendar): HolidayTag[] {
  if (!calendar.holidays.length) return [];
  const def = calendar.regions[0].id;
  const known = new Set(calendar.regions.map((r) => r.id));
  const groups: { id: Id; row: number; region: string; span: { start: Date; end: Date } }[] = [];
  rows.forEach((r, i) => {
    if (r.isSummary) groups.push({ id: r.task.id, row: i, region: regionOf(p, r.task.id) ?? def, span: spanOf(p, r.task.id) });
  });
  const out: HolidayTag[] = [];
  for (const h of calendar.holidays) {
    const [ys, ms, ds] = h.start.split("-").map(Number), [ye, me, de] = h.end.split("-").map(Number);
    if (!ys || !ye) continue;
    const start = new Date(ys, ms - 1, ds), end = addDays(new Date(ye, me - 1, de), 1);
    if (end <= start) continue;
    const regions = h.regions.filter((r) => known.has(r)); // none listed: every region
    const takes = (g: (typeof groups)[number]) => (!regions.length || regions.includes(g.region)) && g.span.start < end && g.span.end > start;
    for (const g of groups) {
      if (!takes(g)) continue;
      if (groups.some((c) => c !== g && c.region === g.region && takes(c) && isAncestor(p, g.id, c.id))) continue;
      out.push({ key: `${h.id}-${g.id}`, name: h.name, start, end, row: g.row });
    }
  }
  return out;
}
