import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ProjectStore } from "../data";
import { durationDays, parseDate, parseEntry, parseLength } from "../entry/parseEntry";
import { nextWorkday, prevWorkday, workdaysBetween, workdaysThrough } from "../model/calendar";
import { confirmDialog } from "../confirm";
import {
  addDays,
  daysBetween,
  descendantsOf,
  edit,
  hasChildren as hasKids,
  isAncestor,
  isMilestone,
  spanOf,
  startOfDay,
  visibleRows,
  FF,
  FS,
  SF,
  SS,
  type Draft,
  type Id,
  type LinkType,
  type Project,
} from "../model/project";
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
  setMilestone,
  moveDates,
  outdent,
  resize,
  setOpen,
  setOwner,
  type OpResult,
} from "../model/ops";
import { earliestStart, relax } from "../model/schedule";
import { useProject } from "./useProject";
import { pxPerDay, scaleRows, timeRange, type ZoomLevel } from "./scale";
import { Icon } from "./icons";
import { DatePicker } from "./DatePicker";
import "./chart.css";

export type { ZoomLevel } from "./scale";

/** What the toolbar can do to the chart. */
export interface ChartApi {
  indent(): void;
  outdent(): void;
  undo(): void;
  redo(): void;
}

interface Props {
  store: ProjectStore;
  projectId: string;
  zoomLevel: ZoomLevel;
  zoomValue: number;
  /** Working days (index = getDay()); changing it re-settles every task's dates. */
  workWeek: readonly boolean[];
  /** Pinch (trackpad) or Ctrl+wheel on the timeline: zoom by this factor (>1 = in). */
  onPinch?: (factor: number) => void;
  onError: (e: unknown) => void;
  onReady?: (api: ChartApi | null) => void;
  /** Called whenever Undo / Redo become (un)available, for the toolbar buttons. */
  onHistory?: (h: { canUndo: boolean; canRedo: boolean }) => void;
}

const ROW_H = 30;
const BAR_H = 22;
const HEADER_H = 50;
const NAME_W = 300; // default name column (with its ⋯ menu); optional columns add to the tasklist's width
const MIN_COL_W = 48;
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
const DROP_INSET = 12; // where a ┐ link lands on the successor
const ARROW = 7;

/**
 * Apply a bar drag of `b.delta` calendar days. Moves snap the start to a
 * working day; edge drags set the start / last day and recount the working days.
 */
function applyDrag(d: Draft, b: { id: Id; mode: "move" | "resize-l" | "resize-r"; delta: number }): OpResult {
  const s = spanOf(d.project, b.id);
  const last = addDays(s.end, -1);
  if (b.mode === "move") return moveDates(d, b.id, addDays(s.start, b.delta));
  if (b.mode === "resize-r") {
    const to = addDays(last, b.delta);
    return resize(d, b.id, s.start, workdaysThrough(s.start, to < s.start ? s.start : to));
  }
  const from = nextWorkday(addDays(s.start, b.delta));
  const start = from > last ? prevWorkday(last) : from;
  return resize(d, b.id, start, workdaysThrough(start, last));
}
const dragPreview = (p: Project, b: Parameters<typeof applyDrag>[1]) => edit(p, (d) => void applyDrag(d, b)).project;

/** Optional tasklist columns, after the name. None are shown by default. */
export type ColumnId = "start" | "duration" | "end" | "owner";
const COLUMNS: { id: ColumnId; label: string; width: number }[] = [
  { id: "start", label: "Start", width: 76 },
  { id: "duration", label: "Duration", width: 64 },
  { id: "end", label: "End", width: 76 },
  { id: "owner", label: "Owner", width: 96 },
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
const MONTH_ABBR = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "Dec 1" this year, "Dec 1, 2027" otherwise. */
const shortDate = (d: Date) =>
  `${MONTH_ABBR[d.getMonth()]} ${d.getDate()}${d.getFullYear() === new Date().getFullYear() ? "" : `, ${d.getFullYear()}`}`;
const fullDate = (d: Date) => `${MONTH_ABBR[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;

type EditMode = "name" | ColumnId;
type Editing = { id: Id; mode: EditMode; fresh: boolean; chainPrev: Id | null; caret: "start" | "all" | number };
type BarDrag = { id: Id; mode: "move" | "resize-l" | "resize-r"; x0: number; delta: number; active: boolean };
type LinkDrag = { source: Id; side: "start" | "end"; x0: number; y0: number; x: number; y: number };
type RowDrag = { id: Id; y0: number; gap: number; active: boolean };

/**
 * Our own Gantt: tasklist (left) and timeline (right) in one scroll area with
 * a sticky header and a sticky tasklist. All rules live in src/model; this
 * component only renders the project and turns gestures into model ops.
 */
export function Chart({ store, projectId, zoomLevel, zoomValue, workWeek, onPinch, onError, onReady, onHistory }: Props) {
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
  const weekKey = workWeek.join();
  const lastWeek = useRef(weekKey);
  useEffect(() => {
    if (lastWeek.current === weekKey || !project) return;
    lastWeek.current = weekKey;
    act((d) => relax(d, Object.keys(d.tasks)), { history: false });
  }, [weekKey, project, act]);

  const [selected, setSelected] = useState<Id | null>(null);
  const [columns, setColumns] = useState<ColumnId[]>(loadColumns);
  const [columnMenu, setColumnMenu] = useState(false);
  const shownColumns = COLUMNS.filter((c) => columns.includes(c.id));
  const [widths, setWidths] = useState<ColWidths>(loadWidths);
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
  const rows = useMemo(() => (project ? visibleRows(project) : []), [project]);
  const rowIndex = useMemo(() => new Map(rows.map((r, i) => [r.task.id, i])), [rows]);
  const range = useMemo(
    () => timeRange(project ? Object.keys(project.tasks).map((id) => spanOf(project, id)) : [], zoomLevel),
    [project, zoomLevel, workWeek], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const ppd = pxPerDay(zoomLevel, zoomValue);
  const xOf = useCallback((d: Date) => daysBetween(range.start, d) * ppd, [range.start, ppd]);
  const scale = useMemo(() => scaleRows(range, zoomLevel), [range, zoomLevel, workWeek]); // eslint-disable-line react-hooks/exhaustive-deps
  const timelineW = Math.ceil(range.days * ppd);
  const bodyH = rows.length * ROW_H;

  /**
   * During a drag, the project as it would be if dropped now: the real
   * move/resize run on a scratch copy, so the preview snaps to working days
   * and shows dependents moving too, exactly as the drop will.
   */
  const preview = useMemo(
    () => (project && barDrag?.active && barDrag.delta ? dragPreview(project, barDrag) : project),
    [project, barDrag],
  );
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
      const top = i * ROW_H + (ROW_H - BAR_H) / 2;
      if (isMilestone(preview && preview.tasks[id] ? preview : p, id)) {
        // A diamond centred on the end of its day.
        const left = xOf(s.end) - BAR_H / 2;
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
  const apiRef = useRef<ChartApi>({ indent: () => {}, outdent: () => {}, undo: () => {}, redo: () => {} });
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
    if (import.meta.env.DEV) (window as any).__chart = { project: () => proj.current(), rows: () => visibleRows(proj.current()!) };
  }, [proj]);

  // ---- inline entry ------------------------------------------------------------------
  const startEdit = useCallback(
    (id: Id, mode: EditMode, opts: { fresh?: boolean; chainPrev?: Id | null } = {}) => {
      const p = proj.current();
      const t = p?.tasks[id];
      if (!p || !t) return;
      const span = spanOf(p, id);
      const value =
        mode === "owner" ? (t.owner ?? "")
        : mode === "start" ? fullDate(span.start)
        : mode === "end" ? fullDate(addDays(span.end, -1))
        : mode === "duration" ? String(t.duration === 0 && !hasKids(p, id) ? 0 : workdaysBetween(span.start, span.end))
        : t.text === DEFAULT_TASK_NAME ? "" : t.text;
      setDraft(value);
      setInvalid(null);
      setSelected(id);
      setEditing({ id, mode, fresh: !!opts.fresh, chainPrev: opts.chainPrev ?? null, caret: value ? "all" : "start" });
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
      const date = parseDate(text);
      if (!date) return `Can't read date "${text.trim()}"`;
      if (mode === "end" && date < spanOf(p, id).start) return "End date is before the task's start date";
      return null;
    },
    [proj],
  );
  const applyCell = useCallback(
    (mode: ColumnId, id: Id, text: string) => {
      if (!text.trim()) return;
      run((d) => {
        const t = d.task(id);
        if (mode === "start") return moveDates(d, id, parseDate(text)!);
        const days =
          mode === "duration"
            ? durationDays(parseLength(text) ?? {}, t.start)
            : workdaysThrough(t.start, parseDate(text)!);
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
        act((d) => d.tasks[e.id] && setOwner(d, e.id, draft));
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
        applyCell(e.mode, e.id, draft);
        setEditing(null);
        return;
      }
      const parsed = parseEntry(draft);
      const cur = proj.current();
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
          if (e.chainPrev && !parsed.start && d.tasks[e.chainPrev] && !isAncestor(d.project, e.chainPrev, e.id)) {
            addLink(d, e.chainPrev, e.id, FS);
            // Sit right where the link allows (a milestone lands on the previous task's last day).
            const at = earliestStart(d.project, e.id);
            if (at) moveDates(d, e.id, at);
          }
        },
        { merge: e.fresh },
      );
      const next =
        viaEnter && e.fresh && proj.current()?.tasks[e.id]
          ? act((d) => createBelow(d, e.id, spanOf(d.project, e.id).end))
          : null;
      if (next) startEdit(next, "name", { fresh: true, chainPrev: e.id });
      else setEditing(null);
    },
    [editing, draft, act, proj, startEdit],
  );

  const cancel = useCallback(() => {
    const e = editing;
    if (!e) return;
    setEditing(null);
    // Folds into the step that added it, so nothing is left to undo.
    if (e.fresh) act((d) => deleteTask(d, e.id), { merge: true });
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
  //   ⌘↑ / ⌘↓      move the selected task itself among its siblings (Ctrl on PC)
  //   Tab / ⇧Tab   change the selected task's level
  //   Enter        edit the selected task's name
  //   Escape       clear the selection
  useEffect(() => {
    const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
    const onKey = (ev: KeyboardEvent) => {
      // ⌘ on Mac, Ctrl elsewhere, is the "move the task" modifier; the other one is left alone.
      const mod = isMac ? ev.metaKey : ev.ctrlKey;
      const other = isMac ? ev.ctrlKey : ev.metaKey;
      if (editing || other) return;
      if (!["Tab", "ArrowUp", "ArrowDown", "Enter", "Escape"].includes(ev.key)) return;
      if (mod && ev.key !== "ArrowUp" && ev.key !== "ArrowDown") return;
      const t = ev.target as HTMLElement | null;
      if (t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable)) return;
      if (ev.key === "Escape") {
        // Popups (calendar, column picker) handle their own Escape first.
        if (!selected || ev.defaultPrevented || document.querySelector(".dp, .gd-colmenu, .project-menu")) return;
        setSelected(null);
        return;
      }
      if (ev.key === "Enter") {
        // A focused button (toolbar, menu) keeps its own Enter.
        if (!selected || ev.altKey || ev.shiftKey || t?.closest("button, a")) return;
        if (!proj.current()?.tasks[selected]) return;
        ev.preventDefault();
        startEdit(selected, "name");
        return;
      }
      const up = ev.key === "ArrowUp";
      const reveal = (id: Id) =>
        requestAnimationFrame(() => document.querySelector(`[data-row-id="${id}"]`)?.scrollIntoView({ block: "nearest" }));
      if (ev.key === "Tab") {
        if (!selected || ev.altKey) return;
        ev.preventDefault();
        run((d) => (ev.shiftKey ? outdent(d, selected) : indent(d, selected)));
      } else if (mod) {
        if (!selected || ev.altKey || ev.shiftKey) return;
        ev.preventDefault();
        run((d) => moveStep(d, selected, up ? -1 : 1));
        reveal(selected);
      } else {
        const p = proj.current();
        if (!p) return;
        const ids = visibleRows(p).map((r) => r.task.id);
        if (!ids.length) return;
        ev.preventDefault();
        const i = selected ? ids.indexOf(selected) : -1;
        // Nothing selected (or hidden in a collapsed summary): ↓ starts at the top, ↑ at the bottom.
        const next = i < 0 ? ids[up ? ids.length - 1 : 0] : ids[Math.max(0, Math.min(ids.length - 1, i + (up ? -1 : 1)))];
        setSelected(next);
        reveal(next);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [editing, selected, run, proj, startEdit]);

  // ---- tasklist actions -------------------------------------------------------------
  const addAtEnd = () => {
    const id = act((d) => createTask(d, { parentId: null }));
    if (id) startEdit(id, "name", { fresh: true });
  };

  const onMenu = async (action: string, id: Id) => {
    switch (action) {
      case "add": {
        const nid = act((d) => createBelow(d, id));
        if (nid) startEdit(nid, "name", { fresh: true });
        break;
      }
      case "indent": run((d) => indent(d, id)); break;
      case "outdent": run((d) => outdent(d, id)); break;
      case "owner": startEdit(id, "owner"); break;
      case "milestone": {
        const t = proj.current()?.tasks[id];
        if (t) run((d) => setMilestone(d, id, t.duration !== 0));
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
    setSelected(id);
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
  const onBarPointerDown = (ev: React.PointerEvent, id: Id, mode: BarDrag["mode"]) => {
    if (ev.button !== 0) return;
    ev.stopPropagation();
    setSelected(id);
    setBarDragBoth({ id, mode, x0: ev.clientX, delta: 0, active: false });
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
    const mmdd = (d: Date) => `${String(d.getMonth() + 1).padStart(2, "0")}/${String(d.getDate()).padStart(2, "0")}`;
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
    const move = (ev: PointerEvent) => {
      const cur = barDragLive.current;
      if (!cur) return;
      const dx = ev.clientX - cur.x0;
      const active = cur.active || Math.abs(dx) > 3;
      const delta = Math.round(dx / ppd); // whole days at every zoom level
      if (active !== cur.active || delta !== cur.delta) {
        const next = { ...cur, active, delta };
        setBarDragBoth(next);
        if (active && delta !== cur.delta) scheduleFlash(next);
      }
    };
    const up = () => {
      window.clearTimeout(settleTimer.current);
      const b = barDragLive.current;
      setBarDragBoth(null);
      if (!b || !b.active || !b.delta) return;
      run((d) => applyDrag(d, b));
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up, { once: true });
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
  }, [barDragging, ppd, run, proj]);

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
    const move = (ev: PointerEvent) => {
      const cur = linkDragLive.current;
      if (!cur) return;
      const p = toTimeline(ev.clientX, ev.clientY);
      setLinkDragBoth({ ...cur, x: p.x, y: p.y });
    };
    const up = (ev: PointerEvent) => {
      const l = linkDragLive.current;
      setLinkDragBoth(null);
      if (!l) return;
      const el = document.elementFromPoint(ev.clientX, ev.clientY)?.closest("[data-bar-id]") as HTMLElement | null;
      const targetId = el?.dataset.barId;
      if (!targetId || targetId === l.source) return;
      const r = el!.getBoundingClientRect();
      const toEnd = ev.clientX > r.left + r.width / 2;
      const type: LinkType = l.side === "end" ? (toEnd ? FF : FS) : toEnd ? SF : SS;
      run((d) => addLink(d, l.source, targetId, type));
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up, { once: true });
    return () => {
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
    el.scrollLeft = Math.max(0, xOf(addDays(first, -2)));
  }, [project, projectId, xOf]);

  // The date kept in place on zoom: under the pointer for a pinch, else mid-view.
  const zoomAnchor = useRef<number | null>(null); // px from the timeline's visible left edge
  const lastZoom = useRef({ ppd, start: range.start });
  useLayoutEffect(() => {
    const el = scrollRef.current;
    const prev = lastZoom.current;
    lastZoom.current = { ppd, start: range.start };
    if (!el || (prev.ppd === ppd && prev.start.getTime() === range.start.getTime())) return;
    const at = zoomAnchor.current ?? (el.clientWidth - listWRef.current) / 2;
    zoomAnchor.current = null;
    const days = (el.scrollLeft + at) / prev.ppd + daysBetween(range.start, prev.start);
    el.scrollLeft = Math.max(0, days * ppd - at);
  }, [ppd, range.start]);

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
  const PLACEHOLDER: Record<EditMode, string> = { name: "Task name...", owner: "Owner...", start: "Start", duration: "Days", end: "End" };
  const HINT: Record<EditMode, string> = {
    name: "Add dates with [start, end] or [start, days], e.g. [11/20, 5]",
    owner: "Who owns this task? Enter saves; leave empty to clear.",
    start: "Start date, e.g. 12/1 or Dec 1. Moves the task.",
    duration: "Length: 5 or 5d (days), 2w (weeks), 3m (months)",
    end: "Last day, e.g. 12/5 or Dec 5",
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
    applyCell(e.mode, e.id, text);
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

  return (
    <div className="gd-root" style={{ ["--row-h" as any]: `${ROW_H}px` }}>
    <div className="gd-chart" ref={scrollRef}>
      <div
        className="gd-canvas"
        style={{ gridTemplateColumns: `${listW}px ${timelineW}px`, gridTemplateRows: `${HEADER_H}px auto` }}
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
                  {COLUMNS.map((c) => (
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
            <div key={c.id} className={`gd-colhead ${c.id}`} style={{ width: widths[c.id] }}>
              {c.label}
              <span className="gd-colresize" title="Drag to resize" onPointerDown={(ev) => onColResize(ev, c.id)} />
            </div>
          ))}
        </div>

        {/* header: timeline scale */}
        <div className="gd-scale">
          {(["top", "bottom"] as const).map((row) => (
            <div key={row} className={`gd-scale-row ${row}`}>
              {scale[row].map((c) => (
                <div
                  key={c.start.getTime()}
                  className={`gd-scale-cell${c.weekend ? " weekend" : ""}`}
                  style={{ left: xOf(c.start), width: c.days * ppd }}
                >
                  {c.label}
                </div>
              ))}
            </div>
          ))}
        </div>

        {/* body: tasklist */}
        <div className="gd-tasklist" style={{ minHeight: bodyH }}>
          {rows.map(({ task: t, level, isSummary }) => {
            const isEditing = editing?.id === t.id;
            return (
              <div
                key={t.id}
                data-row-id={t.id}
                className={`gd-row${selected === t.id ? " selected" : ""}${isSummary ? " summary" : ""}`}
                style={{ height: ROW_H }}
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
                  ) : (
                    <span className="gd-caret-spacer" />
                  )}
                  {isEditing && editing.mode === "name" || (isEditing && editing.mode === "owner" && !columns.includes("owner")) ? (
                    entryField()
                  ) : (
                    <>
                      {!isSummary && t.duration === 0 && <span className="gd-ms-mark" title="Milestone" aria-label="Milestone" />}
                      <span className="gd-text">{t.text}</span>
                      {t.owner && !columns.includes("owner") && <span className="gd-owner" title="Owner">{t.owner}</span>}
                    </>
                  )}
                </div>
                <div className="gd-actions">
                  <span className="gd-dots" title="Task actions"><Icon name="dots" /></span>
                  <div className="gd-menu" role="toolbar" aria-label="Task actions">
                    {([
                      ["delete", "Delete task"],
                      ["owner", "Set owner"],
                      ["milestone", isSummary ? "A task with subtasks can't be a milestone" : t.duration === 0 ? "Make it a task" : "Make it a milestone"],
                      ["outdent", "Outdent (Shift+Tab)"],
                      ["indent", "Indent (Tab)"],
                      ["add", "New task below"],
                    ] as const).map(([a, title]) => (
                      <button
                        key={a}
                        type="button"
                        data-action={a}
                        title={title}
                        aria-label={title}
                        className={a === "milestone" && !isSummary && t.duration === 0 ? "on" : undefined}
                        disabled={a === "milestone" && isSummary}
                        onClick={() => onMenu(a, t.id)}
                      >
                        <Icon name={a} />
                      </button>
                    ))}
                  </div>
                </div>
                {shownColumns.map((c) => {
                  const span = spanOf(project, t.id);
                  const derived = isSummary && (c.id === "duration" || c.id === "end"); // follows the subtasks
                  const text =
                    c.id === "start" ? shortDate(span.start)
                    : c.id === "end" ? shortDate(addDays(span.end, -1))
                    : c.id === "duration" ? (!isSummary && t.duration === 0 ? "◆" : `${workdaysBetween(span.start, span.end)}d`)
                    : (t.owner ?? "");
                  return (
                    <div
                      key={c.id}
                      className={`gd-cell ${c.id}${derived ? " derived" : ""}`}
                      style={{ width: widths[c.id] }}
                      title={derived ? "Follows its subtasks" : `Double-click to edit ${c.label.toLowerCase()}`}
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
          {rowDrag?.active && <div className="gd-drop-line" style={{ top: rowDrag.gap * ROW_H - 1 }} />}
        </div>

        {/* body: timeline */}
        <div
          className="gd-timeline"
          ref={timelineRef}
          style={{ minHeight: bodyH }}
          onPointerDown={() => setSelected(null)}
        >
          {scale.bottom.map((c) => (
            <div
              key={c.start.getTime()}
              className={`gd-gridline${c.weekend ? " weekend" : ""}`}
              style={{ left: xOf(c.start), width: c.days * ppd }}
            />
          ))}
          {rows.map((r, i) => (
            <div key={r.task.id} className={`gd-row-bg${selected === r.task.id ? " selected" : ""}`} style={{ top: i * ROW_H, height: ROW_H }} />
          ))}
          <div className="gd-today" style={{ left: xOf(today) }} title="Today" />

          {rows.map(({ task: t, isSummary }) => {
            const b = barBox(project, t.id);
            if (!b) return null;
            const ms = !isSummary && t.duration === 0;
            return (
              <div
                key={t.id}
                data-bar-id={t.id}
                className={`gd-bar${isSummary ? " summary" : ""}${ms ? " milestone" : ""}${selected === t.id ? " selected" : ""}`}
                style={{ left: b.left, top: b.top, width: b.width, height: BAR_H }}
                onPointerDown={(ev) => onBarPointerDown(ev, t.id, "move")}
                onDoubleClick={() => startEdit(t.id, "name")}
              >
                {isSummary && <Bracket width={b.width} />}
                {ms && <span className="gd-diamond" />}
                <span className="gd-bar-text">{t.text}</span>
                {flash?.id === t.id && (
                  <span key={flash.key} className={`gd-flash ${flash.side}`} onAnimationEnd={() => setFlash(null)}>
                    {flash.text}
                  </span>
                )}
                {!isSummary && !ms && (
                  <>
                    <span className="gd-resize l" onPointerDown={(ev) => onBarPointerDown(ev, t.id, "resize-l")} />
                    <span className="gd-resize r" onPointerDown={(ev) => onBarPointerDown(ev, t.id, "resize-r")} />
                  </>
                )}
                {/* Just outside each end: hovering shows the link circle, dragging from anywhere here links. */}
                <span className="gd-link-zone start" title="Drag to another task to link" onPointerDown={(ev) => onLinkHandleDown(ev, t.id, "start")}>
                  <span className="gd-link-handle" />
                </span>
                <span className="gd-link-zone end" title="Drag to another task to link" onPointerDown={(ev) => onLinkHandleDown(ev, t.id, "end")}>
                  <span className="gd-link-handle" />
                </span>
              </div>
            );
          })}

          <svg className="gd-links" width={timelineW} height={Math.max(bodyH, 1)}>
            {links.map((l) => {
              const s = barBox(project, l.source);
              const t = barBox(project, l.target);
              if (!s || !t) return null;
              const { d, head } = linkPath(l.type, s, t);
              return (
                <g
                  key={l.id}
                  className="gd-link"
                  data-link-id={l.id}
                  onDoubleClick={async () => {
                    const a = project.tasks[l.source]?.text, b = project.tasks[l.target]?.text;
                    if (await confirmDialog(`Delete the dependency "${a}" → "${b}"?`)) act((dd) => deleteLink(dd, l.id));
                  }}
                >
                  <title>{`${project.tasks[l.source]?.text} → ${project.tasks[l.target]?.text} (double-click to delete)`}</title>
                  <path d={d} className="gd-link-hit" />
                  <path d={d} className="gd-link-line" />
                  <polygon points={head} className="gd-link-head" />
                </g>
              );
            })}
            {linkDrag && (
              <line className="gd-link-temp" x1={linkDrag.x0} y1={linkDrag.y0} x2={linkDrag.x} y2={linkDrag.y} />
            )}
          </svg>
        </div>
      </div>

      {rows.length === 0 && (
        <div className="gd-empty">
          Click <b>+</b> next to “Task” to add your first task.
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
function Bracket({ width }: { width: number }) {
  const w = Math.max(width, 24), t = 5, h = 15;
  const flare = 4; // how far in from the tip the outer side meets the bar
  const INNER_ANGLE = 50; // inner side's slope, degrees from horizontal
  const leg = Math.min((h - t) / Math.tan((INNER_ANGLE * Math.PI) / 180), w / 2 - 1); // where it meets the bar (~8.4px)
  const R = 4.5; // outer corner: how far down the leg it starts...
  const Rx = 6; // ...and how far along the bar it ends (wider = shallower)
  const r = 3; // inner corner, measured along each edge
  const lo = Math.hypot(flare, h), ox = flare - (flare / lo) * R, oy = (h / lo) * R; // on the outer side, R from its corner
  const li = Math.hypot(leg, h - t), ix = (leg / li) * r, iy = ((h - t) / li) * r; // step along the inner side
  const d = [
    `M 0 ${h}`, // left tip (sharp), on the start date
    `L ${ox} ${oy} Q ${flare} 0 ${flare + Rx} 0`, // outer top-left, rounded
    `H ${w - flare - Rx} Q ${w - flare} 0 ${w - ox} ${oy}`, // outer top-right, rounded
    `L ${w} ${h}`, // right tip (sharp), on the end date
    `L ${w - leg + ix} ${t + iy} Q ${w - leg} ${t} ${w - leg - r} ${t}`, // inner right, rounded
    `H ${leg + r} Q ${leg} ${t} ${leg - ix} ${t + iy}`, // inner left, rounded
    "Z",
  ].join(" ");
  return (
    <svg className="gd-bracket" width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
      <path d={d} />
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

type Box = { left: number; right: number; top: number; bottom: number; mid: number; width: number };

/**
 * Link geometry. FS is the "┐": out of the predecessor's end, then down (or
 * up) onto the successor just inside its left edge. Other types use simple
 * elbows into the relevant end.
 */
function linkPath(type: LinkType, s: Box, t: Box): { d: string; head: string } {
  if (type === FS) {
    const x1 = s.right, y1 = s.mid;
    const xd = t.left + Math.min(DROP_INSET, t.width / 2);
    const down = t.top >= s.top;
    const tip = down ? t.top : t.bottom;
    const shaft = down ? tip - ARROW : tip + ARROW;
    return {
      d: rounded([[x1, y1], [xd, y1], [xd, shaft]]),
      head: `${xd - 5},${shaft} ${xd + 5},${shaft} ${xd},${tip}`,
    };
  }
  const fromX = type === SS || type === SF ? s.left : s.right;
  const toX = type === SS || type === FS ? t.left : t.right;
  const intoLeft = type === SS; // arrow enters from the left (pointing right)
  const out = type === SS || type === SF ? Math.min(fromX, toX) - 12 : Math.max(fromX, toX) + 12;
  const tipX = toX;
  const shaftX = intoLeft ? tipX - ARROW : tipX + ARROW;
  return {
    d: rounded([[fromX, s.mid], [out, s.mid], [out, t.mid], [shaftX, t.mid]]),
    head: `${shaftX},${t.mid - 5} ${shaftX},${t.mid + 5} ${tipX},${t.mid}`,
  };
}

