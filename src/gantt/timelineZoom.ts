import type { GanttStatic } from "dhtmlx-gantt";

export type ZoomLevel = "day" | "week" | "month";

/** Slider position 0..100 within the current level. */
export type ZoomValue = number;

const LEVELS: Record<ZoomLevel, { scales: any[]; minWidth: number; maxWidth: number }> = {
  day: {
    scales: [{ unit: "month", step: 1, format: "%F %Y" }, { unit: "day", step: 1, format: "%j" }],
    minWidth: 18, maxWidth: 140,
  },
  week: {
    scales: [{ unit: "month", step: 1, format: "%F %Y" }, { unit: "week", step: 1, format: "W%W" }],
    minWidth: 36, maxWidth: 320,
  },
  month: {
    scales: [{ unit: "year", step: 1, format: "%Y" }, { unit: "month", step: 1, format: "%M" }],
    minWidth: 40, maxWidth: 420,
  },
};

/** Exponential so each slider step feels like the same amount of zoom. */
export function columnWidth(level: ZoomLevel, value: ZoomValue): number {
  const { minWidth, maxWidth } = LEVELS[level];
  return Math.round(minWidth * Math.pow(maxWidth / minWidth, value / 100));
}

/**
 * Apply level + slider to the timeline, keeping the date at the centre of the
 * visible timeline where it was (otherwise zooming throws you to another month).
 */
export function applyTimelineZoom(gantt: GanttStatic, level: ZoomLevel, value: ZoomValue) {
  let centre: Date | null = null;
  try {
    const s = gantt.getScrollState();
    const visible = gantt.$task?.offsetWidth ?? 0;
    if (visible && gantt.getState().min_date) centre = gantt.dateFromPos(s.x + visible / 2);
  } catch {
    centre = null; // not rendered yet
  }

  gantt.config.scales = LEVELS[level].scales as typeof gantt.config.scales;
  gantt.config.scale_height = 50;
  gantt.config.min_column_width = columnWidth(level, value);
  gantt.render();

  if (centre) {
    const visible = gantt.$task?.offsetWidth ?? 0;
    gantt.scrollTo(Math.max(0, gantt.posFromDate(centre) - visible / 2), null);
  }
}
