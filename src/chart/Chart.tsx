import { DATE_FORMATS, formatDate, formatShort, setDateFormat, type DateFormatId } from "../entry/dateFormat";
import { setUndoLevels } from "../model/history";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ProjectStore } from "../data";
import { durationDays, parseDate, parseEntry, parseLength } from "../entry/parseEntry";
import { canvasToPng, chartPdf, drawChart } from "./exportChart";
import { applyCalendar, calendarKey, holidayLabel, holidayOn, inRegion, isNarrowDay, isWorkday, nextWorkday, prevWorkday, regionName, workdaysBetween, workdaysThrough, type ProjectCalendar } from "../model/calendar";
import { confirmDialog } from "../confirm";
import {
  addDays,
  childrenOf,
  ancestorsOf,
  findTasks,
  plannedSpanOf,
  outlineRows,
  daysBetween,
  descendantsOf,
  edit,
  hasChildren as hasKids,
  isAncestor,
  isDone,
  isMilestone,
  rollupProgress,
  spanOf,
  inTaskRegion,
  regionOf,
  nameWithRegion,
  usesRegions,
  startOfDay,
  visibleRows,
  FF,
  FS,
  SF,
  SS,
  type Draft,
  type Id,
  type Link,
  type LinkType,
  type Project,
} from "../model/project";
import { buildOverview } from "../model/overview";
import { OverviewView } from "./Overview";
import { LinkEditor } from "./LinkEditor";
import { FindBar } from "./FindBar";
import { tableToHtml, tableToTsv, taskTable, type Table, type TableCol } from "../interchange/table";
import { drawOverview, overviewPdf } from "./exportOverview";
import { baselineOf, baselineTakenAt, endVariance, hasBaseline, varianceText } from "../model/baseline";
import { criticalPath } from "../model/critical";
import { parseOutline } from "../entry/pasteOutline";
import { holidayTags } from "./holidayTags";
import {
  addLink,
  applyEntry,
  createBelow,
  createTask,
  DEFAULT_TASK_NAME,
  deleteLink,
  deleteTask,
  entryProblem,
  indent,
  moveBefore,
  moveStep,
  insertAfter,
  deleteMany,
  indentMany,
  outdentMany,
  copyTasks,
  pasteTasks,
  setPinned,
  setBaseline,
  clearBaseline,
  addOutline,
  type Clip,
  setDone,
  setColor,
  setProgress,
  setMilestone,
  moveDates,
  shiftMany,
  updateLink,
  moveTo,
  outdent,
  resize,
  setOpen,
  setOwner,
  setRegion,
  type OpResult,
  setNewTaskDays,
} from "../model/ops";
import { earliestStart, enforce, pinOverrun, relax } from "../model/schedule";
import { useProject } from "./useProject";
import { DAY_OFF_WIDTH, makeAxis, pxPerDay, scaleRows, timeRange, zoomFor, type ZoomLevel } from "./scale";
import { Icon } from "./icons";
import { DatePicker } from "./DatePicker";
import { COLOR_NAMES, PALETTE, colorVar, taskColors } from "./colors";
import "./chart.css";

export type { ZoomLevel } from "./scale";

/** What the toolbar can do to the chart. */
export interface ChartApi {
  indent(): void;
  outdent(): void;
  undo(): void;
  redo(): void;
  /** The chart drawn for a PNG or PDF (see exportChart.ts), titled `name`. */
  exportImage(format: "png" | "pdf", name: string): Promise<Blob | null>;
  /** Baseline: save today's plan to compare against (one undo step), forget it, or ask if there is one. */
  setBaseline(): void;
  clearBaseline(): void;
  hasBaseline(): boolean;
  /** Show a short note at the bottom of the chart (the toolbar's confirmations). */
  note(text: string): void;
  /** Fit to screen: the zoom that fits the whole plan across the timeline (null if it can't), then scrolls to its start. */
  fit(): { level: ZoomLevel; value: number } | null;
  /** Search (⌘F): open the find bar, or back to its field if it's open. */
  find(): void;
  /** Every task as a table, with the tasklist's columns (for the CSV / Excel exports). */
  table(): Table | null;
}

interface Props {
  store: ProjectStore;
  projectId: string;
  zoomLevel: ZoomLevel;
  zoomValue: number;
  /** Working days (index = getDay()); changing it re-settles every task's dates. */
  /** The project's working calendar (regions, working weeks, holidays); changes re-settle every task. */
  calendar: ProjectCalendar;
  /** Progress handle step, in percent (Preferences → Editing): 5–25, default 10. */
  progressStep?: number;
  /** Hotkey that inserts a task after the selected one (Preferences → Editing); Insert always does. */
  insertKey?: string;
  /** Length of a new task in working days (Preferences → Editing). */
  newTaskDays?: number;
  /** How many steps Undo can go back (Preferences → Editing). */
  undoLevels?: number;
  /** How dates show (Preferences → Editing); also whether typed 3/12 is day-first. */
  dateFormat?: DateFormatId;
  /** Pinch (trackpad) or Ctrl+wheel on the timeline: zoom by this factor (>1 = in). */
  onPinch?: (factor: number) => void;
  onError: (e: unknown) => void;
  onReady?: (api: ChartApi | null) => void;
  /** Called whenever Undo / Redo become (un)available, for the toolbar buttons. */
  onHistory?: (h: { canUndo: boolean; canRedo: boolean }) => void;
  /** Highlight the critical path (toolbar toggle): critical bars and links, slack on hover. */
  showCritical?: boolean;
  /** Show the baseline (toolbar Baseline menu): grey ghost bars at the baseline dates, variance on hover. */
  showBaseline?: boolean;
  /** Told whether the project has a baseline, and the day it was set, whenever that may have changed. */
  onBaseline?: (has: boolean, at: Date | null) => void;
  /** Row height (Preferences → View). App remounts the chart when it changes. */
  density?: Density;
  /** "Dates on hover" (Preferences → View, off by default): a bar's dates and length, a group's total. */
  hoverDates?: boolean;
  /** Timeline (the editor) or Overview (the summary for presenting; Overview.tsx). */
  mode?: "timeline" | "overview";
  /** The project's name (the Overview names its loose-tasks row after it). */
  projectName?: string;
}

/**
 * Row density (Preferences → View → Row height): Comfortable or Compact. The sizes below
 * follow it (live bindings, read by the timeline, the link routing and the export); the CSS
 * gets the same through variables on .gd-root (densityVars). Set before the chart renders.
 */
export type Density = "comfortable" | "compact";
const DENSITY = {
  //            row  bar  diamond  pin ring  pin  bracket top / height  holiday name top / height / font
  //            link line, the dashed stretch behind bars, arrowhead half-width / length,
  //            lane: the even spacing between neighbouring links (room for an arrowhead beside a line)
  comfortable: { row: 30, bar: 22, ms: 15, ring: 14, pin: 10, bTop: 8, bH: 15, holTop: 2, holH: 10, holFont: 9, link: 2, linkBehind: 1.5, headA: 3, headB: 5, lane: 8 },
  compact: { row: 24, bar: 16, ms: 12, ring: 11, pin: 8, bTop: 5, bH: 11, holTop: 1, holH: 9, holFont: 8, link: 1.5, linkBehind: 1, headA: 2.5, headB: 4, lane: 7 },
};
export let ROW_H = 30;
export let BAR_H = 22;
/** A holiday name's top in a group row (see holidayTags); the bracket sits lower to make room. */
export let HOL_TAG_TOP = 2;
/** A milestone diamond's side, and a group bracket's top (from the bar box's top) and height. */
export let MS_SIZE = 15;
export let BRACKET_TOP = 8;
export let BRACKET_H = 15;
export let PIN_RING = 14;
let density: Density = "comfortable";
export function setDensity(d: Density) {
  density = d;
  const v = DENSITY[d];
  ROW_H = v.row;
  BAR_H = v.bar;
  HOL_TAG_TOP = v.holTop;
  MS_SIZE = v.ms;
  MS_HALF = (v.ms * Math.SQRT2) / 2;
  BRACKET_TOP = v.bTop;
  BRACKET_H = v.bH;
  PIN_RING = v.ring;
  LINK_W = v.link;
  LINK_BEHIND_W = v.linkBehind;
  HEAD_A = v.headA;
  HEAD_B = v.headB;
  HEAD_W = v.link;
  HEAD_MITER = HEAD_W / 2 / Math.sin(Math.atan(HEAD_A / HEAD_B));
  LANE_GAP = v.lane;
  CHANNEL_GAP = LANE_GAP - 0.5;
  SIDE_RUN = 4 * LANE_GAP;
}
/** The CSS side of the density. */
function densityVars(): Record<string, string> {
  const v = DENSITY[density];
  return {
    "--row-h": `${v.row}px`, "--bar-h": `${v.bar}px`, "--ms-size": `${v.ms}px`, "--pin-ring": `${v.ring}px`, "--pin-h": `${v.pin}px`,
    "--bracket-top": `${v.bTop}px`, "--hol-top": `${v.holTop}px`, "--hol-h": `${v.holH}px`, "--hol-font": `${v.holFont}px`,
    "--link-w": `${v.link}`, "--link-behind-w": `${v.linkBehind}`,
  };
}
const HEADER_H = 50; // two header rows
const HEADER_H3 = 62; // three (with weekday initials)
const NAME_W = 300; // default name column (with its ⋮ menu); optional columns add to the tasklist's width
const MIN_COL_W = 48;
/** Half a milestone diamond's width, corner to corner (a square of MS_SIZE turned 45°: see .gd-diamond). */
export let MS_HALF = (15 * Math.SQRT2) / 2;
const WIDTHS_KEY = "gd.colwidths";
type ColWidths = Record<"name" | ColumnId, number>;
function loadWidths(): ColWidths {
  const base = { name: NAME_W, ...Object.fromEntries(COLUMNS.map((c) => [c.id, c.width])) } as ColWidths;
  try {
    const v = JSON.parse(localStorage.getItem(WIDTHS_KEY) ?? "{}");
    for (const k of Object.keys(base) as (keyof ColWidths)[]) if (typeof v[k] === "number") base[k] = Math.max(MIN_COL_W, v[k]);
  } catch {
    /* defaults */
  }
  return base;
}
/**
 * A link's lag, "+2d" / "−1d", small beside where it leaves its task: after the bar's end, or
 * before its start for a link from the start. Exports draw it the same way.
 */
function LagTag({ d, fromStart, lag }: { d: string; fromStart: boolean; lag: number }) {
  const m = d.match(/^M\s*(-?[\d.]+)[ ,](-?[\d.]+)/);
  if (!m) return null;
  const x = Number(m[1]), y = Number(m[2]);
  return (
    <text className="gd-link-lag" x={fromStart ? x - 3 : x + 3} y={y - 5} textAnchor={fromStart ? "end" : "start"}>
      {lagText(lag)}
    </text>
  );
}
export const lagText = (lag: number) => (lag > 0 ? `+${lag}d` : `−${-lag}d`);
const DROP_INSET = 8; // where the first ┐ link lands on the successor: just clear of its rounded corner

/**
 * Apply a bar drag of `b.delta` calendar days. Moves snap the start to a
 * working day; edge drags set the start / last day and recount the working days.
 */
function applyDrag(d: Draft, b: { id: Id; mode: "move" | "resize-l" | "resize-r"; delta: number; slot?: number | null; group?: Id[] }): OpResult {
  return inTaskRegion(d.project, b.id, () => applyDragHere(d, b)); // its region's working days
}
function applyDragHere(d: Draft, b: Parameters<typeof applyDrag>[1]): OpResult {
  // One of several selected tasks: they all move by the working days the grabbed one moves.
  if (b.mode === "move" && b.group) {
    if (!b.delta) return {};
    const from = spanOf(d.project, b.id).start;
    return shiftMany(d, b.group, workdaysBetween(from, nextWorkday(addDays(from, b.delta))));
  }
  // Reordered too? Only ever among its own siblings, so its group and links stay as they are.
  if (b.mode === "move" && b.slot != null) moveTo(d, b.id, d.task(b.id).parentId, b.slot);
  if (!b.delta) return {};
  const s = spanOf(d.project, b.id);
  const last = addDays(s.end, -1);
  if (b.mode === "move") return moveDates(d, b.id, addDays(s.start, b.delta));
  if (b.mode === "resize-r") {
    const to = addDays(last, b.delta);
    return resize(d, b.id, s.start, workdaysThrough(s.start, to < s.start ? s.start : to));
  }
  let from = nextWorkday(addDays(s.start, b.delta));
  // A gate holds the start: pulling the left edge past it does nothing (the
  // end never moves; lengthen from the right edge instead).
  const gate = earliestStart(d.project, b.id);
  if (gate && from < gate) from = gate > s.start ? s.start : gate;
  const start = from > last ? prevWorkday(last) : from;
  return resize(d, b.id, start, workdaysThrough(start, last));
}
const dragPreview = (p: Project, b: Parameters<typeof applyDrag>[1]) => edit(p, (d) => void applyDrag(d, b)).project;

/**
 * Where among its siblings a bar dragged to `y` (timeline content px) would go, or null for where it
 * is. Measured on the rows as they were when the drag began, so the live reorder can't feed back.
 * Small wobble is ignored: nothing changes until it's dragged most of a row up or down, and a
 * sibling is only taken once the pointer is a fifth of a row into it. Never leaves its group:
 * past the first or last sibling, it stays first or last.
 */
function slotAt(p: Project, id: Id, y: number, dy: number): number | null {
  if (Math.abs(dy) < ROW_H * 0.6) return null;
  const sibs = childrenOf(p, p.tasks[id].parentId).map((t) => t.id);
  const at = new Map(visibleRows(p).map((r, i) => [r.task.id, i]));
  const row = Math.floor((y - Math.sign(dy) * ROW_H * 0.2) / ROW_H);
  let k = 0;
  sibs.forEach((sid, j) => { if (row >= (at.get(sid) ?? Infinity)) k = j; });
  return k === sibs.indexOf(id) ? null : k;
}

/** Day and month (e.g. 12/05) that a bar drag settles on (and an edge press) flashes. */
const mmdd = (d: Date) => formatShort(d);

/**
 * ⌘↓ / ⌘↑ target: the last (first) row of the current row's nest, i.e. the
 * run of rows at its level or deeper, between its parent and the parent's next
 * sibling. At the top level that's the very bottom (top) of the list. Already
 * there? Then the end (start) of the next nest at the same level; if there is
 * none, of the nest one level up.
 */
function nestTarget(rows: { level: number }[], i: number, dir: 1 | -1): number {
  const n = rows.length;
  const edge = (k: number, level: number) => {
    let j = k;
    while (j + dir >= 0 && j + dir < n && rows[j + dir].level >= level) j += dir;
    return j;
  };
  const L = rows[i].level;
  const e = edge(i, L);
  if (e !== i) return e;
  for (let k = i + dir; k >= 0 && k < n; k += dir) if (rows[k].level === L) return edge(k, L);
  return L > 0 ? edge(i, L - 1) : i;
}

/**
 * Holidays the edge of `span` butts up against, looking outward (`dir` +1 past
 * the end, -1 before the start) across days off, so a holiday just beyond a
 * weekend still counts. Each as its full run of days with the same name, plus
 * any weekend straight after it.
 */
function edgeHolidays(p: Project, id: Id, span: { start: Date; end: Date }, dir: 1 | -1): { name: string; start: Date; end: Date }[] {
  return inTaskRegion(p, id, () => edgeHolidaysHere(span, dir)); // the holidays of the bar's own region
}
function edgeHolidaysHere(span: { start: Date; end: Date }, dir: 1 | -1): { name: string; start: Date; end: Date }[] {
  const out: { name: string; start: Date; end: Date }[] = [];
  let d = dir > 0 ? span.end : addDays(span.start, -1);
  for (let n = 0; n < 31 && !isWorkday(d); n++, d = addDays(d, dir)) {
    const name = holidayOn(d);
    if (!name || out.some((h) => d >= h.start && d <= h.end)) continue;
    let a = d, b = d;
    while (holidayOn(addDays(a, -1)) === name) a = addDays(a, -1);
    while (holidayOn(addDays(b, 1)) === name) b = addDays(b, 1);
    // A weekend straight after the holiday belongs to the same break.
    while (!isWorkday(addDays(b, 1)) && !holidayOn(addDays(b, 1))) b = addDays(b, 1);
    out.push({ name, start: a, end: b });
  }
  return out;
}

/** Copied tasks (⌘C). Module-level, so a copy can be pasted into another project too. */
let clipboard: Clip | null = null;
/** The text ⌘C put on the system clipboard with it: a paste of exactly that pastes the tasks themselves. */
let clipboardText = "";

/** Optional tasklist columns, after the name. None are shown by default. */
export type ColumnId = "start" | "duration" | "end" | "pstart" | "pend" | "progress" | "owner" | "variance";
const COLUMNS: { id: ColumnId; label: string; width: number }[] = [
  { id: "start", label: "Start", width: 82 },
  { id: "duration", label: "Duration", width: 64 },
  { id: "end", label: "End", width: 82 },
  // the date set for it, before its links pushed it (read-only; amber when they have). Not "planned":
  // to most PMs that means the baseline, which is something else.
  { id: "pstart", label: "Target Start", width: 96 },
  { id: "pend", label: "Target End", width: 96 },
  { id: "progress", label: "Progress", width: 72 },
  { id: "owner", label: "Owner", width: 96 },
  { id: "variance", label: "Variance", width: 72 },
];
const COLUMNS_KEY = "gd.columns";
function loadColumns(): ColumnId[] {
  try {
    const v = JSON.parse(localStorage.getItem(COLUMNS_KEY) ?? "[]");
    return Array.isArray(v) ? COLUMNS.map((c) => c.id).filter((id) => v.includes(id)) : [];
  } catch {
    return [];
  }
}
// The optional columns' order, set by dragging their headings (the name column always comes first).
// Every column has a place, shown or not, so one hidden and shown again comes back where it was.
const ORDER_KEY = "gd.columnOrder";
function loadOrder(): ColumnId[] {
  const ids = COLUMNS.map((c) => c.id);
  try {
    const v = JSON.parse(localStorage.getItem(ORDER_KEY) ?? "[]");
    const kept = Array.isArray(v) ? ids.filter((id) => v.includes(id)).sort((a, b) => v.indexOf(a) - v.indexOf(b)) : [];
    return [...kept, ...ids.filter((id) => !kept.includes(id))];
  } catch {
    return ids;
  }
}
// Dates show in the format chosen in Preferences (11/29/2026 by default).
const fullDate = formatDate;
const shortDate = formatDate;

type EditMode = "name" | ColumnId;
type Editing = {
  id: Id;
  mode: EditMode;
  fresh: boolean;
  chainPrev: Id | null;
  caret: "start" | "all" | number;
  /** Added by the ⋮ menu's + (chained in): Enter keeps inserting; Escape puts `restore` back. */
  insert?: boolean;
  /** Drawn on the timeline: a stand-alone task; Enter just saves (no next row, no links). */
  single?: boolean;
  restore?: Link[];
  /** Owner or % done typed while several tasks are selected: it goes to all of them. */
  group?: Id[];
};
/**
 * A bar being dragged. x0 is where the press was (client px); cx0/cy0 the same point on the
 * timeline's content, so the drag stays true while the view scrolls under it. `slot` is the
 * place among its siblings a move would drop it at (null: where it is).
 */
type BarDrag = { id: Id; mode: "move" | "resize-l" | "resize-r"; x0: number; cx0: number; cy0: number; delta: number; slot: number | null; active: boolean; group?: Id[] };
type LinkDrag = { source: Id; side: "start" | "end"; x0: number; y0: number; x: number; y: number; target?: Id };
type RowDrag = { id: Id; y0: number; gap: number; active: boolean };

/**
 * Our own Gantt: tasklist (left) and timeline (right) in one scroll area with
 * a sticky header and a sticky tasklist. All rules live in src/model; this
 * component only renders the project and turns gestures into model ops.
 */
export function Chart({ store, projectId, zoomLevel, zoomValue, calendar, progressStep = 10, insertKey = "i", newTaskDays = 5, undoLevels = 30, dateFormat = "mdy", onPinch, onError, onReady, onHistory, showCritical = false, showBaseline = false, onBaseline, density: densityProp = "comfortable", hoverDates = false, mode = "timeline", projectName = "" }: Props) {
  const modeRef = useRef(mode);
  modeRef.current = mode;
  setDensity(densityProp); // sizes for this render (and the export)
  setNewTaskDays(newTaskDays); // module settings read by createTask and History
  setUndoLevels(undoLevels);
  setDateFormat(dateFormat);
  const [toasts, setToasts] = useState<{ id: number; text: string }[]>([]);
  const toast = useCallback((text: string) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, text }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4500);
  }, []);
  const onLoop = useCallback(
    (taskId: string) => {
      const name = proj.current()?.tasks[taskId]?.text ?? "a task";
      toast(`Circular dependency involving "${name}": remove one of its links. Dates in that loop weren't adjusted.`);
    },
    [toast], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const proj = useProject(store, projectId, onError, onLoop);
  const { project, act, canUndo, canRedo } = proj;

  /** Run an op; show its error, if any, as a toast. */
  const run = useCallback(
    <T extends OpResult | void>(fn: Parameters<typeof act<T>>[0]) => {
      const r = act(fn) as OpResult | undefined;
      if (r?.error) toast(r.error);
      return r;
    },
    [act, toast],
  );

  // A different working week changes every end date: re-check the dependency
  // rules (dependents follow, as far as their planned dates allow). Not an undo step.
  applyCalendar(calendar); // for all the date maths (a no-op while it's the same calendar)
  const weekKey = calendarKey(calendar); // what the schedule depends on
  const lastWeek = useRef(weekKey);
  useEffect(() => {
    if (lastWeek.current === weekKey || !project) return;
    lastWeek.current = weekKey;
    act((d) => relax(d, Object.keys(d.tasks)), { history: false });
  }, [weekKey, project, act]);

  const [selected, setSelected] = useState<Id | null>(null);
  const [endHover, setEndHover] = useState<string | null>(null);
  // The dependency being edited (clicked on its line), and where: its popover sits by that point.
  const [linkEdit, setLinkEdit] = useState<{ id: Id; x: number; y: number } | null>(null);
  const closeLinkEdit = useCallback(() => setLinkEdit(null), []);
  /** Go to search match `i` of `list`: open any collapsed group around it, select it, show it. */
  const goToMatch = (list: Id[], i: number) => {
    const p = proj.current();
    const id = list[i];
    setFind((f) => ({ ...f, at: id ? i : -1 }));
    if (!p || !id) return;
    if (!keepRef.current) {
      const shut = ancestorsOf(p, id).filter((a) => !p.tasks[a].isOpen);
      if (shut.length) act((d) => shut.forEach((a) => setOpen(d, a, true)), { history: false });
    }
    selectOnly(id);
    // After the rows render: down to its row, and across to its bar if it's out of view.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        document.querySelector(`[data-row-id="${id}"]`)?.scrollIntoView({ block: "nearest" });
        const el = scrollRef.current, bar = document.querySelector(`[data-bar-id="${id}"]`);
        if (!el || !bar) return;
        const r = bar.getBoundingClientRect(), c = el.getBoundingClientRect();
        const left = c.left + listWRef.current;
        if (r.left < left + 24 || r.left > c.right - 80) el.scrollLeft += r.left - left - 80;
      }),
    );
  };
  const onFindQuery = (q: string) => {
    const p = proj.current();
    const list = p ? findTasks(p, q) : [];
    setFind((f) => ({ ...f, q }));
    // Stay on the selected task while it still matches; else the first match.
    const i = selected ? list.indexOf(selected) : -1;
    if (i >= 0) setFind((f) => ({ ...f, at: i }));
    else goToMatch(list, 0);
  };
  const onFindStep = (dir: 1 | -1) => {
    if (!matches.length) return;
    goToMatch(matches, (Math.max(0, find.at) + (find.at < 0 && dir > 0 ? 0 : dir) + matches.length) % matches.length);
  };
  const closeFind = () => {
    setFind((f) => ({ ...f, open: false, only: false, at: -1 }));
    (document.activeElement as HTMLElement | null)?.blur();
  };
  // A cut-off holiday name under the pointer: its full name in a bubble that flashes, then fades.
  const [holTip, setHolTip] = useState<{ n: number; name: string; x: number; y: number; below: boolean } | null>(null);
  const holTipOn = useRef<Element | null>(null); // the holiday name the pointer is over (so it flashes once per visit) // the link whose arrowhead shows the remove ✕
  const [hoverBar, setHoverBar] = useState<Id | null>(null); // the bar under the pointer (its links light up)
  // Link routes, kept until bars or links change (computed below the early return, so not useMemo).
  const routeCache = useRef<{ deps: unknown[]; value: ReturnType<typeof routeLinks> } | null>(null);
  // Multi-select: `selected` is the focused row; `extra` the other selected rows
  // (Shift-click / Shift+↑↓ for a range from `anchor`, ⌘-click to toggle one).
  const [extra, setExtra] = useState<Set<Id>>(() => new Set());
  const anchor = useRef<Id | null>(null);
  const keepExtra = useRef(false); // set just before a setSelected that must keep `extra`
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  /** A plain click: just this row, and it becomes the start of any Shift-click range. */
  const selectOnly = (id: Id) => {
    anchor.current = id;
    setExtra((e) => (e.size ? new Set() : e));
    setSelected(id);
  };
  /** Focus `id` while keeping the extra rows (the effect below would otherwise drop them). */
  const focusKeeping = (id: Id | null) => {
    if (id !== selectedRef.current) keepExtra.current = true;
    setSelected(id);
  };
  /**
   * Edit several at once: acting on one of several selected tasks (its done box, colour, owner or
   * % done) acts on all of them, as one step. The selection it belongs to, or null when it's alone.
   */
  const extraRef = useRef(extra);
  extraRef.current = extra;
  const groupFor = (id: Id): Id[] | null => {
    const ex = extraRef.current, sel = selectedRef.current;
    if (!ex.size || (id !== sel && !ex.has(id))) return null;
    return [...new Set([...ex, ...(sel ? [sel] : [])])];
  };
  const many = (n: number, what: string) => n > 1 && toast(`${what} for ${n} tasks`);
  /** Focus `id`, one of the selected tasks, keeping all of them selected (the old focus included). */
  const refocus = (id: Id) => {
    const old = selectedRef.current;
    if (old === id) return;
    keepExtra.current = true;
    setExtra((e) => {
      const n = new Set(e);
      if (old) n.add(old);
      n.delete(id);
      return n;
    });
    setSelected(id);
  };
  useEffect(() => {
    // Any ordinary selection change (click, Escape, delete…) drops the extra rows.
    if (keepExtra.current) keepExtra.current = false;
    else {
      setExtra((e) => (e.size ? new Set() : e));
      anchor.current = selected;
    }
  }, [selected]);
  /** A task just named with Enter: it stays selected, and Enter (or I) adds the next one after it. */
  const continueFrom = useRef<{ id: Id; insert: boolean } | null>(null);
  if (continueFrom.current && continueFrom.current.id !== selected) continueFrom.current = null;
  const isSel = (id: Id) => id === selected || extra.has(id);
  /** Select the visible rows from the anchor to `id` (inclusive), focusing `id`. */
  const selectRange = useCallback(
    (id: Id) => {
      const p = proj.current();
      if (!p) return;
      const ids = visibleRows(p).map((r) => r.task.id);
      const a = ids.indexOf(anchor.current ?? id), b = ids.indexOf(id);
      if (a < 0 || b < 0) return setSelected(id);
      setExtra(new Set(ids.slice(Math.min(a, b), Math.max(a, b) + 1).filter((x) => x !== id)));
      focusKeeping(id);
    },
    [proj], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const [columns, setColumns] = useState<ColumnId[]>(loadColumns);
  const addAtEndRef = useRef<() => void>(() => {});
  // Colour picker (from a row's dot) and progress-handle drag.
  // The colour strip that slides out of a row's dot: opened by a click (hover opens it too, via CSS);
  // `stripShut` keeps it closed after a pick until the pointer leaves.
  const [stripOpen, setStripOpen] = useState<Id | null>(null);
  const [stripShut, setStripShut] = useState<Id | null>(null);
  const pickColor = (id: Id, key: string | null) => {
    setStripOpen(null);
    setStripShut(id);
    const ids = groupFor(id) ?? [id];
    act((d) => ids.forEach((i) => d.tasks[i] && setColor(d, i, key)));
    many(ids.length, key ? "Colour set" : "Colour set to automatic");
  };
  const [progDrag, setProgDrag] = useState<{ id: Id; value: number } | null>(null);
  const [columnMenu, setColumnMenu] = useState(false);
  const [order, setOrder] = useState<ColumnId[]>(loadOrder);
  const shownColumns = order.map((id) => COLUMNS.find((c) => c.id === id)!).filter((c) => columns.includes(c.id));
  // The same columns, in the same order, for copied rows and the CSV / Excel exports.
  const tableColsRef = useRef<TableCol[]>([]);
  tableColsRef.current = shownColumns.map((c) => c.id);
  // A column heading being dragged: the column follows the pointer by `dx` from its slot.
  const [colDrag, setColDrag] = useState<{ id: ColumnId; dx: number } | null>(null);
  const [widths, setWidths] = useState<ColWidths>(loadWidths);
  // Date columns fit the chosen date format: refit whenever the format changes.
  useEffect(() => {
    try {
      if (localStorage.getItem("gd.dateColsFit") === dateFormat) return;
      const ctx = document.createElement("canvas").getContext("2d")!;
      ctx.font = `400 12px ${getComputedStyle(document.body).fontFamily}`;
      const samples = [new Date(2026, 11, 28), new Date(2026, 8, 30), new Date(2026, 4, 31)];
      const w = Math.ceil(Math.max(...samples.map((d) => ctx.measureText(DATE_FORMATS[dateFormat].full(d)).width))) + 18;
      setWidths((ws) => {
        const pw = Math.max(w, Math.ceil(ctx.measureText("Target Start").width) + 18);
        const next = { ...ws, start: Math.max(MIN_COL_W, w), end: Math.max(MIN_COL_W, w), pstart: pw, pend: pw };
        localStorage.setItem(WIDTHS_KEY, JSON.stringify(next));
        return next;
      });
      localStorage.setItem("gd.dateColsFit", dateFormat);
    } catch {
      /* keep the widths */
    }
  }, [dateFormat]);
  const nameW = widths.name;
  const listW = nameW + shownColumns.reduce((n, c) => n + widths[c.id], 0);
  // Drag a column heading's right edge to resize it; the width is remembered in this browser.
  const onColResize = (ev: React.PointerEvent, col: keyof ColWidths) => {
    if (ev.button !== 0) return;
    ev.preventDefault();
    ev.stopPropagation();
    const x0 = ev.clientX, w0 = widths[col];
    const min = col === "name" ? 160 : MIN_COL_W;
    let latest = widths;
    const move = (e: PointerEvent) => {
      latest = { ...latest, [col]: Math.max(min, Math.round(w0 + e.clientX - x0)) };
      setWidths(latest);
    };
    const up = () => {
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", up);
      document.body.classList.remove("gd-col-resizing");
      try {
        localStorage.setItem(WIDTHS_KEY, JSON.stringify(latest));
      } catch {
        /* a per-viewer preference */
      }
    };
    document.body.classList.add("gd-col-resizing");
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", up);
  };
  // Calendar popup for a date cell being edited.
  const [picker, setPicker] = useState<{ anchor: DOMRect } | null>(null);
  const listWRef = useRef(listW);
  listWRef.current = listW;
  const toggleColumn = (id: ColumnId) =>
    setColumns((cur) => {
      const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
      try {
        localStorage.setItem(COLUMNS_KEY, JSON.stringify(next));
      } catch {
        /* a per-viewer preference: fine to lose */
      }
      return next;
    });
  // Drag a column heading sideways to move the column. The column (heading and cells) follows the
  // pointer; the others step aside as its middle passes theirs. A press without a drag does nothing.
  const onColDrag = (ev: React.PointerEvent, id: ColumnId) => {
    if (ev.button !== 0 || (ev.target as HTMLElement).closest(".gd-colresize")) return;
    ev.preventDefault();
    const x0 = ev.clientX;
    let cur = order;
    let started = false;
    const visible = (ord: ColumnId[]) => ord.filter((c) => columns.includes(c));
    const slotLeft = (ord: ColumnId[]) => {
      let x = 0;
      for (const c of visible(ord)) {
        if (c === id) break;
        x += widths[c];
      }
      return x;
    };
    const left0 = slotLeft(cur);
    const move = (e: PointerEvent) => {
      const d = e.clientX - x0;
      if (!started && Math.abs(d) < 4) return;
      if (!started) document.body.classList.add("gd-col-dragging");
      started = true;
      const others = visible(cur).filter((c) => c !== id);
      const centre = left0 + d + widths[id] / 2;
      let x = 0, idx = others.length;
      for (let i = 0; i < others.length; i++) {
        if (centre < x + widths[others[i]] / 2) { idx = i; break; }
        x += widths[others[i]];
      }
      const rest = cur.filter((c) => c !== id);
      const at = idx < others.length ? rest.indexOf(others[idx]) : others.length ? rest.indexOf(others[others.length - 1]) + 1 : rest.length;
      const next = [...rest.slice(0, at), id, ...rest.slice(at)];
      if (next.join() !== cur.join()) {
        cur = next;
        setOrder(next);
      }
      setColDrag({ id, dx: left0 + d - slotLeft(cur) });
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      document.body.classList.remove("gd-col-dragging");
      setColDrag(null);
      if (!started) return;
      try {
        localStorage.setItem(ORDER_KEY, JSON.stringify(cur));
      } catch {
        /* a per-viewer preference: fine to lose */
      }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up, { once: true });
  };
  const dragStyle = (id: ColumnId) => (colDrag?.id === id ? { transform: `translateX(${colDrag.dx}px)` } : undefined);
  // Close the column picker on a click anywhere else.
  useEffect(() => {
    if (!columnMenu) return;
    const away = (ev: PointerEvent) => {
      if (!(ev.target as HTMLElement).closest?.(".gd-colpick")) setColumnMenu(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [columnMenu]);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [draft, setDraft] = useState("");
  const [invalid, setInvalid] = useState<string | null>(null);
  const [barDrag, setBarDrag] = useState<BarDrag | null>(null);
  const [linkDrag, setLinkDrag] = useState<LinkDrag | null>(null);
  const [rowDrag, setRowDrag] = useState<RowDrag | null>(null);
  const [focusTick, setFocusTick] = useState(0);
  // Live copies of the drag states: a pointerup can arrive before React has
  // re-rendered with the last pointermove, so drops read these, not the state.
  const rowDragLive = useRef<RowDrag | null>(null);
  const barDragLive = useRef<BarDrag | null>(null);
  const linkDragLive = useRef<LinkDrag | null>(null);
  const setRowDragBoth = (v: RowDrag | null) => { rowDragLive.current = v; setRowDrag(v); };
  const setBarDragBoth = (v: BarDrag | null) => { barDragLive.current = v; setBarDrag(v); };
  const setLinkDragBoth = (v: LinkDrag | null) => { linkDragLive.current = v; setLinkDrag(v); };

  const scrollRef = useRef<HTMLDivElement>(null);
  const timelineRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // ---- layout ----------------------------------------------------------------
  /**
   * During a drag, the project as it would be if dropped now: the real
   * move/resize (and reorder) run on a scratch copy, so the preview snaps to working
   * days and shows dependents moving too, exactly as the drop will.
   */
  const preview = useMemo(
    () => (project && barDrag?.active && (barDrag.delta || barDrag.slot != null) ? dragPreview(project, barDrag) : project),
    [project, barDrag],
  );
  // Search (⌘F): the matches, in outline order, and the one we're on. "Only matches" shows just
  // them and their groups (whatever's collapsed), and everything that lists rows follows it:
  // arrow keys, exports. Reordering by dragging is off meanwhile (the rows aren't all there).
  const [find, setFind] = useState({ open: false, q: "", only: false, at: -1, focusKey: 0 });
  const matches = useMemo(() => (find.open && project ? findTasks(project, find.q) : []), [find.open, find.q, project]);
  const matchSet = useMemo(() => new Set(matches), [matches]);
  const keep = useMemo(() => {
    if (!find.only || !matches.length || !project) return null;
    const k = new Set<Id>();
    for (const id of matches) {
      k.add(id);
      for (const a of ancestorsOf(project, id)) k.add(a);
    }
    return k;
  }, [find.only, matches, project]);
  const keepRef = useRef(keep);
  keepRef.current = keep;
  /** The rows as shown: all of them (as collapsed), or just the search's matches and their groups. */
  const shownRowsOf = useCallback((p: Project) => {
    const k = keepRef.current;
    return k ? outlineRows(p).filter((r) => k.has(r.task.id)) : visibleRows(p);
  }, []);
  // Rows in the previewed order, so a bar dragged up or down takes its tasklist row along live.
  const rows = useMemo(() => (preview ? shownRowsOf(preview) : []), [preview, keep, shownRowsOf]);
  const colors = useMemo(() => (project ? taskColors(project) : new Map<Id, string>()), [project]);
  /** The row dot's progress ring: the task's percent done (live while its handle is dragged), or its group's rollup. */
  const dotPct = (id: Id, summary: boolean) =>
    project ? Math.round((summary ? rollupProgress(project, id, progDrag) : progDrag?.id === id ? progDrag.value : project.tasks[id].progress) * 100) : 0;
  const cssColor = (id: Id) => ({ ["--c" as string]: colorVar(colors.get(id) ?? "blue") }) as React.CSSProperties;
  const rowIndex = useMemo(() => new Map(rows.map((r, i) => [r.task.id, i])), [rows]);
  const range = useMemo(
    () => timeRange(project ? Object.keys(project.tasks).map((id) => spanOf(project, id)) : [], zoomLevel),
    [project, zoomLevel, weekKey], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const ppd = pxPerDay(zoomLevel, zoomValue); // width of a working day; days off are narrower
  const axis = useMemo(() => makeAxis(range.start, range.days, ppd), [range, ppd, weekKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const axisRef = useRef(axis);
  axisRef.current = axis;
  const xOf = useCallback((d: Date) => axis.x(d), [axis]);
  const xOfRef = useRef(xOf);
  xOfRef.current = xOf;
  const scale = useMemo(() => scaleRows(range, zoomLevel, ppd), [range, zoomLevel, ppd, weekKey]); // eslint-disable-line react-hooks/exhaustive-deps
  /**
   * Days off, shaded in each row by its own region's calendar. With one region a day off is
   * a narrow column, and where the timeline has day columns (Day view, or Week view zoomed
   * in) that column is shaded already. Anything else (every day off once there are several
   * regions, as no column narrows then; or any day off once the columns are weeks) is shaded
   * here, just in the rows of that region's groups. At Month scale only holidays show.
   */
  const dayCells = scale[scale.length - 1].cells[0]?.days === 1;
  const offRuns = useMemo(() => {
    const out = new Map<string, { start: Date; end: Date; name?: string }[]>();
    for (const r of calendar.regions) {
      const runs: { start: Date; end: Date; name?: string }[] = [];
      for (let i = 0; i < range.days; i++) {
        const d = addDays(range.start, i);
        const [off, name] = inRegion(r.id, () => [!isWorkday(d), holidayOn(d)] as const);
        if (!off) continue;
        if (dayCells && isNarrowDay(d)) continue; // its (narrow) column is shaded already
        if (zoomLevel === "month" && !name) continue;
        const last = runs[runs.length - 1];
        if (last && last.end.getTime() === d.getTime() && last.name === name) last.end = addDays(d, 1);
        else runs.push({ start: d, end: addDays(d, 1), name });
      }
      if (runs.length) out.set(r.id, runs);
    }
    return out;
  }, [calendar, range, weekKey, dayCells, zoomLevel]); // eslint-disable-line react-hooks/exhaustive-deps
  const regionShading = useMemo(() => {
    if (!offRuns.size || !project) return null;
    const def = calendar.regions[0].id;
    const blocks: { region: string; from: number; to: number }[] = []; // runs of rows in one region
    rows.forEach((r, i) => {
      const region = regionOf(project, r.task.id) ?? def;
      const last = blocks[blocks.length - 1];
      if (last && last.region === region && last.to === i) last.to = i + 1;
      else blocks.push({ region, from: i, to: i + 1 });
    });
    return blocks.flatMap((b) =>
      (offRuns.get(b.region) ?? []).map((run) => (
        <div
          key={`${b.region}-${b.from}-${run.start.getTime()}`}
          className="gd-region-off"
          title={run.name ? (calendar.regions.length > 1 ? `${run.name} (${regionName(b.region)})` : run.name) : undefined}
          style={{ left: xOf(run.start), width: xOf(run.end) - xOf(run.start), top: b.from * ROW_H, height: (b.to - b.from) * ROW_H }}
        />
      )),
    );
  }, [offRuns, rows, project, calendar, xOf]);
  /** The critical path (model/critical.ts), when it's being shown. */
  const crit = useMemo(() => (showCritical && project ? criticalPath(project) : null), [showCritical, project, weekKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const baselineNow = !!project && hasBaseline(project);
  const baselineAt = baselineNow && project ? baselineTakenAt(project)?.getTime() ?? null : null;
  useEffect(() => onBaseline?.(baselineNow, baselineAt === null ? null : new Date(baselineAt)), [baselineNow, baselineAt, onBaseline]);
  /** Baseline ghosts: a thin grey bar under each task's row at its baseline dates (a small diamond for a milestone); none for groups. */
  const ghostEls = useMemo(() => {
    if (!showBaseline || !project) return null;
    return rows.map((r, i) => {
      if (r.isSummary) return null; // groups: their tasks' ghosts say it (their slip is on hover and in Variance)
      const b = baselineOf(project, r.task.id);
      if (!b) return null;
      // A shadow of the bar at its baseline dates, the light from the top right: a parallelogram whose
      // bottom edge lines up with the bar's (on time, their bottom corners meet) and whose top leans left.
      // a low shadow (GHOST_H of the bar's height), dropped below the bar to just short of the row's lower edge
      const top = i * ROW_H + (ROW_H - 1 - BAR_H) / 2 + ghostDrop(), h = BAR_H * GHOST_H;
      // whole pixels: the bottom edge lands on the same pixel row whatever the shadow's height
      const gBottom = Math.round(top + BAR_H), gH = Math.round(h);
      if (!r.isSummary && r.task.duration === 0) {
        const centre = Math.max((xOf(b.start) + xOf(b.end)) / 2, xOf(b.end) - MS_HALF - 1);
        // the diamond, flattened (MS_GHOST_H) and leaning left, its bottom point right under the diamond's;
        // open or filled as the milestone is (drawn as a shape, so the points line up exactly)
        const pts = milestoneShadow(centre, top + BAR_H / 2 + MS_HALF - MS_GHOST_RAISE);
        const x0 = Math.min(...pts.map((q) => q[0])) - 3, y0 = Math.min(...pts.map((q) => q[1])) - 3;
        const x1 = Math.max(...pts.map((q) => q[0])) + 3, y1 = Math.max(...pts.map((q) => q[1])) + 3;
        return (
          <svg key={r.task.id} className={`gd-ghost-ms${isDone(project, r.task.id) ? "" : " open"}`} style={{ left: x0, top: y0 }} width={x1 - x0} height={y1 - y0} aria-hidden="true">
            <polygon points={pts.map(([x, y]) => `${x - x0},${y - y0}`).join(" ")} />
          </svg>
        );
      }
      const left = xOf(b.start);
      return <div key={r.task.id} className="gd-ghost" style={{ left, top: gBottom - gH, height: gH, width: Math.max(4, xOf(b.end) - left) }} />;
    });
  }, [showBaseline, project, rows, xOf]);
  /** Holiday names in group rows (holidayTags.ts); hidden by Preferences → View when switched off. */
  const holidayTagEls = useMemo(
    () =>
      project
        ? holidayTags(project, rows, calendar).map((h) => {
            const left = xOf(h.start), width = xOf(h.end) - left;
            return (
              <div key={h.key} className="gd-hol-tag" title={h.name} style={{ left, width, top: h.row * ROW_H + HOL_TAG_TOP }}>
                {width >= 28 && <span>{h.name}</span>}
              </div>
            );
          })
        : null,
    [project, rows, calendar, xOf],
  );
  const headerH = scale.length === 3 ? HEADER_H3 : HEADER_H;
  const headerHRef = useRef(headerH);
  headerHRef.current = headerH;
  const timelineW = Math.ceil(axis.width);
  const bodyH = rows.length * ROW_H;

  /** A task's displayed span, including an in-progress drag preview. */
  const shownSpan = useCallback(
    (p: Project, id: Id) => spanOf(preview && preview.tasks[id] ? preview : p, id),
    [preview],
  );

  const barBox = useCallback(
    (p: Project, id: Id) => {
      const i = rowIndex.get(id);
      if (i === undefined) return null;
      const s = shownSpan(p, id);
      // Centred in the row's visible space: the row's last pixel is its dividing line.
      const top = i * ROW_H + (ROW_H - 1 - BAR_H) / 2;
      if (isMilestone(preview && preview.tasks[id] ? preview : p, id)) {
        // A diamond near the end of its day: its right corner just inside the line that
        // ends the day (the middle of the day when the day is too narrow for that).
        const centre = Math.max((xOf(s.start) + xOf(s.end)) / 2, xOf(s.end) - MS_HALF - 1);
        const left = centre - BAR_H / 2;
        return { left, width: BAR_H, top, right: left + BAR_H, bottom: top + BAR_H, mid: top + BAR_H / 2 };
      }
      const left = xOf(s.start);
      const width = Math.max(4, xOf(s.end) - left);
      return { left, width, top, right: left + width, bottom: top + BAR_H, mid: top + BAR_H / 2 };
    },
    [rowIndex, shownSpan, xOf, preview],
  );

  // ---- toolbar API + dev handle ---------------------------------------------------
  const target = () => editing?.id ?? selected;
  const apiRef = useRef<ChartApi>({ indent: () => {}, outdent: () => {}, undo: () => {}, redo: () => {}, exportImage: async () => null, setBaseline: () => {}, clearBaseline: () => {}, hasBaseline: () => false, note: () => {}, fit: () => null, find: () => {}, table: () => null });
  apiRef.current.setBaseline = () => {
    const had = (() => { const p = proj.current(); return !!p && hasBaseline(p); })();
    act((d) => setBaseline(d));
    toast(`${had ? "Baseline replaced with" : "Baseline saved from"} today's plan · ${/Mac|iPhone|iPad/.test(navigator.platform) ? "⌘Z" : "Ctrl+Z"} to undo`);
  };
  apiRef.current.note = (text) => toast(text);
  apiRef.current.find = () => setFind((f) => ({ ...f, open: true, focusKey: f.focusKey + 1 }));
  apiRef.current.table = () => {
    const p = proj.current();
    return p ? taskTable(p, outlineRows(p).map((r) => ({ id: r.task.id, level: r.level })), tableColsRef.current) : null;
  };
  // Fit to screen: the zoom that shows the whole plan across the timeline (App applies it).
  apiRef.current.fit = () => {
    const p = proj.current(), el = scrollRef.current;
    if (!p || !el) return null;
    const ids = Object.keys(p.tasks);
    if (!ids.length) return null;
    let start = spanOf(p, ids[0]).start, end = spanOf(p, ids[0]).end;
    for (const id of ids) {
      const s = spanOf(p, id);
      if (s.start < start) start = s.start;
      if (s.end > end) end = s.end;
    }
    let weight = 0; // days off are narrower
    for (let d = start; d < end; d = addDays(d, 1)) weight += isNarrowDay(d) ? DAY_OFF_WIDTH : 1;
    const room = el.clientWidth - listWRef.current - FIT_LEFT - FIT_RIGHT;
    if (room < 50 || !weight) return null;
    const z = zoomFor(room / weight);
    if (z.level === zoomLevel && Math.abs(z.value - zoomValue) < 0.01) el.scrollLeft = Math.max(0, xOf(start) - FIT_LEFT); // already that zoom: just scroll
    else fitStart.current = start;
    return z;
  };
  apiRef.current.clearBaseline = () => {
    act((d) => clearBaseline(d));
    toast(`Baseline cleared · ${/Mac|iPhone|iPad/.test(navigator.platform) ? "⌘Z" : "Ctrl+Z"} to undo`);
  };
  apiRef.current.hasBaseline = () => { const p = proj.current(); return !!p && hasBaseline(p); };
  apiRef.current.exportImage = async (format, name) => {
    const p = proj.current();
    if (!p) return null;
    if (modeRef.current === "overview") {
      if (format === "pdf") return overviewPdf(buildOverview(p, name), taskColors(p), name); // vector, selectable text
      return canvasToPng(await drawOverview(buildOverview(p, name), taskColors(p), name));
    }
    const input = {
      name,
      project: p,
      rows: shownRowsOf(p),
      links: Object.values(p.links),
      colors: taskColors(p),
      defaultRegion: calendar.regions[0].id,
      calendar,
      columns: shownColumns.map((c) => ({ id: c.id, label: c.label })),
      ownerNames: !document.querySelector(".app")?.classList.contains("no-owners"),
    };
    // The PDF is drawn as vectors with real text (pdfCanvas.ts); the PNG as pixels.
    return format === "png" ? canvasToPng(await drawChart(input)) : chartPdf(input);
  };
  apiRef.current.indent = () => {
    const id = target();
    if (id) run((d) => indent(d, id));
  };
  apiRef.current.outdent = () => {
    const id = target();
    if (id) run((d) => outdent(d, id));
  };
  apiRef.current.undo = () => {
    if (editing) commit(false);
    proj.undo();
  };
  apiRef.current.redo = () => {
    if (editing) commit(false);
    proj.redo();
  };
  useEffect(() => onHistory?.({ canUndo, canRedo }), [canUndo, canRedo, onHistory]);

  // Undo/redo can remove the task being edited or selected.
  useEffect(() => {
    if (!project) return;
    if (editing && !project.tasks[editing.id]) setEditing(null);
    if (selected && !project.tasks[selected]) setSelected(null);
  }, [project]); // eslint-disable-line react-hooks/exhaustive-deps

  // ⌘Z / ⇧⌘Z (Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y). Inside a text field the
  // browser's own text undo applies instead.
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      const mod = ev.metaKey || ev.ctrlKey;
      const k = ev.key.toLowerCase();
      if (!mod || ev.altKey || (k !== "z" && k !== "y")) return;
      const t = ev.target as HTMLElement | null;
      if (t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable)) return;
      ev.preventDefault();
      if (k === "y" || ev.shiftKey) apiRef.current.redo();
      else apiRef.current.undo();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => {
    onReady?.(apiRef.current);
    return () => onReady?.(null);
  }, [onReady]);
  useEffect(() => {
    if (import.meta.env.DEV) (window as any).__chart = { project: () => proj.current(), rows: () => visibleRows(proj.current()!), continuing: () => !!continueFrom.current, xOf: (y: number, m: number, d: number) => xOfRef.current(new Date(y, m - 1, d)) };
  }, [proj]);

  // ---- inline entry ------------------------------------------------------------------
  const startEdit = useCallback(
    (id: Id, mode: EditMode, opts: { fresh?: boolean; chainPrev?: Id | null; insert?: boolean; restore?: Link[]; single?: boolean } = {}) => {
      const p = proj.current();
      const t = p?.tasks[id];
      if (!p || !t) return;
      const span = spanOf(p, id);
      const value =
        mode === "owner" ? (t.owner ?? "")
        : mode === "start" ? fullDate(span.start)
        : mode === "end" ? fullDate(addDays(span.end, -1))
        : mode === "duration" ? String(t.duration === 0 && !hasKids(p, id) ? 0 : inTaskRegion(p, id, () => workdaysBetween(span.start, span.end)))
        : mode === "progress" ? String(Math.round(t.progress * 100))
        : t.text === DEFAULT_TASK_NAME ? "" : t.text;
      setDraft(value);
      setInvalid(null);
      // Owner or % done on one of several selected: it'll go to all of them, so they stay selected.
      const group = mode === "owner" || mode === "progress" ? groupFor(id) : null;
      if (group) refocus(id);
      else setSelected(id);
      setEditing({ id, mode, fresh: !!opts.fresh, chainPrev: opts.chainPrev ?? null, caret: value ? "all" : "start", insert: opts.insert, restore: opts.restore, single: opts.single, group: group ?? undefined });
      setFocusTick((n) => n + 1);
    },
    [proj],
  );

  useLayoutEffect(() => {
    const input = inputRef.current;
    if (!editing || !input) return;
    input.focus();
    if (editing.caret === "all") {
      input.select();
      input.scrollLeft = 0; // a narrow column shows the start ("Dec 1…"), not the end
    }
    else if (editing.caret === "start") input.setSelectionRange(0, 0);
    else input.setSelectionRange(editing.caret, editing.caret);
  }, [focusTick]); // eslint-disable-line react-hooks/exhaustive-deps

  /** What's wrong with typing `text` into a date/duration cell, or null. */
  const cellProblem = useCallback(
    (mode: ColumnId, id: Id, text: string): string | null => {
      const p = proj.current();
      if (!p?.tasks[id] || !text.trim()) return null;
      if (mode === "duration") {
        return parseLength(text) ? null : `Can't read "${text.trim()}" as a length (5, 5d, 2w, 3m)`;
      }
      if (mode === "progress") {
        const m = /^\s*(\d{1,3})\s*%?\s*$/.exec(text);
        return m && +m[1] <= 100 ? null : "Progress is a percentage, 0 to 100";
      }
      // A yearless date takes the year nearest the one it replaces (so re-saving "Sep 12" keeps it).
      const span = spanOf(p, id);
      const date = parseDate(text, undefined, mode === "end" ? addDays(span.end, -1) : span.start);
      if (!date) return `Can't read date "${text.trim()}"`;
      if (mode === "end" && date < spanOf(p, id).start) return "End date is before the task's start date";
      return null;
    },
    [proj],
  );
  const applyCell = useCallback(
    (mode: ColumnId, id: Id, text: string, group?: Id[]) => {
      if (!text.trim()) return;
      if (mode === "progress" && group) {
        // % done typed on one of several selected: all their plain tasks (groups follow theirs).
        const ids = group.filter((i) => proj.current()?.tasks[i] && !hasKids(proj.current()!, i));
        run((d) => void ids.forEach((i) => setProgress(d, i, parseInt(text, 10) / 100)));
        if (ids.length > 1) toast(`${parseInt(text, 10)}% done for ${ids.length} tasks`);
        return;
      }
      run((d) => {
        const t = d.task(id);
        const span = spanOf(d.project, id);
        if (mode === "start") return moveDates(d, id, parseDate(text, undefined, span.start)!);
        if (mode === "progress") return setProgress(d, id, parseInt(text, 10) / 100);
        const days =
          mode === "duration"
            ? inTaskRegion(d.project, id, () => durationDays(parseLength(text) ?? {}, t.start))
            : inTaskRegion(d.project, id, () => workdaysThrough(t.start, parseDate(text, undefined, addDays(span.end, -1))!));
        return resize(d, id, t.start, days ?? t.duration);
      });
    },
    [run],
  );

  /** Commit the open field. `viaEnter` validates strictly and continues a chain. */
  const commit = useCallback(
    (viaEnter: boolean) => {
      const e = editing;
      if (!e) return;
      if (e.mode === "owner") {
        const ids = e.group?.filter((i) => proj.current()?.tasks[i] && !hasKids(proj.current()!, i)) ?? [e.id];
        act((d) => ids.forEach((i) => d.tasks[i] && setOwner(d, i, draft)));
        many(ids.length, draft.trim() ? `Owner set to ${draft.trim()}` : "Owner cleared");
        setEditing(null);
        return;
      }
      if (e.mode !== "name") {
        // A date / duration cell. Unreadable input: Enter flags it, leaving the field drops it.
        const problem = cellProblem(e.mode, e.id, draft);
        if (problem) {
          if (viaEnter) setInvalid(problem);
          else setEditing(null);
          return;
        }
        applyCell(e.mode, e.id, draft, e.group);
        setEditing(null);
        return;
      }
      const cur = proj.current();
      // A yearless date: the next one coming for a task being created; nearest its current start when editing one.
      const parsed = parseEntry(draft, undefined, !e.fresh && cur?.tasks[e.id] ? spanOf(cur, e.id).start : undefined);
      const problem = cur?.tasks[e.id] ? entryProblem(cur, e.id, parsed) : null;
      if (viaEnter && problem) {
        setInvalid(problem);
        return;
      }
      // Naming a task you just added is part of the same undo step as adding it.
      act(
        (d) => {
          if (!d.tasks[e.id]) return;
          if (draft.trim()) applyEntry(d, e.id, problem ? { ...parsed, error: problem } : parsed);
          // A chained row with no start typed follows the previous task.
          // (Not after a group: groups take no dependencies.)
          if (e.chainPrev && !parsed.start && d.tasks[e.chainPrev] && !hasKids(d.project, e.chainPrev) && !isAncestor(d.project, e.chainPrev, e.id)) {
            addLink(d, e.chainPrev, e.id, FS);
            // Sit right where the link allows (a milestone lands on the previous task's last day).
            const at = earliestStart(d.project, e.id);
            if (at) moveDates(d, e.id, at);
          }
        },
        { merge: e.fresh },
      );
      setEditing(null);
      if (viaEnter && e.fresh && proj.current()?.tasks[e.id]) {
        // The new task stays selected; Enter again (or I) adds the next one after it.
        selectOnly(e.id);
        continueFrom.current = { id: e.id, insert: !!e.insert };
      }
    },
    [editing, draft, act, proj, startEdit],
  );

  const cancel = useCallback(() => {
    const e = editing;
    if (!e) return;
    setEditing(null);
    // Folds into the step that added it, so nothing is left to undo. An inserted
    // row also puts back the link it replaced (A → B), then re-checks B.
    if (e.fresh)
      act(
        (d) => {
          deleteTask(d, e.id);
          for (const r of e.restore ?? []) {
            if (!d.tasks[r.source] || !d.tasks[r.target] || d.links[r.id]) continue;
            // Deleting the row bridged the chain with a new link; swap it for the original.
            for (const l of Object.values(d.links)) if (l.source === r.source && l.target === r.target) d.removeLink(l.id);
            d.putLink(r);
            enforce(d, [r.target]);
          }
        },
        { merge: true },
      );
  }, [editing, act]);

  useEffect(() => {
    if (!editing) setPicker(null);
  }, [editing]);

  // Clicking anywhere outside the field commits it.
  useEffect(() => {
    if (!editing) return;
    const onDown = (ev: PointerEvent) => {
      if (inputRef.current && ev.target instanceof Node && inputRef.current.contains(ev.target)) return;
      if ((ev.target as HTMLElement).closest?.(".gd-editor")) return; // the calendar and its button
      commit(false);
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [editing, commit]);

  const onEntryKey = (ev: React.KeyboardEvent<HTMLInputElement>) => {
    if (!editing) return;
    if (ev.key === "Enter") {
      ev.preventDefault();
      commit(true);
    } else if (ev.key === "Escape") {
      ev.preventDefault();
      cancel();
    } else if (ev.key === "Tab") {
      ev.preventDefault();
      if (editing.mode !== "name") return;
      const caret = ev.currentTarget.selectionStart ?? draft.length;
      const id = editing.id;
      const r = run((d) => (ev.shiftKey ? outdent(d, id) : indent(d, id)));
      if (!r?.error) {
        setEditing({ ...editing, caret });
        setFocusTick((n) => n + 1); // the row moved: put the cursor back
      }
    }
  };

  // Keyboard, when not typing:
  //   ↑ / ↓        move the selection to the row above / below
  //   ⌘↑ / ⌘↓      jump to the start / end of the current nest; again: the next nest (Ctrl on PC)
  //   ⌘⇧↑ / ⌘⇧↓    the same, selecting everything on the way
  //   ⌥⌘↑ / ⌥⌘↓    move the selected task itself among its siblings
  //   Tab / ⇧Tab   change the selected task's level
  //   Enter        edit the selected task's name
  //   Escape       clear the selection
  useEffect(() => {
    const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
    const onKey = (ev: KeyboardEvent) => {
      // ⌘ on Mac, Ctrl elsewhere, is the "move the task" modifier; the other one is left alone.
      const mod = isMac ? ev.metaKey : ev.ctrlKey;
      const other = isMac ? ev.ctrlKey : ev.metaKey;
      if (editing || other || modeRef.current === "overview") return; // the Overview isn't edited
      if (document.querySelector(".gd-linkedit")) return; // a dependency's editor has the keys
      if ((isMac ? ev.metaKey : ev.ctrlKey) && !ev.shiftKey && !ev.altKey && ev.key.toLowerCase() === "f") {
        ev.preventDefault(); // ⌘F: our search, not the browser's (again: back to its field)
        setFind((f) => ({ ...f, open: true, focusKey: f.focusKey + 1 }));
        return;
      }
      const t = ev.target as HTMLElement | null;
      const typing = !!t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable);
      const k = ev.key.toLowerCase();
      if (mod && !ev.shiftKey && !ev.altKey && k === "c" && !typing) {
        {
          const ids = [...extra, ...(selected ? [selected] : [])];
          const p = proj.current();
          if (!ids.length || !p) return;
          ev.preventDefault();
          clipboard = copyTasks(p, ids);
          // Also on the system clipboard as a table (spreadsheet rows; an HTML table for email and
          // documents), with the tasklist's columns: see interchange/table.ts. Pasted back in here,
          // it's recognised and pastes the tasks themselves, links and all.
          const copied = new Set(clipboard.tasks.map((x) => x.id));
          const depth = (id: Id) => ancestorsOf(p, id).filter((a) => copied.has(a)).length;
          const rows = outlineRows(p).filter((r) => copied.has(r.task.id)).map((r) => ({ id: r.task.id, level: depth(r.task.id) }));
          const table = taskTable(p, rows, tableColsRef.current);
          clipboardText = tableToTsv(table, fullDate);
          const html = tableToHtml(table, fullDate);
          void (async () => {
            try {
              await navigator.clipboard.write([new ClipboardItem({ "text/plain": new Blob([clipboardText], { type: "text/plain" }), "text/html": new Blob([html], { type: "text/html" }) })]);
            } catch {
              await navigator.clipboard?.writeText(clipboardText).catch(() => {});
            }
          })();
          toast(`Copied ${clipboard.tasks.length} task${clipboard.tasks.length === 1 ? "" : "s"}`);
        }
        return;
      }
      // Insert (or the "i" hotkey, settable in Preferences): a new task chained in
      // after the selected one, or at the end of the list with nothing selected.
      if (!mod && !ev.altKey && !typing && (ev.key === "Insert" || (!ev.shiftKey && insertKey && k === insertKey))) {
        ev.preventDefault();
        const sel = selected && proj.current()?.tasks[selected] ? selected : null;
        if (!sel) return addAtEndRef.current();
        const ins = act((d) => insertAfter(d, sel));
        if (ins) startEdit(ins.id, "name", { fresh: true, insert: true, restore: ins.replaced });
        return;
      }
      // Alt+← / → (Option on a Mac): shift the selected tasks a working day earlier or later;
      // with Shift, a week. All of them together, as one undo step.
      if ((ev.key === "ArrowLeft" || ev.key === "ArrowRight") && ev.altKey && !mod && !typing) {
        const p = proj.current();
        const ids = [...new Set([...extra, ...(selected ? [selected] : [])])].filter((id) => p?.tasks[id]);
        if (!p || !ids.length) return;
        ev.preventDefault();
        const dir = ev.key === "ArrowLeft" ? -1 : 1;
        const lead = selected && p.tasks[selected] ? selected : ids[0];
        const n = ev.shiftKey ? inTaskRegion(p, lead, () => { const s = spanOf(p, lead).start; return workdaysBetween(s, addDays(s, 7)); }) : 1;
        run((d) => shiftMany(d, ids, dir * Math.max(1, n)));
        return;
      }
      if (!["Tab", "ArrowUp", "ArrowDown", "Enter", "Escape", "Delete", "Backspace"].includes(ev.key)) return;
      if (mod && ev.key !== "ArrowUp" && ev.key !== "ArrowDown") return;
      if (typing) return;
      if (ev.key === "Delete" || ev.key === "Backspace") {
        // Delete / Backspace: remove the selected tasks (with their subtasks) in one undo step.
        const ids = [...extra, ...(selected ? [selected] : [])];
        if (!ids.length || ev.altKey || ev.shiftKey) return;
        ev.preventDefault();
        const n = act((d) => deleteMany(d, ids)) ?? 0;
        setSelected(null);
        if (n) toast(`Deleted ${n} task${n === 1 ? "" : "s"} · ${isMac ? "⌘Z" : "Ctrl+Z"} to undo`);
        return;
      }
      if (ev.key === "Escape") {
        // Popups (calendar, column picker) handle their own Escape first.
        if (!selected || ev.defaultPrevented || document.querySelector(".dp, .gd-colmenu, .project-menu")) return;
        setSelected(null);
        return;
      }
      if (ev.key === "Enter") {
        // A focused button (toolbar, menu) keeps its own Enter.
        if (ev.altKey || ev.shiftKey || t?.closest("button, a")) return;
        ev.preventDefault();
        // Nothing selected: Enter adds a task at the end. Selected: edit its name.
        if (!selected || !proj.current()?.tasks[selected]) addAtEndRef.current();
        else if (continueFrom.current?.id === selected) {
          // Just named: Enter adds the next task after it.
          const from = continueFrom.current;
          continueFrom.current = null;
          if (from.insert) {
            const ins = act((d) => insertAfter(d, from.id));
            if (ins) startEdit(ins.id, "name", { fresh: true, insert: true, restore: ins.replaced });
          } else {
            const next = act((d) => createBelow(d, from.id, spanOf(d.project, from.id).end));
            if (next) startEdit(next, "name", { fresh: true, chainPrev: hasKids(proj.current()!, from.id) ? null : from.id });
          }
        } else startEdit(selected, "name");
        return;
      }
      const up = ev.key === "ArrowUp";
      const reveal = (id: Id) =>
        requestAnimationFrame(() => document.querySelector(`[data-row-id="${id}"]`)?.scrollIntoView({ block: "nearest" }));
      if (ev.key === "Tab") {
        if (!selected || ev.altKey) return;
        ev.preventDefault();
        // Several selected: they all move a level together (and stay selected).
        const many = extra.size ? [...extra, selected] : null;
        run((d) => (many ? (ev.shiftKey ? outdentMany(d, many) : indentMany(d, many)) : ev.shiftKey ? outdent(d, selected) : indent(d, selected)));
      } else if (mod && ev.altKey) {
        if (!selected || ev.shiftKey) return;
        ev.preventDefault();
        run((d) => moveStep(d, selected, up ? -1 : 1));
        reveal(selected);
      } else if (mod) {
        const p = proj.current();
        if (!p || !selected) return;
        const rows = shownRowsOf(p);
        const i = rows.findIndex((r) => r.task.id === selected);
        if (i < 0) return;
        ev.preventDefault();
        const next = rows[nestTarget(rows, i, up ? -1 : 1)].task.id;
        if (ev.shiftKey) selectRange(next); // from the anchor to the nest's end, growing each press
        else selectOnly(next);
        reveal(next);
      } else {
        const p = proj.current();
        if (!p) return;
        const ids = shownRowsOf(p).map((r) => r.task.id);
        if (!ids.length) return;
        ev.preventDefault();
        const i = selected ? ids.indexOf(selected) : -1;
        // Nothing selected (or hidden in a collapsed summary): ↓ starts at the top, ↑ at the bottom.
        const next = i < 0 ? ids[up ? ids.length - 1 : 0] : ids[Math.max(0, Math.min(ids.length - 1, i + (up ? -1 : 1)))];
        if (ev.shiftKey && selected) selectRange(next); // Shift+↑/↓ extends the selection
        else setSelected(next);
        reveal(next);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [editing, selected, extra, run, proj, startEdit, act, toast, selectRange, insertKey]);

  // ⌘V (when not typing in a field): tasks copied here with ⌘C paste as themselves; any other
  // text (a list from notes, Word or an email; rows from a spreadsheet) becomes new tasks
  // (paste-to-timeline, entry/pasteOutline.ts), right after the selected task or at the end.
  useEffect(() => {
    const onPaste = (ev: ClipboardEvent) => {
      if (editing || modeRef.current === "overview") return;
      const t = ev.target as HTMLElement | null;
      if (t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable)) return;
      const text = ev.clipboardData?.getData("text/plain") ?? "";
      const after = selected && proj.current()?.tasks[selected] ? selected : null;
      const select = (roots: Id[]) => {
        if (!roots.length) return;
        setExtra(new Set(roots.slice(0, -1)));
        focusKeeping(roots[roots.length - 1]); // the pasted tasks end up selected
      };
      if (clipboard && (!text.trim() || text.replace(/\r\n/g, "\n").trimEnd() === clipboardText.trimEnd())) {
        ev.preventDefault();
        const clip = clipboard;
        select(act((d) => pasteTasks(d, clip, after && d.tasks[after] ? after : null)) ?? []);
        return;
      }
      const outline = parseOutline(text);
      if (!outline) return;
      ev.preventDefault();
      select(act((d) => addOutline(d, outline.rows, after && d.tasks[after] ? after : null)) ?? []);
      const n = outline.rows.length;
      const undo = /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘Z" : "Ctrl+Z";
      toast(`Added ${n} task${n === 1 ? "" : "s"} from the pasted ${outline.kind === "table" ? "rows" : "list"}${outline.unreadable ? ` (${outline.unreadable} with dates it couldn't read)` : ""} · ${undo} to undo`);
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  });

  // ---- tasklist actions -------------------------------------------------------------
  /**
   * A new task at the end of the list. An empty project's first task starts
   * today; otherwise it's tacked onto the end: it starts where the last task
   * finishes and the last task gates it (unless you type a start date).
   */
  const addAtEnd = () => {
    const p = proj.current();
    const order: Id[] = [];
    const walk = (parent: Id | null) => {
      if (!p) return;
      for (const t of childrenOf(p, parent)) {
        order.push(t.id);
        walk(t.id);
      }
    };
    walk(null);
    const last = p ? order.filter((x) => !hasKids(p, x)).pop() : undefined; // last plain task, groups take no links
    const id = act((d) => createTask(d, { parentId: null, start: last ? spanOf(d.project, last).end : undefined }));
    if (id) startEdit(id, "name", { fresh: true, chainPrev: last ?? null });
  };
  addAtEndRef.current = addAtEnd;

  // Drawing a new task: drag across the empty timeline below the last task, from a
  // start day to an end day (either way); on release it's added there, name field open.
  const [draw, setDraw] = useState<{ a: number; b: number } | null>(null); // day indexes from range.start
  const onTimelineDown = (ev: React.PointerEvent) => {
    setSelected(null);
    if (ev.button !== 0 || editing) return;
    const r = timelineRef.current!.getBoundingClientRect();
    if (ev.clientY - r.top < bodyH) return panFrom(ev); // among the rows: drag the view; below them: draw a task
    const dayAt = (clientX: number) => Math.floor(axisRef.current.at(clientX - r.left));
    const a = dayAt(ev.clientX), x0 = ev.clientX;
    let cur: { a: number; b: number } | null = null;
    const move = (e: PointerEvent) => {
      if (!cur && Math.abs(e.clientX - x0) < 4) return; // a click, not a drag
      cur = { a, b: dayAt(e.clientX) };
      setDraw(cur);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setDraw(null);
      if (!cur) return;
      const lo = addDays(range.start, Math.min(cur.a, cur.b)), hi = addDays(range.start, Math.max(cur.a, cur.b));
      const id = act((d) => {
        const nid = createTask(d, { parentId: null, start: lo });
        resize(d, nid, d.task(nid).start, workdaysThrough(d.task(nid).start, hi < d.task(nid).start ? d.task(nid).start : hi));
        return nid;
      });
      if (id) startEdit(id, "name", { fresh: true, single: true }); // stands alone: no links, no next row
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  /**
   * Grab empty timeline space among the rows and drag to move the view, any direction. The
   * tasklist lives in the same scroller, so its rows follow the timeline as it goes.
   */
  const panFrom = (ev: React.PointerEvent) => {
    const el = scrollRef.current;
    if (!el || (ev.target as Element).closest(".gd-bar, .gd-link-end, button, input, a")) return;
    ev.preventDefault(); // no text selection while dragging
    const x0 = ev.clientX, y0 = ev.clientY, sl = el.scrollLeft, st = el.scrollTop;
    let moved = false;
    const move = (e: PointerEvent) => {
      if (!moved && Math.hypot(e.clientX - x0, e.clientY - y0) < 3) return; // a click, not a drag
      if (!moved) { moved = true; el.classList.add("panning"); }
      el.scrollLeft = sl - (e.clientX - x0);
      el.scrollTop = st - (e.clientY - y0);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      el.classList.remove("panning");
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  };
  /** New task right below `id`, at its level, ready to type. */
  const addBelow = (id: Id) => {
    const nid = act((d) => createBelow(d, id));
    if (nid) startEdit(nid, "name", { fresh: true });
  };

  const onMenu = async (action: string, id: Id) => {
    switch (action) {
      case "add": {
        // Chained in: after this task (gated by it, gating what it gated), or on a group, as its last task.
        const ins = act((d) => insertAfter(d, id));
        if (ins) startEdit(ins.id, "name", { fresh: true, insert: true, restore: ins.replaced });
        break;
      }
      case "indent": run((d) => indent(d, id)); break;
      case "outdent": run((d) => outdent(d, id)); break;
      case "owner": startEdit(id, "owner"); break;
      case "milestone": {
        // A pinned milestone first becomes a plain milestone; clicked again, it turns back into a task.
        const t = proj.current()?.tasks[id];
        if (t?.pinned) run((d) => setPinned(d, id, false));
        else if (t) run((d) => setMilestone(d, id, t.duration !== 0));
        break;
      }
      case "pin": {
        const t = proj.current()?.tasks[id];
        if (t) run((d) => setPinned(d, id, !t.pinned));
        break;
      }
      case "delete": {
        const p = proj.current();
        if (!p?.tasks[id]) return;
        const kids = descendantsOf(p, id).length;
        if (kids && !(await confirmDialog(`Delete "${p.tasks[id].text}" and its ${kids} subtask${kids === 1 ? "" : "s"}?`))) return;
        if (editing?.id === id) setEditing(null);
        act((d) => deleteTask(d, id));
        if (selected === id) setSelected(null);
        break;
      }
    }
  };

  // ---- tasklist drag-reorder ------------------------------------------------------------
  const onRowPointerDown = (ev: React.PointerEvent, id: Id) => {
    if (ev.button !== 0 || editing?.id === id) return;
    const mod = /Mac|iPhone|iPad/.test(navigator.platform) ? ev.metaKey : ev.ctrlKey;
    if (ev.shiftKey) return selectRange(id); // a range: no drag
    if (mod) {
      // Toggle one row in or out of the selection.
      const all = new Set([...extra, ...(selected ? [selected] : [])]);
      if (all.has(id)) all.delete(id);
      else all.add(id);
      const focus = all.has(id) ? id : [...all].pop() ?? null;
      if (focus) all.delete(focus);
      setExtra(all);
      focusKeeping(focus);
      return;
    }
    selectOnly(id);
    if (keepRef.current) return; // showing only search matches: no reordering
    setRowDragBoth({ id, y0: ev.clientY, gap: -1, active: false });
  };
  const rowDragging = !!rowDrag;
  useEffect(() => {
    if (!rowDragging) return;
    const move = (ev: PointerEvent) => {
      const cur = rowDragLive.current;
      const body = timelineRef.current?.getBoundingClientRect();
      if (!cur || !body) return;
      const active = cur.active || Math.abs(ev.clientY - cur.y0) > 5;
      const gap = Math.max(0, Math.min(rows.length, Math.round((ev.clientY - body.top) / ROW_H)));
      if (active !== cur.active || gap !== cur.gap) setRowDragBoth({ ...cur, active, gap });
    };
    const up = () => {
      const r = rowDragLive.current;
      setRowDragBoth(null);
      if (!r || !r.active) return;
      const from = rowIndex.get(r.id) ?? -1;
      if (r.gap === from || r.gap === from + 1) return;
      const before = r.gap < rows.length ? rows[r.gap].task.id : null;
      if (before && (before === r.id || isAncestor(proj.current()!, r.id, before))) return;
      run((d) => moveBefore(d, r.id, before));
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up, { once: true });
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
  }, [rowDragging, rows, rowIndex, run, proj]);

  // ---- timeline: bar drag / resize ---------------------------------------------------------
  // Drag the little handle on a bar's bottom edge to set its progress (in Preferences' steps).
  const onProgressDown = (ev: React.PointerEvent, id: Id) => {
    if (ev.button !== 0) return;
    ev.stopPropagation();
    ev.preventDefault();
    const group = groupFor(id);
    if (group) refocus(id);
    else setSelected(id);
    const bar = (ev.currentTarget as HTMLElement).closest(".gd-bar")!.getBoundingClientRect();
    const steps = Math.round(100 / progressStep); // e.g. 10% → 10 steps
    const valueAt = (x: number) => Math.max(0, Math.min(1, Math.round(((x - bar.left) / bar.width) * steps) / steps));
    let value = valueAt(ev.clientX);
    setProgDrag({ id, value });
    const move = (e: PointerEvent) => {
      value = valueAt(e.clientX);
      setProgDrag({ id, value });
    };
    const up = () => {
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", up);
      setProgDrag(null);
      const p = proj.current();
      const ids = group ? group.filter((i) => p?.tasks[i] && !hasKids(p, i)) : [id];
      run((d) => void ids.forEach((i) => setProgress(d, i, value)));
      many(ids.length, `${Math.round(value * 100)}% done`);
    };
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", up);
  };
  const onBarPointerDown = (ev: React.PointerEvent, id: Id, mode: BarDrag["mode"]) => {
    if (ev.button !== 0) return;
    ev.stopPropagation();
    // Grabbing one of several selected bars moves them all, so the selection stays.
    const group = mode === "move" && extra.size && isSel(id) ? [...new Set([...extra, ...(selected ? [selected] : [])])] : undefined;
    if (!group) selectOnly(id);
    const tl = timelineRef.current!.getBoundingClientRect();
    setBarDragBoth({ id, mode, x0: ev.clientX, cx0: ev.clientX - tl.left, cy0: ev.clientY - tl.top, delta: 0, slot: null, active: false, group });
    if (mode === "move") {
      // Latched on: the open hand closes until release, wherever the pointer goes.
      document.body.classList.add("gd-bar-held");
      const off = () => { document.body.classList.remove("gd-bar-held"); window.removeEventListener("pointerup", off); window.removeEventListener("pointercancel", off); };
      window.addEventListener("pointerup", off);
      window.addEventListener("pointercancel", off);
    }
    if (mode !== "move") {
      // Pressing an edge: flash the date it stands for right away, and fade the ↔
      // cursor to half strength while held so the date shows through it.
      const p = proj.current();
      if (p?.tasks[id]) {
        const s = spanOf(p, id);
        const date = mode === "resize-l" ? s.start : addDays(s.end, -1);
        setFlash({ id, side: mode === "resize-l" ? "start" : "end", text: mmdd(date), key: ++flashKey.current });
      }
      document.body.classList.add("gd-edge-held");
      window.addEventListener("pointerup", () => document.body.classList.remove("gd-edge-held"), { once: true });
    }
  };
  const barDragging = !!barDrag;
  // While dragging, once the bar rests on a new date for 0.25s, flash that date
  // in the bar (start date for a move or left edge, end date for the right edge).
  const [flash, setFlash] = useState<{ id: Id; side: "start" | "end"; text: string; key: number } | null>(null);
  const flashKey = useRef(0);
  // Lives outside the effect below, which re-subscribes on re-renders mid-drag.
  const settleTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(settleTimer.current), []);
  useEffect(() => {
    if (!barDragging) return;
    const scheduleFlash = (b: BarDrag) => {
      window.clearTimeout(settleTimer.current);
      settleTimer.current = window.setTimeout(() => {
        if (barDragLive.current?.delta !== b.delta) return; // moved on, or dropped
        const p = proj.current();
        if (!p?.tasks[b.id]) return;
        const s = spanOf(dragPreview(p, b), b.id);
        const date = b.mode === "resize-r" ? addDays(s.end, -1) /* last day */ : s.start;
        setFlash({ id: b.id, side: b.mode === "resize-r" ? "end" : "start", text: mmdd(date), key: ++flashKey.current });
      }, 250);
    };
    let last: PointerEvent | null = null;
    const move = (ev: PointerEvent) => {
      last = ev;
      const cur = barDragLive.current;
      if (!cur) return;
      const tl = timelineRef.current?.getBoundingClientRect();
      const x = ev.clientX - (tl?.left ?? 0), y = ev.clientY - (tl?.top ?? 0); // on the content
      const active = cur.active || Math.hypot(x - cur.cx0, y - cur.cy0) > 3;
      // Whole days at every zoom level, measured on the axis (days off are narrower).
      const ax = axisRef.current;
      const delta = Math.round(ax.at(x) - ax.at(cur.cx0));
      // Moving a bar can also reorder it within its group (not resizing an edge).
      const p = proj.current();
      const slot = cur.mode === "move" && !cur.group && !keepRef.current && p?.tasks[cur.id] ? slotAt(p, cur.id, y, y - cur.cy0) : null;
      if (active !== cur.active || delta !== cur.delta || slot !== cur.slot) {
        const next = { ...cur, active, delta, slot };
        setBarDragBoth(next);
        if (active && delta !== cur.delta) scheduleFlash(next);
      }
    };
    // Near an edge of the view, keep scrolling it (up/down only when moving a bar, not resizing).
    let raf = 0, then = performance.now();
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(150, now - then); // capped, so a stalled frame doesn't jump far
      then = now;
      const el = scrollRef.current, cur = barDragLive.current;
      if (!el || !last || !cur?.active) return;
      if (edgeScroll(el, last, dt, headerHRef.current, listWRef.current, cur.mode === "move")) move(last);
    };
    raf = requestAnimationFrame(tick);
    const up = () => {
      window.clearTimeout(settleTimer.current);
      const b = barDragLive.current;
      setBarDragBoth(null);
      if (!b || !b.active || (!b.delta && b.slot == null)) return;
      run((d) => applyDrag(d, b)); // dates and order together: one undo step
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up, { once: true });
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
  }, [barDragging, run, proj]);

  // ---- timeline: drawing links ------------------------------------------------------------
  const toTimeline = (clientX: number, clientY: number) => {
    const r = timelineRef.current!.getBoundingClientRect();
    return { x: clientX - r.left, y: clientY - r.top };
  };
  const onLinkHandleDown = (ev: React.PointerEvent, id: Id, side: "start" | "end") => {
    if (ev.button !== 0) return;
    ev.stopPropagation();
    ev.preventDefault();
    const p = toTimeline(ev.clientX, ev.clientY);
    setLinkDragBoth({ source: id, side, x0: p.x, y0: p.y, x: p.x, y: p.y });
  };
  const linkDragging = !!linkDrag;
  useEffect(() => {
    if (!linkDragging) return;
    let last: PointerEvent | null = null;
    const move = (ev: PointerEvent) => {
      last = ev;
      const cur = linkDragLive.current;
      if (!cur) return;
      const p = toTimeline(ev.clientX, ev.clientY);
      // The bar under the cursor, if it can take this link (not itself, not a group).
      const el = document.elementFromPoint(ev.clientX, ev.clientY)?.closest("[data-bar-id]") as HTMLElement | null;
      const over = el?.dataset.barId;
      const pr = proj.current();
      const target = over && over !== cur.source && pr && !hasKids(pr, over) ? over : undefined;
      setLinkDragBoth({ ...cur, x: p.x, y: p.y, target });
    };
    const up = (ev: PointerEvent) => {
      const l = linkDragLive.current;
      setLinkDragBoth(null);
      if (!l) return;
      const el = document.elementFromPoint(ev.clientX, ev.clientY)?.closest("[data-bar-id]") as HTMLElement | null;
      const targetId = el?.dataset.barId;
      if (!targetId || targetId === l.source) return;
      const r = el!.getBoundingClientRect();
      // A diamond is too small to aim at a half: links onto a milestone are to its date.
      const toEnd = !isMilestone(proj.current()!, targetId) && ev.clientX > r.left + r.width / 2;
      const type: LinkType = l.side === "end" ? (toEnd ? FF : FS) : toEnd ? SF : SS;
      run((d) => addLink(d, l.source, targetId, type));
    };
    // Near an edge of the view (or past it), keep scrolling, in any direction, so a task off
    // screen can be reached; the dashed line and the target outline follow as it scrolls.
    let raf = 0, then = performance.now();
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(150, now - then); // capped, so a stalled frame doesn't jump far
      then = now;
      const el = scrollRef.current;
      if (el && last && edgeScroll(el, last, dt, headerHRef.current, listWRef.current, true)) move(last);
    };
    raf = requestAnimationFrame(tick);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up, { once: true });
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
  }, [linkDragging, run]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- scrolling: start near the work, keep the centre date when zooming --------------------
  const scrolledFor = useRef<string | null>(null);
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el || !project || scrolledFor.current === projectId) return;
    scrolledFor.current = projectId;
    const starts = Object.keys(project.tasks).map((id) => spanOf(project, id).start);
    const first = starts.length ? new Date(Math.min(...starts.map((d) => d.getTime()))) : startOfDay(new Date());
    el.scrollLeft = Math.max(0, xOf(first) - FIT_LEFT); // room left of it for the first bars' names (as Fit to screen)
  }, [project, projectId, xOf]);

  // The date kept in place on zoom: under the pointer for a pinch, else mid-view.
  const zoomAnchor = useRef<number | null>(null); // px from the timeline's visible left edge
  const lastZoom = useRef({ axis, start: range.start });
  useLayoutEffect(() => {
    const el = scrollRef.current;
    const prev = lastZoom.current;
    lastZoom.current = { axis, start: range.start };
    if (!el || prev.axis === axis) return;
    const at = zoomAnchor.current ?? (el.clientWidth - listWRef.current) / 2;
    zoomAnchor.current = null;
    const day = prev.axis.at(el.scrollLeft + at) + daysBetween(range.start, prev.start); // day index under the anchor
    el.scrollLeft = Math.max(0, axis.xAt(day) - at);
  }, [axis, range.start]);
  // After Fit to screen re-zooms: the plan's first day at the left (room for its names), the top at the top.
  const fitStart = useRef<Date | null>(null);
  useLayoutEffect(() => {
    const el = scrollRef.current, d = fitStart.current;
    if (!el || !d) return;
    fitStart.current = null;
    el.scrollLeft = Math.max(0, xOf(d) - FIT_LEFT);
  }, [axis, xOf]);

  // Pinch to zoom. Chrome/Edge/Firefox report a trackpad pinch as a wheel
  // event with ctrlKey; Safari sends gesture events with a running scale.
  const pinchRef = useRef(onPinch);
  pinchRef.current = onPinch;
  const hasProject = !!project;
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const anchorAt = (clientX: number) => {
      zoomAnchor.current = Math.max(0, clientX - el.getBoundingClientRect().left - listWRef.current);
    };
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault(); // not the browser's page zoom
      anchorAt(e.clientX);
      pinchRef.current?.(Math.exp(-e.deltaY * 0.01));
    };
    let lastScale = 1;
    const gStart = (e: Event) => {
      e.preventDefault();
      lastScale = 1;
    };
    const gChange = (e: Event) => {
      e.preventDefault();
      const g = e as Event & { scale: number; clientX: number };
      anchorAt(g.clientX);
      pinchRef.current?.(g.scale / lastScale);
      lastScale = g.scale;
    };
    el.addEventListener("wheel", wheel, { passive: false });
    el.addEventListener("gesturestart", gStart);
    el.addEventListener("gesturechange", gChange);
    return () => {
      el.removeEventListener("wheel", wheel);
      el.removeEventListener("gesturestart", gStart);
      el.removeEventListener("gesturechange", gChange);
    };
  }, [hasProject]);

  /** The inline field for whatever is being edited (name, owner or a column cell). */
  const PLACEHOLDER: Record<EditMode, string> = { name: "Task name...", owner: "Owner...", start: "Start", duration: "Days", end: "End", progress: "%", variance: "", pstart: "", pend: "" };
  const HINT: Record<EditMode, string> = {
    name: "Add dates with [start, end] or [start, days], e.g. [11/20, 5]",
    owner: "Who owns this task? Enter saves; leave empty to clear.",
    start: `Start date, e.g. ${formatDate(new Date(2026, 11, 1))} or Dec 1. Moves the task.`,
    duration: "Length: 5 or 5d (days), 2w (weeks), 3m (months)",
    end: `Last day, e.g. ${formatDate(new Date(2026, 11, 5))} or Dec 5`,
    progress: "Percent done, 0–100",
    variance: "",
    pstart: "",
    pend: "",
  };
  const pickDate = (date: Date) => {
    const e = editing;
    setPicker(null);
    if (!e || (e.mode !== "start" && e.mode !== "end")) return;
    const text = fullDate(date);
    const problem = cellProblem(e.mode, e.id, text);
    if (problem) {
      setDraft(text);
      setInvalid(problem);
      setFocusTick((n) => n + 1);
      return;
    }
    applyCell(e.mode, e.id, text, e.group);
    setEditing(null);
  };
  const openPicker = (btn: HTMLElement) => setPicker({ anchor: btn.getBoundingClientRect() });
  const calendarButton = (onOpen: (btn: HTMLElement) => void) => (
    <button
      type="button"
      className="gd-cal-btn"
      title="Choose from a calendar"
      aria-label="Choose from a calendar"
      onPointerDown={(ev) => ev.stopPropagation()}
      onMouseDown={(ev) => ev.preventDefault()}
      onClick={(ev) => onOpen(ev.currentTarget)}
    >
      <Icon name="calendar" />
    </button>
  );
  const entryField = () => {
    if (!editing) return null;
    const input = entryInput();
    if (editing.mode !== "start" && editing.mode !== "end") return input;
    return (
      <span className="gd-editor gd-datefield">
        {input}
        {calendarButton((btn) => (picker ? setPicker(null) : openPicker(btn)))}
      </span>
    );
  };
  const entryInput = () =>
    editing && (
      <input
        ref={inputRef}
        className={`gd-entry ${editing.mode}${invalid ? " invalid" : ""}`}
        value={draft}
        placeholder={PLACEHOLDER[editing.mode]}
        title={invalid ?? HINT[editing.mode]}
        autoComplete="off"
        spellCheck={false}
        onChange={(ev) => {
          setDraft(ev.target.value);
          setInvalid(null);
        }}
        onKeyDown={onEntryKey}
        onPointerDown={(ev) => ev.stopPropagation()}
      />
    );

  if (!project) return <p className="gd-loading">Loading…</p>;

  // ---- render -------------------------------------------------------------------------------
  const today = startOfDay(new Date());
  const links = Object.values(project.links);
  // Every link's route (see routeLinks), worked out again only when bars or links change.
  // Once the plan uses regions, each group's timeline name carries its region: "Assembly (TW)".
  const showRegions = usesRegions(project);
  const tlName = (id: Id) => nameWithRegion(project, id, showRegions);
  const routeDeps = [links, rows, barBox, project, calendar];
  if (!routeCache.current || routeCache.current.deps.some((d, i) => d !== routeDeps[i])) routeCache.current = { deps: routeDeps, value: (() => {
    return routeLinks(links, (id) => barBox(project, id), (id) => isMilestone(project, id));
  })() };
  const { routes, labelRoom } = routeCache.current.value;
  /**
   * The links of the selected or hovered task (its bar or its name) light up over the bars,
   * each in the full colour of the bar of the task that gates it, so its chain reads through
   * any tangle. Hovering also fades the other links.
   */
  const focusIds = [selected, hoverBar].filter((x): x is Id => !!x);
  const hot = new Set(links.filter((l) => focusIds.includes(l.source) || focusIds.includes(l.target)).map((l) => l.id));
  const hoverHot = !!hoverBar && links.some((l) => l.source === hoverBar || l.target === hoverBar);

  // The Overview view: the same plan, summarised for presenting (always live). It lies over the
  // timeline, which stays mounted (hidden) so its scroll and listeners survive switching back.
  const overviewView = mode === "overview" ? <OverviewView overview={buildOverview(project, projectName)} colors={colors} /> : null;

  return (
    <div className={`gd-root${barDrag ? " dragging-bar" : ""}${linkDrag ? " linking" : ""}${overviewView ? " ov-on" : ""}`} style={{ ...(densityVars() as React.CSSProperties), ["--header-h" as any]: `${headerH}px` }}>
    {overviewView}
    {find.open && !overviewView && (
      <FindBar
        query={find.q}
        count={matches.length}
        at={find.at}
        only={find.only}
        focusKey={find.focusKey}
        onQuery={onFindQuery}
        onStep={onFindStep}
        onOnly={(only) => setFind((f) => ({ ...f, only }))}
        onClose={closeFind}
      />
    )}
    <div className="gd-chart" ref={scrollRef}>
      <div
        className="gd-canvas"
        style={{ gridTemplateColumns: `${listW}px ${timelineW}px`, gridTemplateRows: `${headerH}px auto` }}
      >
        {/* header: tasklist */}
        <div className="gd-corner">
          <div className="gd-corner-name" style={{ width: nameW }}>
            <span className="gd-colresize" title="Drag to resize" onPointerDown={(ev) => onColResize(ev, "name")} />
            <span className="gd-corner-title">Tasks</span>
            <button type="button" className="gd-head-add new" title="New task" aria-label="New task" onClick={addAtEnd}>
              <Icon name="add" />
            </button>
            <span className="gd-corner-gap" />
            <span className="gd-colpick">
              <button
                type="button"
                className="gd-head-add"
                title="Show columns"
                aria-label="Show columns"
                aria-expanded={columnMenu}
                onClick={() => setColumnMenu((v) => !v)}
              >
                <Icon name="columns" />
              </button>
              {columnMenu && (
                <div className="gd-colmenu" role="menu" aria-label="Columns">
                  {order.map((id) => COLUMNS.find((c) => c.id === id)!).map((c) => (
                    <label key={c.id} role="menuitemcheckbox" aria-checked={columns.includes(c.id)}>
                      <input type="checkbox" checked={columns.includes(c.id)} onChange={() => toggleColumn(c.id)} />
                      {c.label}
                    </label>
                  ))}
                </div>
              )}
            </span>
          </div>
          {shownColumns.map((c) => (
            <div key={c.id} className={`gd-colhead ${c.id}${colDrag?.id === c.id ? " moving" : ""}`} style={{ width: widths[c.id], ...dragStyle(c.id) }} onPointerDown={(ev) => onColDrag(ev, c.id)}>
              {c.label}
              <span className="gd-colresize" title="Drag to resize" onPointerDown={(ev) => onColResize(ev, c.id)} />
            </div>
          ))}
        </div>

        {/* header: timeline scale */}
        <div className={`gd-scale rows-${scale.length} zoom-${zoomLevel}`}>
          {scale.map((row) => {
            // Week view with weekday initials: each week shows its Monday's date over the M,
            // with the week number centred in the week.
            const weekDates = zoomLevel === "week" && row.kind === "mid" && scale.length === 3;
            return (
              <div key={row.kind} className={`gd-scale-row ${row.kind}`}>
                {row.cells.map((c) => {
                  const isToday = row.kind !== "top" && c.days === 1 && c.start.getTime() === today.getTime();
                  const monday = c.start.getDay() === 1;
                  return (
                    <div
                      key={c.start.getTime()}
                      className={`gd-scale-cell${c.weekend ? " weekend" : ""}${isToday ? " today" : ""}${monday ? " mon" : ""}${weekDates ? " wk" : ""}`}
                      style={{ left: xOf(c.start), width: xOf(addDays(c.start, c.days)) - xOf(c.start) }}
                      title={isToday ? "Today" : c.days === 1 ? holidayLabel(c.start) : undefined}
                    >
                      {weekDates ? (
                        <>
                          {monday && (
                            <span className={`wk-date${c.start.getTime() === today.getTime() ? " today" : ""}`} style={{ width: xOf(addDays(c.start, 1)) - xOf(c.start) }}>
                              {c.start.getDate()}
                            </span>
                          )}
                          <span className="wk-num">{c.label}</span>
                        </>
                      ) : row.kind === "mid" && zoomLevel === "day" && c.weekend ? null /* days off: no date, just the letter and shading */ : (
                        <span>{c.label}</span>
                      )}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>

        {/* body: tasklist */}
        <div className="gd-tasklist" style={{ minHeight: bodyH }}>
          {rows.map(({ task: t, level, isSummary }, rowNo) => {
            const isEditing = editing?.id === t.id;
            const isLast = rowNo === rows.length - 1;
            return (
              <div
                key={t.id}
                data-row-id={t.id}
                className={`gd-row${isSel(t.id) ? " selected" : ""}${isSummary ? " summary" : ""}${matchSet.has(t.id) ? " found" : ""}`}
                style={{ height: ROW_H, ...cssColor(t.id) }}
              >
                <div
                  className="gd-name"
                  style={{ paddingLeft: 8 + level * 18 }}
                  onPointerDown={(ev) => onRowPointerDown(ev, t.id)}
                  onDoubleClick={() => startEdit(t.id, "name")}
                >
                  {isSummary ? (
                    <button
                      type="button"
                      className="gd-caret"
                      aria-label={t.isOpen ? "Collapse" : "Expand"}
                      onPointerDown={(ev) => ev.stopPropagation()}
                      onClick={() => act((d) => setOpen(d, t.id, !t.isOpen), { history: false })}
                    >
                      {t.isOpen ? "▾" : "▸"}
                    </button>
                  ) : isLast ? (
                    // The last row: hovering left of its dot shows + (new task right below, same level).
                    <button
                      type="button"
                      className="gd-add-below"
                      title="New task below"
                      aria-label="New task below"
                      onPointerDown={(ev) => ev.stopPropagation()}
                      onDoubleClick={(ev) => ev.stopPropagation()}
                      onClick={() => addBelow(t.id)}
                    >
                      <Icon name="add" />
                    </button>
                  ) : (
                    <span className="gd-caret-spacer" />
                  )}
                  {isEditing && editing.mode === "name" || (isEditing && editing.mode === "owner" && !columns.includes("owner")) ? (
                    entryField()
                  ) : (
                    <>
                      <span
                        className={`gd-dotwrap${stripOpen === t.id ? " open" : ""}${stripShut === t.id ? " shut" : ""}`}
                        onPointerDown={(ev) => ev.stopPropagation()}
                        onDoubleClick={(ev) => ev.stopPropagation()}
                        onMouseLeave={() => {
                          if (stripShut === t.id) setStripShut(null);
                          if (stripOpen === t.id) setStripOpen(null);
                        }}
                      >
                        <button
                          type="button"
                          className={`gd-dot${!isSummary && t.duration === 0 ? (t.pinned ? " ms pinned" : " ms") : ""}${dotPct(t.id, isSummary) >= 100 ? " done" : ""}`}
                          style={{ ["--p" as any]: `${dotPct(t.id, isSummary)}%` }}
                          aria-label={`Task colour: ${t.color ? COLOR_NAMES[t.color] : "Auto"}`}
                          onClick={() => setStripOpen(t.id)}
                        />
                        {/* Hover the dot: the colours slide out over the name; one click picks. */}
                        <span className="gd-swatch-strip" role="group" aria-label="Task colour">
                          <button
                            type="button"
                            className={`gd-sw auto${t.color ? "" : " on"}`}
                            aria-label={isSummary ? "Auto colour" : "Auto (follow its group)"}
                            data-tip="Auto"
                            onClick={() => pickColor(t.id, null)}
                          />
                          {PALETTE.map((k) => (
                            <button
                              key={k}
                              type="button"
                              className={`gd-sw${t.color === k ? " on" : ""}`}
                              style={{ ["--sw" as any]: colorVar(k) }}
                              aria-label={COLOR_NAMES[k]}
                              onClick={() => pickColor(t.id, k)}
                            />
                          ))}
                        </span>
                      </span>
                      <span className="gd-text">{t.text}</span>
                      {isSummary && calendar.regions.length > 1 && (() => {
                        // A group's region: set here, or (muted) the one it follows from the group it's in.
                        const inherited = regionName(regionOf(project, t.parentId));
                        return (
                          <select
                            className={`gd-region${t.region ? "" : " inherited"}`}
                            value={t.region && calendar.regions.some((r) => r.id === t.region) ? t.region : ""}
                            aria-label="Region"
                            title={t.region ? `Region: ${regionName(t.region)}` : `Region: ${inherited} (follows ${t.parentId ? "its group" : "the default"})`}
                            onPointerDown={(ev) => ev.stopPropagation()}
                            onDoubleClick={(ev) => ev.stopPropagation()}
                            onChange={(ev) => run((d) => setRegion(d, t.id, ev.target.value || null))}
                          >
                            <option value="">{inherited} (auto)</option>
                            {calendar.regions.map((r) => (
                              <option key={r.id} value={r.id}>
                                {r.name || "Unnamed"}
                              </option>
                            ))}
                          </select>
                        );
                      })()}
                      {t.owner && !columns.includes("owner") && <span className="gd-owner" title="Owner">{t.owner}</span>}
                    </>
                  )}
                </div>
                <div className="gd-actions">
                  <span className="gd-dots" title="Task actions"><Icon name="dots" /></span>
                  <div className="gd-menu" role="toolbar" aria-label="Task actions">
                    {([
                      ["delete", "Delete task"],
                      ["owner", t.owner ? "Change owner" : "Set owner"],
                      ["outdent", "Outdent (Shift+Tab)"],
                      ["indent", "Indent (Tab)"],
                      ["milestone", isSummary ? "A task with subtasks can't be a milestone" : t.pinned ? "Unpin: make it a plain milestone" : t.duration === 0 ? "Make it a task" : "Make it a milestone"],
                      ["pin", isSummary || t.duration !== 0 ? "Only a milestone can be pinned" : t.pinned ? "Unpin: let dependencies move it again" : "Pin to its date: dependencies can't push it"],
                      ["add", "New task below"],
                    ] as const).map(([a, title]) => (
                      <button
                        key={a}
                        type="button"
                        data-action={a}
                        title={title}
                        aria-label={title}
                        className={(a === "milestone" && !isSummary && t.duration === 0) || (a === "pin" && t.pinned) ? "on" : undefined}
                        disabled={(a === "milestone" && isSummary) || (a === "pin" && (isSummary || t.duration !== 0))}
                        onClick={() => onMenu(a, t.id)}
                      >
                        <Icon name={a} />
                      </button>
                    ))}
                  </div>
                </div>
                {shownColumns.map((c) => {
                  const span = spanOf(project, t.id);
                  const planned = c.id === "pstart" || c.id === "pend";
                  const derived = planned || c.id === "variance" || (isSummary && (c.id === "duration" || c.id === "end" || c.id === "progress")); // follows the subtasks (variance, planned: worked out)
                  const ps = planned ? plannedSpanOf(project, t.id) : null;
                  const pushed = ps ? inTaskRegion(project, t.id, () => workdaysBetween(ps.start, span.start)) : 0;
                  const text =
                    c.id === "start" ? shortDate(span.start)
                    : c.id === "end" ? shortDate(addDays(span.end, -1))
                    : c.id === "pstart" ? shortDate(ps!.start)
                    : c.id === "pend" ? shortDate(addDays(ps!.end, -1))
                    : c.id === "duration" ? (!isSummary && t.duration === 0 ? "◆" : `${inTaskRegion(project, t.id, () => workdaysBetween(span.start, span.end))}d`)
                    : c.id === "progress" ? `${Math.round(rollupProgress(project, t.id, progDrag) * 100)}%`
                    : c.id === "variance" ? varianceText(endVariance(project, t.id))
                    : (t.owner ?? "");
                  return (
                    <div
                      key={c.id}
                      className={`gd-cell ${c.id}${derived ? " derived" : ""}${pushed > 0 ? " drift" : ""}${colDrag?.id === c.id ? " moving" : ""}`}
                      style={{ width: widths[c.id], ...dragStyle(c.id) }}
                      title={
                        planned
                          ? pushed > 0
                            ? `Target ${shortDate(ps!.start)}; its links moved it ${pushed} working day${pushed === 1 ? "" : "s"} later, to ${shortDate(span.start)}`
                            : isSummary ? "Its tasks' target dates" : "The date you set (its links haven't moved it)"
                          : derived ? "Follows its subtasks" : `Double-click to edit ${c.label.toLowerCase()}`
                      }
                      onDoubleClick={() => !derived && startEdit(t.id, c.id)}
                    >
                      {isEditing && editing.mode === c.id ? (
                        entryField()
                      ) : (
                        <>
                          <span>{text}</span>
                          {!derived && (c.id === "start" || c.id === "end") &&
                            calendarButton((btn) => {
                              const anchor = btn.getBoundingClientRect();
                              startEdit(t.id, c.id);
                              setPicker({ anchor });
                            })}
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            );
          })}
          {/* The empty space below the last task: hovering shows "+ Add task" (or press Enter). */}
          <div className="gd-addzone" onPointerDown={(ev) => ev.stopPropagation()}>
            <button type="button" className="gd-addrow" style={{ height: ROW_H }} title="Add a task (Enter)" onClick={addAtEnd}>
              <Icon name="add" />
              <span>Add task</span>
            </button>
          </div>
          {rowDrag?.active && <div className="gd-drop-line" style={{ top: rowDrag.gap * ROW_H - 1 }} />}
        </div>

        {/* body: timeline */}
        <div
          className="gd-timeline"
          ref={timelineRef}
          style={{ minHeight: bodyH }}
          onPointerDown={onTimelineDown}
          // a press anywhere (grabbing a group's bracket included) clears the holiday bubble at once
          onPointerDownCapture={() => setHolTip(null)}
          onPointerMove={(ev) => {
            if (ev.buttons) return; // not while dragging
            const tl = timelineRef.current;
            if (!tl) return;
            // Holiday names don't take the pointer (the group's bracket under them still grabs), so find one by position.
            let hit: Element | null = null;
            for (const el of tl.querySelectorAll(".gd-hol-tag")) {
              const r = el.getBoundingClientRect();
              if (r.width && ev.clientX >= r.left - 2 && ev.clientX <= r.right + 2 && ev.clientY >= r.top - 2 && ev.clientY <= r.bottom + 2) { hit = el; break; }
            }
            if (hit === holTipOn.current) return;
            holTipOn.current = hit;
            const span = hit?.querySelector("span");
            if (!hit || (span && span.scrollWidth <= span.clientWidth)) return; // shown in full already
            const r = hit.getBoundingClientRect(), t = tl.getBoundingClientRect();
            const y = r.top - t.top;
            setHolTip({ n: Date.now(), name: (hit as HTMLElement).title, x: r.left + r.width / 2 - t.left, y: y < 26 ? r.bottom - t.top : y, below: y < 26 });
          }}
          onPointerLeave={() => (holTipOn.current = null)}
        >
          {scale[scale.length - 1].cells.map((c) => (
            <div
              key={c.start.getTime()}
              className={`gd-gridline${c.weekend ? " weekend" : ""}`}
              style={{ left: xOf(c.start), width: xOf(addDays(c.start, c.days)) - xOf(c.start), height: bodyH }} // stop at the last row
            />
          ))}
          {regionShading}
          {holidayTagEls}
          {ghostEls}
          {holTip && (
            <div key={holTip.n} className={`gd-hol-tip${holTip.below ? " below" : ""}`} style={{ left: holTip.x, top: holTip.y }} onAnimationEnd={() => setHolTip(null)}>
              {holTip.name}
            </div>
          )}
          {rows.map((r, i) => (
            <div key={r.task.id} className={`gd-row-bg${isSel(r.task.id) ? " selected" : ""}${matchSet.has(r.task.id) ? " found" : ""}`} style={{ top: i * ROW_H, height: ROW_H }} />
          ))}
          <div className="gd-today" style={{ left: xOf(today), width: xOf(addDays(today, 1)) - xOf(today), height: bodyH }} title="Today" />
          {draw && (() => {
            const lo = Math.min(draw.a, draw.b), hi = Math.max(draw.a, draw.b);
            const left = axis.xAt(lo), right = axis.xAt(hi + 1);
            const s = addDays(range.start, lo), e = addDays(range.start, hi);
            return (
              <div className="gd-draw" style={{ left, width: right - left, top: rows.length * ROW_H + (ROW_H - 1 - BAR_H) / 2, height: BAR_H }}>
                <span>{mmdd(s)}</span>
                {hi > lo && <span>{mmdd(e)}</span>}
              </div>
            );
          })()}
          {/* Dragging a bar's edge up against a holiday: a dotted box over the holiday in that row, named. */}
          {barDrag && barDrag.mode !== "move" && rowIndex.has(barDrag.id) &&
            edgeHolidays(project, barDrag.id, shownSpan(project, barDrag.id), barDrag.mode === "resize-r" ? 1 : -1).map((h) => {
              const left = xOf(h.start);
              const width = xOf(addDays(h.end, 1)) - left;
              // Too long for one line at 10px (~5.6px a character)? Smaller, two centred lines.
              const wrap = h.name.length * 5.6 + 10 > width;
              return (
                <div
                  key={h.start.getTime()}
                  className={`gd-hol-lane${wrap ? " wrap" : ""}`}
                  style={{ left, width, top: rowIndex.get(barDrag.id)! * ROW_H + 3, height: ROW_H - 7 }}
                >
                  <span>{h.name}</span>
                </div>
              );
            })}

          {rows.map(({ task: t, isSummary }) => {
            const b = barBox(project, t.id);
            if (!b) return null;
            const ms = !isSummary && t.duration === 0;
            return (
              <div
                key={t.id}
                data-bar-id={t.id}
                className={`gd-bar${isSummary ? " summary" : ""}${ms ? " milestone" : ""}${isSel(t.id) ? " selected" : ""}${linkDrag?.target === t.id ? " link-target" : ""}${crit?.critical.has(t.id) ? " critical" : ""}${ms && t.pinned ? ` pinned${pinOverrun(project, t.id) ? " overrun" : ""}` : ""}${barDrag?.id === t.id && barDrag.mode === "resize-l" && edgeHolidays(project, t.id, shownSpan(project, t.id), -1).length ? " name-yields" : ""}`}
                style={{ left: b.left, top: b.top, width: b.width, height: BAR_H, ...cssColor(t.id) }}
                data-tip-place="right"
                data-tip={[hoverDates && !(ms && t.pinned) ? spanNote(project, t.id, isSummary, ms, tlName(t.id)) : undefined, ms && t.pinned ? pinNote(project, t.id) : undefined, crit && !isSummary ? slackNote(crit.slack.get(t.id)) : undefined].filter(Boolean).join(" · ") || undefined}
                onPointerDown={(ev) => onBarPointerDown(ev, t.id, "move")}
                onDoubleClick={() => startEdit(t.id, "name")}
                onPointerEnter={() => setHoverBar(t.id)}
                onPointerLeave={() => setHoverBar((h) => (h === t.id ? null : h))}
              >
                {isSummary && <Bracket width={b.width} done={rollupProgress(project, t.id, progDrag)} id={t.id} />}
                {!isSummary && !ms && (() => {
                  const pct = (progDrag?.id === t.id ? progDrag.value : t.progress) * 100;
                  return (
                    <>
                      <span className={`gd-progress${pct >= 100 ? " full" : ""}`} style={{ width: `${pct}%` }} />
                      {(() => {
                        // Days off inside the bar: faded, over both the tint and the done part.
                        const s = shownSpan(project, t.id);
                        const out = [];
                        for (let d = s.start; d < s.end; d = addDays(d, 1)) {
                          if (inTaskRegion(project, t.id, () => isWorkday(d))) continue; // its region's days off
                          const x = xOf(d);
                          out.push(<span key={d.getTime()} className="gd-offday" style={{ left: x - b.left, width: xOf(addDays(d, 1)) - x }} />);
                        }
                        return out;
                      })()}
                      <span
                        className={`gd-progress-handle${progDrag?.id === t.id ? " dragging" : ""}`}
                        style={{ left: `${pct}%` }}
                        title="Drag to set progress"
                        onPointerDown={(ev) => onProgressDown(ev, t.id)}
                      >
                        <svg viewBox="0 0 12 9" aria-hidden="true">
                          <path d="M6 1 11 8H1z" />
                        </svg>
                      </span>
                      {progDrag?.id === t.id && (
                        <span className="gd-progress-tip" style={{ left: `${pct}%` }}>
                          {Math.round(pct)}%
                        </span>
                      )}
                    </>
                  );
                })()}
                {ms && <span className={`gd-diamond${isDone(project, t.id) ? " done" : ""}`} />}
                {(() => {
                  const done = isDone(project, t.id);
                  return (
                    // The name beside the bar, with a done checkbox to its left (shown on hover, or when ticked).
                    <span
                      className="gd-bar-text"
                      onPointerDown={(ev) => ev.stopPropagation()}
                      // An arrow coming in from the side: the name steps left, clear of its column.
                      style={(labelRoom.get(t.id) ?? 0) > 13 ? { marginRight: labelRoom.get(t.id)! + 6 } : undefined}
                    >
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={done}
                        className={`gd-check${done ? " on" : ""}`}
                        title={done ? "Done: click to restore its progress" : "Mark done (100%)"}
                        aria-label={done ? "Mark not done" : "Mark done"}
                        onDoubleClick={(ev) => ev.stopPropagation()}
                        onClick={() => {
                          const ids = groupFor(t.id) ?? [t.id];
                          act((d) => ids.forEach((i) => d.tasks[i] && setDone(d, i, !done)));
                          many(ids.length, done ? "Marked not done" : "Marked done");
                        }}
                      >
                        {done && (
                          <svg viewBox="0 0 12 12" aria-hidden="true">
                            <path d="M2.5 6.2 5 8.6l4.6-5" />
                          </svg>
                        )}
                      </button>
                      {/* A just-added task shows no name until it's typed (or Enter keeps the default). */}
                      <span className="gd-label">{editing?.id === t.id && editing.fresh && editing.mode === "name" ? "" : tlName(t.id)}</span>
                    </span>
                  );
                })()}
                {flash?.id === t.id && (() => {
                  // Over the full-colour done part: white; over the pale unfinished part: dark.
                  const done = (progDrag?.id === t.id ? progDrag.value : t.progress) * b.width;
                  const onDone = !isSummary && !ms && (flash.side === "start" ? done >= 44 : done >= b.width - 10);
                  return (
                  <span key={flash.key} className={`gd-flash ${flash.side}${onDone ? " on-done" : " on-tint"}`} onAnimationEnd={() => setFlash(null)}>
                    {flash.text}
                  </span>
                  );
                })()}
                {!isSummary && !ms && (
                  <>
                    <span className="gd-resize l" onPointerDown={(ev) => onBarPointerDown(ev, t.id, "resize-l")} />
                    <span className="gd-resize r" onPointerDown={(ev) => onBarPointerDown(ev, t.id, "resize-r")} />
                  </>
                )}
                {/* Just outside each end: hovering shows the link circle, dragging from anywhere here links.
                    Not on groups: they're a visual grouping and take no dependencies. */}
                {!isSummary && (
                  <>
                    <span className="gd-link-zone start" title="Drag to another task to link" onPointerDown={(ev) => onLinkHandleDown(ev, t.id, "start")}>
                      <span className="gd-link-handle" />
                    </span>
                    <span className="gd-link-zone end" title="Drag to another task to link" onPointerDown={(ev) => onLinkHandleDown(ev, t.id, "end")}>
                      <span className="gd-link-handle" />
                    </span>
                  </>
                )}
              </div>
            );
          })}

          <svg className={`gd-links${hoverHot ? " focus" : ""}`} width={timelineW} height={Math.max(bodyH, 1)}>
            {links.map((l) => {
              const route = routes.get(l.id);
              if (!route) return null;
              const { d, head } = route;
              return (
                <g
                  key={l.id}
                  className={`gd-link${hot.has(l.id) ? " hot" : ""}${endHover === l.id ? " ending" : ""}${crit?.criticalLinks.has(l.id) ? " critical" : ""}${linkEdit?.id === l.id ? " editing" : ""}`}
                  data-link-id={l.id}
                  onPointerDown={(ev) => ev.stopPropagation() /* not the start of dragging the view */}
                  onClick={(ev) => setLinkEdit({ id: l.id, x: ev.clientX, y: ev.clientY })}
                  // lit up: the full (done) colour of the gating task's bar
                  style={hot.has(l.id) ? ({ ["--hc" as string]: colorVar(colors.get(l.source) ?? "blue") } as React.CSSProperties) : undefined}
                >
                  <path d={d} className="gd-link-hit"><title>{`${project.tasks[l.source]?.text} → ${project.tasks[l.target]?.text}: click to edit`}</title></path>
                  <path d={d} className="gd-link-line" />
                  <polyline points={head} className="gd-link-head" />
                  {!!l.lag && <LagTag d={d} fromStart={l.type === SS || l.type === SF} lag={l.lag} />}
                </g>
              );
            })}
            {linkDrag && (
              // An inverted L (across, then down/up to the cursor), dashed until it's dropped.
              // From a start connector toward later dates it's an L instead (down first).
              <path
                className="gd-link-temp"
                d={
                  Math.abs(linkDrag.y - linkDrag.y0) < 2 || Math.abs(linkDrag.x - linkDrag.x0) < 2
                    ? `M${linkDrag.x0} ${linkDrag.y0}L${linkDrag.x} ${linkDrag.y}`
                    : linkDrag.side === "start" && linkDrag.x > linkDrag.x0
                      ? // From a start connector toward later dates, across would run under its own bar: go down/up first.
                        rounded([[linkDrag.x0, linkDrag.y0], [linkDrag.x0, linkDrag.y], [linkDrag.x, linkDrag.y]])
                      : rounded([[linkDrag.x0, linkDrag.y0], [linkDrag.x, linkDrag.y0], [linkDrag.x, linkDrag.y]])
                }
              />
            )}
          </svg>
          {/* Links run under the bars; where one passes behind a bar it doesn't connect to, that
              stretch shows on top as a faint dashed line, so it can't seem to come from that bar. */}
          {links.length > 0 && (
            <svg className="gd-links-over" width={timelineW} height={Math.max(bodyH, 1)} aria-hidden="true">
              <defs>
                <clipPath id="gd-bar-clip">
                  {rows.map((r) => {
                    if (r.isSummary || isMilestone(project, r.task.id)) return null; // brackets and diamonds are open
                    const b = barBox(project, r.task.id);
                    return b ? <rect key={r.task.id} x={b.left + 2} y={b.top + 2} width={Math.max(0, b.width - 4)} height={BAR_H - 4} /> : null;
                  })}
                </clipPath>
              </defs>
              <g clipPath="url(#gd-bar-clip)">
                {links.map((l) => {
                  const route = hot.has(l.id) ? undefined : routes.get(l.id);
                  return route ? <path key={l.id} d={route.d} /> : null;
                })}
              </g>
              {/* the selected / hovered task's links, whole, over the bars */}
              {links.map((l) => {
                const route = hot.has(l.id) ? routes.get(l.id) : undefined;
                return route ? (
                  <g key={l.id} className="hot" style={{ ["--hc" as string]: colorVar(colors.get(l.source) ?? "blue") } as React.CSSProperties}>
                    <path d={route.d} />
                    {endHover !== l.id && <polyline points={route.head} />}
                  </g>
                ) : null;
              })}
            </svg>
          )}
          {/* Each arrowhead's remove target, above the bars: an arrow that enters a bar from the
              side ends inside that bar's start connector, which would otherwise catch the pointer.
              Hovering turns the arrowhead into a red ✕; clicking removes the dependency. */}
          {links.length > 0 && (
            <svg className="gd-link-ends" width={timelineW} height={Math.max(bodyH, 1)}>
              {links.map((l) => {
                const tip = routes.get(l.id)?.tip;
                if (!tip) return null;
                // The ✕ sits just behind the arrow's point, over the arrowhead.
                const ox = tip.dir === "left" ? 6 : tip.dir === "right" ? -6 : 0;
                const oy = tip.dir === "down" ? -6 : tip.dir === "up" ? 6 : 0;
                const a = project.tasks[l.source]?.text, bName = project.tasks[l.target]?.text;
                return (
                  <g
                    key={l.id}
                    className="gd-link-end"
                    data-link-id={l.id}
                    transform={`translate(${tip.x + ox} ${tip.y + oy})`}
                    data-tip={`Remove dependency: ${a} → ${bName}`}
                    onPointerEnter={() => setEndHover(l.id)}
                    onPointerLeave={() => setEndHover((h) => (h === l.id ? null : h))}
                    onPointerDown={(ev) => ev.stopPropagation()}
                    onClick={() => {
                      setEndHover(null);
                      act((dd) => deleteLink(dd, l.id));
                      toast(`Dependency removed · ${/Mac|iPhone|iPad/.test(navigator.platform) ? "⌘Z" : "Ctrl+Z"} to undo`);
                    }}
                  >
                    {/* one lane across (fanned arrowheads sit a lane apart), longer along the arrow */}
                    {tip.dir === "left" || tip.dir === "right"
                      ? <rect x={-9} y={-LANE_GAP / 2} width={18} height={LANE_GAP} className="gd-link-end-hit" />
                      : <rect x={-LANE_GAP / 2} y={-9} width={LANE_GAP} height={18} className="gd-link-end-hit" />}
                    <path d="M-3.5 -3.5 3.5 3.5M3.5 -3.5 -3.5 3.5" className="gd-link-x" />
                  </g>
                );
              })}
            </svg>
          )}
        </div>
      </div>

      {linkEdit && project.links[linkEdit.id] && (() => {
        const l = project.links[linkEdit.id];
        return (
          <LinkEditor
            x={linkEdit.x}
            y={linkEdit.y}
            source={project.tasks[l.source]?.text || "Untitled"}
            target={project.tasks[l.target]?.text || "Untitled"}
            type={l.type}
            lag={l.lag ?? 0}
            onType={(type) => run((d) => updateLink(d, l.id, { type }))}
            onLag={(lag) => run((d) => updateLink(d, l.id, { lag }))}
            onRemove={() => {
              setLinkEdit(null);
              act((d) => deleteLink(d, l.id));
              toast(`Dependency removed · ${/Mac|iPhone|iPad/.test(navigator.platform) ? "⌘Z" : "Ctrl+Z"} to undo`);
            }}
            onClose={closeLinkEdit}
          />
        );
      })()}
      {rows.length === 0 && (
        <div className="gd-empty">
          Click <b>+</b> next to “Tasks” to add your first task, or paste a list (⌘V) from your notes or a spreadsheet.
        </div>
      )}
    </div>
    {picker && editing && (editing.mode === "start" || editing.mode === "end") && project.tasks[editing.id] && (
      <DatePicker
        value={editing.mode === "start" ? spanOf(project, editing.id).start : addDays(spanOf(project, editing.id).end, -1)}
        anchor={picker.anchor}
        onPick={pickDate}
        onClose={() => {
          setPicker(null);
          setFocusTick((n) => n + 1);
        }}
      />
    )}
    <div className="gd-toasts" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className="gd-toast">{t.text}</div>
      ))}
    </div>
    </div>
  );
}

/**
 * A super-task on the timeline: a downward bracket the width of its subtasks.
 * A bar along the top with a tapered leg at each end. Each leg flares outward:
 * its sharp tip sits exactly on the span's edge (the start or end date), and
 * both its sides slope back in to meet the bar, where the corners are rounded
 * inside and out.
 */
/** A group bracket's outline (width `width`, 15px tall): sharp tips on the start and end dates, tapering ends. */
export function bracketPath(width: number): { d: string; w: number; h: number } {
  const h = BRACKET_H, w = Math.max(width, 24), t = Math.round(h / 3); // thickness scales with the row density
  // Each end is one smooth curve on each side: the outer sweeps from the bar's top down to the tip,
  // the inner starts further in and meets it there, so the thickness tapers steadily to a point.
  const L = Math.min(12, w / 2 - 1); // where the outer curve leaves the bar's top
  const Li = Math.min(15, w / 2); // where the inner curve leaves the bar's underside
  const d = [
    `M 0 ${h}`, // left tip (sharp), on the start date
    `C 0.6 ${h * 0.45} ${L * 0.3} 0 ${L} 0`, // outer left
    `H ${w - L}`,
    `C ${w - L * 0.3} 0 ${w - 0.6} ${h * 0.45} ${w} ${h}`, // outer right, down to the right tip (on the end date)
    `C ${w - 2.2} ${h * 0.55} ${w - Li * 0.45} ${t} ${w - Li} ${t}`, // inner right
    `H ${Li}`,
    `C ${Li * 0.45} ${t} 2.2 ${h * 0.55} 0 ${h}`, // inner left, back to the left tip
    "Z",
  ].join(" ");
  return { d, w, h };
}

function Bracket({ width, done = 0, id = "" }: { width: number; done?: number; id?: string }) {
  const { d, w, h } = bracketPath(width);
  return (
    <svg className="gd-bracket" width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
      <clipPath id={`bk-${id}`}>
        <path d={d} />
      </clipPath>
      <path d={d} />
      {done > 0 && <rect className="done" x="0" y="0" width={w * done} height={h} clipPath={`url(#bk-${id})`} />}
    </svg>
  );
}

/** Corner radius of link elbows: the same as the bars' (--bar-radius in chart.css). */
const LINK_RADIUS = 6;

/** SVG path through axis-aligned points, with each corner rounded (radius shrinks to fit short legs). */
function rounded(pts: [number, number][], r = LINK_RADIUS): string {
  let d = `M ${pts[0][0]} ${pts[0][1]}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [px, py] = pts[i - 1], [x, y] = pts[i], [nx, ny] = pts[i + 1];
    const k = Math.min(r, Math.hypot(x - px, y - py) / 2, Math.hypot(nx - x, ny - y) / 2);
    const ax = x - Math.sign(x - px) * k, ay = y - Math.sign(y - py) * k;
    const bx = x + Math.sign(nx - x) * k, by = y + Math.sign(ny - y) * k;
    d += ` L ${ax} ${ay} Q ${x} ${y} ${bx} ${by}`;
  }
  const [lx, ly] = pts[pts.length - 1];
  return `${d} L ${lx} ${ly}`;
}

export type Box = { left: number; right: number; top: number; bottom: number; mid: number; width: number };

/**
 * Link geometry. FS is the "┐": out of the predecessor's end, then down (or
 * up) onto the successor just inside its left edge. Other types use simple
 * elbows into the relevant end.
 */
/** Space between the vertical lanes of arrows dropping onto the same bar. */
/**
 * The even spacing between neighbouring links, everywhere (fanned arrows, lines passing beside
 * them, channels): set with the density. A little wider than an arrowhead, so a line passing an
 * arrowhead still shows a gap.
 */
let LANE_GAP = 8; // an arrowhead is ~7.7px wide (2 × HEAD_A + the stroke): side by side, neighbours almost touch

/** Finish-to-start arrivals that land on a bar's top; any more come in from its side. */
const MAX_TOP = 3;

/**
 * Where each vertical-dropping link (finish-to-start, or anything into a milestone) comes down
 * onto its target. Top first: up to MAX_TOP land on a bar's top, side by side, a lane apart, ordered
 * so none cross: the source nearest the target takes the leftmost lane, and each source further up
 * (or down) the next lane to the right, so its vertical passes to the right of where the nearer
 * lines end. A 4th or later arrival comes in from the bar's side instead (`side`), if it has room for
 * the bend before the bar's start; those are taken from the nearest rows, whose bend stays in the
 * rows just above the bar, clear of the top arrivals' lines. Counting arrivals rather than measuring
 * pixels keeps the choice the same at every zoom (only an overflow link can change, once, from top to
 * side as room for its bend appears). Into a milestone, all of them fan around its point.
 */
function dropLanes(
  links: { id: string; source: Id; target: Id; type: LinkType }[],
  box: (id: Id) => Box | null,
  milestone: (id: Id) => boolean,
): { lanes: Map<string, number>; side: Set<string> } {
  const groups = new Map<string, { id: string; dist: number; room: number }[]>();
  for (const l of links) {
    const ms = milestone(l.target);
    if (l.type !== FS && !ms) continue;
    const s = box(l.source), t = box(l.target);
    if (!s || !t) continue;
    const down = t.top >= s.top;
    const key = `${l.target}|${down ? "d" : "u"}`;
    if (!groups.has(key)) groups.set(key, []);
    const x1 = l.type === SS || l.type === SF ? s.left : s.right;
    groups.get(key)!.push({ id: l.id, dist: Math.abs(t.mid - s.mid), room: t.left - x1 });
  }
  const lanes = new Map<string, number>(), side = new Set<string>();
  for (const [key, g] of groups) {
    const t = box(key.split("|")[0])!;
    g.sort((a, b) => a.dist - b.dist); // nearest first = leftmost
    if (milestone(key.split("|")[0])) {
      const gap = Math.min(7, (t.width * 0.7) / Math.max(1, g.length - 1));
      g.forEach((x, k) => lanes.set(x.id, t.left + t.width / 2 + (k - (g.length - 1) / 2) * gap));
      continue;
    }
    // Overflow to the side: the nearest rows first, those with room for the bend.
    let extra = Math.max(0, g.length - MAX_TOP);
    for (const x of g) {
      if (!extra) break;
      if (x.room >= SIDE_RUN) {
        side.add(x.id);
        extra--;
      }
    }
    // The rest on top, a lane apart, never squeezed. On a bar too short for them all (a zoomed-out
    // view), the lanes that fit go to the furthest rows, and the nearest get none (NaN): they come in
    // from the side if they can (see routeLinks), so no line crosses another on its way down.
    const first = t.left + Math.min(DROP_INSET, t.width / 2);
    const top = g.filter((x) => !side.has(x.id));
    const fit = Math.max(1, Math.min(top.length, Math.floor((t.right - 4 - first) / LANE_GAP) + 1));
    top.forEach((x, k) => {
      const lane = k - (top.length - fit); // the nearest (top.length - fit) go without
      lanes.set(x.id, lane >= 0 ? first + lane * LANE_GAP : NaN);
    });
  }
  return { lanes, side };
}

/**
 * Link weights, set with the density (setDensity): the line (and arrowhead stroke), the dashed
 * stretch behind bars, and the arrowhead's half-width and length (as .gd-link-head in chart.css).
 * The selected / hovered task's links stay 2px in both, so they still stand out.
 */
export let LINK_W = 2, LINK_BEHIND_W = 1.5;
let HEAD_A = 3, HEAD_B = 5, HEAD_W = 2;
/**
 * How far a mitred (sharp) chevron's outer point sticks out past its vertex.
 * The vertex is pulled back by this much, so the point just touches the bar.
 */
let HEAD_MITER = HEAD_W / 2 / Math.sin(Math.atan(HEAD_A / HEAD_B));

/** Open (line-drawn) arrowhead, sharp, with its very point at (x, y), pointing `dir`. */
function chevron(x: number, y: number, dir: "down" | "up" | "left" | "right"): string {
  const a = HEAD_A, b = HEAD_B, m = HEAD_MITER;
  if (dir === "down") return `${x - a},${y - m - b} ${x},${y - m} ${x + a},${y - m - b}`;
  if (dir === "up") return `${x - a},${y + m + b} ${x},${y + m} ${x + a},${y + m + b}`;
  if (dir === "right") return `${x - m - b},${y - a} ${x - m},${y} ${x - m - b},${y + a}`;
  return `${x + m + b},${y - a} ${x + m},${y} ${x + m + b},${y + a}`;
}

type Tip = { x: number; y: number; dir: "down" | "up" | "left" | "right" };
/**
 * While dragging (a bar or a new link), scroll the timeline when the pointer is within EDGE px
 * of its visible edge or past it: faster the deeper in, by time (not per frame), so it's the
 * same speed at any frame rate. Returns whether it scrolled. `vertical`: up/down too.
 */
const EDGE = 40;
function edgeScroll(el: HTMLElement, at: { clientX: number; clientY: number }, dt: number, headerH: number, listW: number, vertical: boolean): boolean {
  const r = el.getBoundingClientRect();
  const top = r.top + headerH, left = r.left + listW;
  // 0.25 px/ms at the edge zone's inner side, up to 1.4 px/ms at the edge and beyond
  const speed = (depth: number) => (0.25 + 1.15 * Math.min(1, Math.max(0, depth))) * dt;
  const vx = at.clientX < left + EDGE ? -speed((left + EDGE - at.clientX) / EDGE) : at.clientX > r.right - EDGE ? speed((at.clientX - (r.right - EDGE)) / EDGE) : 0;
  const vy = !vertical ? 0 : at.clientY < top + EDGE ? -speed((top + EDGE - at.clientY) / EDGE) : at.clientY > r.bottom - EDGE ? speed((at.clientY - (r.bottom - EDGE)) / EDGE) : 0;
  if (!vx && !vy) return false;
  const sl = el.scrollLeft, st = el.scrollTop;
  el.scrollLeft += vx;
  el.scrollTop += vy;
  return el.scrollLeft !== sl || el.scrollTop !== st;
}

/**
 * "Dates on hover" (off by default): a bar's dates and length ("Dec 3 – Dec 9 · 5 working days";
 * a milestone just its date); a group's bracket: "Assembly (CN): 36 working days, Dec 18 – Feb 11".
 */
function spanNote(p: Project, id: Id, isSummary: boolean, ms: boolean, name: string): string {
  const s = spanOf(p, id), last = addDays(s.end, -1);
  if (ms) return formatDate(last);
  const n = inTaskRegion(p, id, () => workdaysBetween(s.start, s.end));
  const days = `${n} working day${n === 1 ? "" : "s"}`;
  return isSummary ? `${name}: ${days}, ${formatDate(s.start)} – ${formatDate(last)}` : `${formatDate(s.start)} – ${formatDate(last)} · ${days}`;
}

/** Baseline shadows lean left by this angle (their top edge left of their bottom edge; see .gd-ghost). */
export const GHOST_SKEW = 20; // degrees
/**
 * A milestone's baseline shadow: its diamond (centred on `cx`, bottom point at `bottom`, before
 * the drop), a little smaller (MS_GHOST_SCALE), flattened to MS_GHOST_H and leaning left about that
 * bottom point. Shared with the export.
 */
const MS_GHOST_SCALE = 0.9; // a little smaller than the diamond
/** A milestone's shadow sits this much higher than a bar's (its outline would otherwise touch the row's lower edge). */
export const MS_GHOST_RAISE = 1;
/** The shadow's outline width: open, just the outline; filled, the same outline filled in, so both are the same size and place. */
export const MS_GHOST_STROKE = 2.5;
export function milestoneShadow(cx: number, bottom: number): [number, number][] {
  const lean = Math.tan((GHOST_SKEW * Math.PI) / 180), h = MS_HALF * MS_GHOST_SCALE, hh = h * MS_GHOST_H, b = bottom;
  return [[cx, b - 2 * hh], [cx + h, b - hh], [cx, b], [cx - h, b - hh]].map(([x, y]) => [x - (b - y) * lean, y] as [number, number]);
}
/** …and are this share of the bar's height, sitting on its bottom edge. */
export const GHOST_H = 0.75;
/** A milestone's shadow is flattened to this share of its diamond. */
const MS_GHOST_H = 0.65;
/** …dropped below the bar, to half a pixel short of the row's lower edge. */
export const ghostDrop = () => (ROW_H - 1 - BAR_H) / 2 - 0.5;

/** Fit to screen: room left of the plan's first bar for its name, and a little on the right. */
const FIT_LEFT = 150, FIT_RIGHT = 40;

/** A pinned milestone's hover note: its date, and any overrun. */
function pinNote(p: Project, id: Id): string {
  const over = pinOverrun(p, id);
  return `Pinned to ${formatDate(p.tasks[id].start)}${over ? `; the work before it runs ${over} working day${over === 1 ? "" : "s"} past it` : ""}`;
}

/** A bar's hover note while the critical path shows. */
const slackNote = (s: number | undefined) =>
  s === undefined || !Number.isFinite(s) ? undefined : s === 0 ? "Critical: a day late here delays the end" : `${s} working day${s === 1 ? "" : "s"} of slack`;

/** A link's drawn route: the line, its arrowhead, and the arrow's point (for the remove ✕). */
type Route = { d: string; head: string; tip: Tip };
/** Clearance kept between two links' vertical runs (just under a lane). */
let CHANNEL_GAP = LANE_GAP - 0.5;
/** A side entry's horizontal run into the target, at least, where there's room. */
let SIDE_RUN = 4 * LANE_GAP;

/**
 * Routes every link so each one reads unambiguously: where it starts, where it ends, and
 * which task it gates. The rules:
 *
 * Nothing in between decides a path: lines pass behind other bars (dashed there, .gd-links-over)
 *   and across names (whose halo breaks the line around their letters).
 * Finish-to-start (and anything into a milestone): top first, decided by counting, not by
 *   pixels, so zooming changes the lengths of the lines, not their shape:
 *   - onto the target's top just inside its start, up to MAX_TOP of them side by side (rising onto
 *     its bottom when the target is above)
 *   - more than that: the nearest rows' links come in from the side instead, when they have room
 *     for the bend (SIDE_RUN), down a column two lanes before the start, then into its left end;
 *     several fan apart vertically
 *   Lines pass behind other bars (that stretch dashed, .gd-links-over) and across names (the
 *   name's halo breaks the line around its letters); they don't hunt for open space.
 * Start-to-start, finish-to-finish, start-to-finish: also by position only: out of the source's
 *   start or end, down a column just past both ends (before both starts, after both ends, or between
 *   the target's end and the source's start), into the target's start or end; arrows into one end fan
 *   and nest with any others there. Start-to-finish into a target reaching past the source's start
 *   goes down to the row line, across past the target's end, and down into it.
 * No shared columns: two links' vertical runs that overlap may not be closer than
 *   CHANNEL_GAP, even when they leave the same task: two arrows sharing a column hide the
 *   shorter one inside the longer (each must read on its own).
 *   Shorter links are routed first, so they keep their natural spots and long ones move.
 *
 * `labelRoom`: targets entered from the side, and how far left of their start the column
 * is, so their name can step aside for the arrow.
 */
export function routeLinks(
  links: { id: string; source: Id; target: Id; type: LinkType }[],
  box: (id: Id) => Box | null,
  milestone: (id: Id) => boolean,
): { routes: Map<string, Route>; labelRoom: Map<Id, number> } {
  const { lanes, side: sideIn } = dropLanes(links, box, milestone);
  const routes = new Map<string, Route>();
  const labelRoom = new Map<Id, number>();
  const runs: { x: number; lo: number; hi: number; source: Id }[] = [];
  // Arrows entering a bar's end from beside it, by target and end ("id|L": its start, pointing
  // right; "id|R": its end, pointing left). Drawn last, fanned, so they don't land on each other.
  type SideIn = { id: string; x1: number; y1: number; x: number; entry: number; mid: number; dir: 1 | -1 };
  const sides = new Map<string, SideIn[]>();
  const addSide = (key: string, e: SideIn) => sides.set(key, [...(sides.get(key) ?? []), e]);
  const todo = links
    .map((l) => ({ l, s: box(l.source), t: box(l.target) }))
    .filter((x): x is { l: (typeof links)[number]; s: Box; t: Box } => !!x.s && !!x.t)
    .sort((a, b) => Math.abs(a.t.mid - a.s.mid) - Math.abs(b.t.mid - b.s.mid));

  for (const { l, s, t } of todo) {
    const clearOfLinks = (x: number, y0: number, y1: number, gap = CHANNEL_GAP) => {
      const lo = Math.min(y0, y1), hi = Math.max(y0, y1);
      return !runs.some((r) => Math.abs(r.x - x) < gap && r.hi > lo && r.lo < hi);
    };
    const take = (x: number, y0: number, y1: number, route: Route) => {
      runs.push({ x, lo: Math.min(y0, y1), hi: Math.max(y0, y1), source: l.source });
      routes.set(l.id, route);
    };
    const ms = milestone(l.target);
    const down = t.top >= s.top;

    if (l.type === FS || ms) {
      const x1 = l.type === SS || l.type === SF ? s.left : s.right, y1 = s.mid;
      const centre = t.left + t.width / 2;
      const top = (xd: number): Route => {
        // A diamond's edge drops away from its point, so an off-centre lane lands lower on it.
        const edge = ms ? Math.abs(xd - centre) : 0;
        const tip = down ? t.top + edge : t.bottom - edge;
        const end = down ? tip - HEAD_MITER - 1 : tip + HEAD_MITER + 1; // the line stops inside the chevron's point
        return { d: rounded([[x1, y1], [xd, y1], [xd, end]]), head: chevron(xd, tip, down ? "down" : "up"), tip: { x: xd, y: tip, dir: down ? "down" : "up" } };
      };
      const tipY = (xd: number) => (down ? t.top : t.bottom) + (ms ? (down ? 1 : -1) * Math.abs(xd - centre) : 0);
      const entry = ms ? centre - MS_HALF : t.left;
      // A spot near `start`, a lane at a time (in `order`), within [min, max], whose vertical run
      // keeps a lane from other links' runs; else `none` (by default `start` itself).
      const free = (start: number, y0: number, y2: number, min: number, max: number, order: number[], none = start) => {
        for (const k of order) {
          const x = start + k * LANE_GAP;
          if (x < min - 0.01 || x > max + 0.01) continue;
          if (clearOfLinks(x, y0, y2)) return x;
        }
        return none;
      };
      // Onto the target's top near its start (its lane among those landing there); or, for an
      // arrival past the first MAX_TOP (see dropLanes), in from its side: down a column just before
      // its start, then into its left end. Never decided by what lies in between: lines pass
      // behind other bars (dashed there) and across names (which break around them). If every
      // column in the gap before it is taken, a side arrival drops onto the top instead, when a spot
      // there is clear; failing both, it shares the side column, so lines only ever join on the way
      // into the same bar.
      const lane = lanes.get(l.id);
      // In from the side: an overflow arrival, or one the bar's top has no lane for (too short).
      const sideOK = !ms && (sideIn.has(l.id) || (lane !== undefined && Number.isNaN(lane) && entry - x1 >= SIDE_RUN));
      const sideStart = entry - 2 * LANE_GAP;
      const x0 = lane !== undefined && !Number.isNaN(lane) ? lane : ms ? centre : t.left + Math.min(DROP_INSET, t.width / 2);
      const lo = ms ? t.left + 1 : t.left + 2, hi = ms ? t.right - 1 : Math.max(lo, t.right - 4);
      const topOrder = [0, 1, 2, 3, 4, 5, 6, -1];
      let col = sideOK ? free(sideStart, y1, t.mid, x1 + 6, sideStart, [0, -1, -2, -3, -4, -5, -6], NaN) : NaN;
      if (sideOK && Number.isNaN(col) && Number.isNaN(free(x0, y1, tipY(x0), lo, hi, topOrder, NaN))) col = sides.get(`${l.target}|L`)?.[0]?.x ?? sideStart;
      // And the other way: a top arrival with no clear spot on the top (a bar too short for another
      // arrowhead, or every spot there taken by other lines) comes in from the side, when it has
      // room for the bend and a clear column there; failing that, it squeezes onto the top.
      if (!sideOK && !ms && entry - x1 >= SIDE_RUN && Number.isNaN(free(x0, y1, tipY(x0), lo, hi, topOrder, NaN)))
        col = free(sideStart, y1, t.mid, x1 + 6, sideStart, [0, -1, -2, -3, -4, -5, -6], NaN);
      if (!Number.isNaN(col)) {
        take(col, y1, t.mid, { d: "", head: "", tip: { x: entry, y: t.mid, dir: "right" } }); // drawn below, fanned
        addSide(`${l.target}|L`, { id: l.id, x1, y1, x: col, entry, mid: t.mid, dir: 1 });
        labelRoom.set(l.target, Math.max(labelRoom.get(l.target) ?? 0, entry - col));
        continue;
      }
      const xd = free(x0, y1, tipY(x0), lo, hi, topOrder);
      take(xd, y1, tipY(xd), top(xd));
      continue;
    }

    // Start-to-start, finish-to-finish, start-to-finish: by position only, like finish-to-start.
    // Out of the source's start (SS, SF) or end (FF), down a column beside the bars, and into the
    // target's start (SS, pointing right) or end (FF, SF, pointing left). The column sits OUT past
    // both ends: before both starts (SS), after both ends (FF), or between the target's end and the
    // source's start (SF), nearest the target. Lines pass behind bars (dashed); a column only steps
    // a lane over (outward) to keep clear of other links' columns.
    const exitL = l.type === SS || l.type === SF; // leaves the source's start
    const intoL = l.type === SS; // enters the target's start
    const x1 = exitL ? s.left : s.right, y1 = s.mid;
    const entry = intoL ? t.left : t.right;
    const OUT = 2 * LANE_GAP;
    let lo = -Infinity, hi = Infinity;
    if (exitL) hi = Math.min(hi, x1 - OUT); else lo = Math.max(lo, x1 + OUT);
    if (intoL) hi = Math.min(hi, entry - OUT); else lo = Math.max(lo, entry + OUT);
    if (lo <= hi) {
      const c0 = intoL ? hi : lo; // nearest the target
      const step = intoL ? -1 : 1; // outward (SF: toward its source, within the gap)
      let col = c0;
      for (let k = 0; k <= 6; k++) {
        const x = c0 + step * k * LANE_GAP;
        if (x < lo - 0.01 || x > hi + 0.01) break;
        if (clearOfLinks(x, y1, t.mid)) { col = x; break; }
      }
      take(col, y1, t.mid, { d: "", head: "", tip: { x: entry, y: t.mid, dir: intoL ? "right" : "left" } }); // drawn below, fanned
      addSide(`${l.target}|${intoL ? "L" : "R"}`, { id: l.id, x1, y1, x: col, entry, mid: t.mid, dir: intoL ? 1 : -1 });
      if (intoL) labelRoom.set(l.target, Math.max(labelRoom.get(l.target) ?? 0, entry - col));
      continue;
    }
    // Start-to-finish where the target reaches past the source's start: out of the start, down to the
    // line between the source's row and the next, across past the target's end, and down into it.
    const c1 = x1 - OUT, c2 = entry + OUT;
    const yb = down ? s.mid + ROW_H / 2 - 0.5 : s.mid - ROW_H / 2 + 0.5;
    runs.push({ x: c1, lo: Math.min(y1, yb), hi: Math.max(y1, yb), source: l.source });
    take(c2, yb, t.mid, {
      d: rounded([[x1, y1], [c1, y1], [c1, yb], [c2, yb], [c2, t.mid], [entry + HEAD_MITER + 1, t.mid]]),
      head: chevron(entry, t.mid, "left"),
      tip: { x: entry, y: t.mid, dir: "left" },
    });
  }
  // Arrows into one end of a bar fan apart vertically, a lane each, each with its own arrowhead,
  // and nest so the lines don't cross: from above, the column nearest the target turns in highest;
  // from below, lowest; links from above take the upper lanes.
  for (const into of sides.values()) {
    const near = (e: SideIn) => e.dir * e.x; // larger: nearer the target's end
    // Columns first: among the links from above, the one from the highest row takes the column
    // furthest along the way the lines run from their sources (so it passes beyond where the lower
    // rows' lines turn down); the mirror for links from below. Only when they all run the same way,
    // and each column still lies on the right side of its own source and of the target's end.
    for (const fromAbove of [true, false]) {
      const g = into.filter((e) => (e.y1 < e.mid) === fromAbove);
      if (g.length < 2) continue;
      const run = Math.sign(g[0].x - g[0].x1);
      if (!run || g.some((e) => Math.sign(e.x - e.x1) !== run)) continue;
      const cols = g.map((e) => e.x).sort((a, b) => run * (b - a)); // furthest along first
      const order = [...g].sort((a, b) => (fromAbove ? a.y1 - b.y1 : b.y1 - a.y1)); // furthest row first
      const fits = order.every((e, k) => run * (cols[k] - e.x1) >= 6 && e.dir * (e.entry - cols[k]) >= 6);
      if (fits) order.forEach((e, k) => (e.x = cols[k]));
    }
    into.sort((a, b) => (a.y1 < a.mid) === (b.y1 < b.mid) ? (a.y1 < a.mid ? near(b) - near(a) : near(a) - near(b)) : a.y1 - b.y1);
    into.forEach((e, k) => {
      const y = e.mid + (k - (into.length - 1) / 2) * Math.min(LANE_GAP, (BAR_H - 4) / Math.max(1, into.length - 1)); // within the bar's height
      routes.set(e.id, {
        d: rounded([[e.x1, e.y1], [e.x, e.y1], [e.x, y], [e.entry - e.dir * (HEAD_MITER + 1), y]]),
        head: chevron(e.entry, y, e.dir > 0 ? "right" : "left"),
        tip: { x: e.entry, y, dir: e.dir > 0 ? "right" : "left" },
      });
    });
  }
  return { routes, labelRoom };
}

