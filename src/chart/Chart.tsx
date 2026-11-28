import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ProjectStore } from "../data";
import { parseEntry } from "../entry/parseEntry";
import { confirmDialog } from "../confirm";
import {
  addDays,
  daysBetween,
  descendantsOf,
  isAncestor,
  spanOf,
  startOfDay,
  visibleRows,
  FF,
  FS,
  SF,
  SS,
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
  moveDates,
  outdent,
  resize,
  setOpen,
  setOwner,
  type OpResult,
} from "../model/ops";
import { useProject } from "./useProject";
import { pxPerDay, scaleRows, timeRange, type ZoomLevel } from "./scale";
import { Icon } from "./icons";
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
  onError: (e: unknown) => void;
  onReady?: (api: ChartApi | null) => void;
  /** Called whenever Undo / Redo become (un)available, for the toolbar buttons. */
  onHistory?: (h: { canUndo: boolean; canRedo: boolean }) => void;
}

const ROW_H = 36;
const BAR_H = 24;
const HEADER_H = 50;
const TASKLIST_W = 300;
const DROP_INSET = 12; // where a ┐ link lands on the successor
const ARROW = 7;

type Editing = { id: Id; mode: "name" | "owner"; fresh: boolean; chainPrev: Id | null; caret: "start" | "all" | number };
type BarDrag = { id: Id; mode: "move" | "resize-l" | "resize-r"; x0: number; delta: number; active: boolean };
type LinkDrag = { source: Id; side: "start" | "end"; x0: number; y0: number; x: number; y: number };
type RowDrag = { id: Id; y0: number; gap: number; active: boolean };

/**
 * Our own Gantt: tasklist (left) and timeline (right) in one scroll area with
 * a sticky header and a sticky tasklist. All rules live in src/model; this
 * component only renders the project and turns gestures into model ops.
 */
export function Chart({ store, projectId, zoomLevel, zoomValue, onError, onReady, onHistory }: Props) {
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

  const [selected, setSelected] = useState<Id | null>(null);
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
    [project, zoomLevel],
  );
  const ppd = pxPerDay(zoomLevel, zoomValue);
  const xOf = useCallback((d: Date) => daysBetween(range.start, d) * ppd, [range.start, ppd]);
  const scale = useMemo(() => scaleRows(range, zoomLevel), [range, zoomLevel]);
  const timelineW = Math.ceil(range.days * ppd);
  const bodyH = rows.length * ROW_H;

  /** A task's displayed span, including an in-progress drag preview. */
  const shownSpan = useCallback(
    (p: Project, id: Id) => {
      const s = spanOf(p, id);
      const d = barDrag?.active ? barDrag : null;
      if (!d || !d.delta) return s;
      const moving = d.id === id || (d.mode === "move" && isAncestor(p, d.id, id));
      if (moving && d.mode === "move") return { start: addDays(s.start, d.delta), end: addDays(s.end, d.delta) };
      if (d.id !== id) return s;
      if (d.mode === "resize-r") return { start: s.start, end: addDays(s.end, Math.max(d.delta, 1 - daysBetween(s.start, s.end))) };
      return { start: addDays(s.start, Math.min(d.delta, daysBetween(s.start, s.end) - 1)), end: s.end };
    },
    [barDrag],
  );

  const barBox = useCallback(
    (p: Project, id: Id) => {
      const i = rowIndex.get(id);
      if (i === undefined) return null;
      const s = shownSpan(p, id);
      const left = xOf(s.start);
      const width = Math.max(4, xOf(s.end) - left);
      const top = i * ROW_H + (ROW_H - BAR_H) / 2;
      return { left, width, top, right: left + width, bottom: top + BAR_H, mid: top + BAR_H / 2 };
    },
    [rowIndex, shownSpan, xOf],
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
    (id: Id, mode: "name" | "owner", opts: { fresh?: boolean; chainPrev?: Id | null } = {}) => {
      const t = proj.current()?.tasks[id];
      if (!t) return;
      const value = mode === "owner" ? (t.owner ?? "") : t.text === DEFAULT_TASK_NAME ? "" : t.text;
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
    if (editing.caret === "all") input.select();
    else if (editing.caret === "start") input.setSelectionRange(0, 0);
    else input.setSelectionRange(editing.caret, editing.caret);
  }, [focusTick]); // eslint-disable-line react-hooks/exhaustive-deps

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
          if (e.chainPrev && !parsed.start && d.tasks[e.chainPrev] && !isAncestor(d.project, e.chainPrev, e.id))
            addLink(d, e.chainPrev, e.id, FS);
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

  // Clicking anywhere outside the field commits it.
  useEffect(() => {
    if (!editing) return;
    const onDown = (ev: PointerEvent) => {
      if (inputRef.current && ev.target instanceof Node && inputRef.current.contains(ev.target)) return;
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

  // Tab / Shift+Tab on a selected row (not typing).
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== "Tab" || editing || !selected || ev.metaKey || ev.ctrlKey || ev.altKey) return;
      const t = ev.target as HTMLElement | null;
      if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
      ev.preventDefault();
      run((d) => (ev.shiftKey ? outdent(d, selected) : indent(d, selected)));
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [editing, selected, run]);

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
  useEffect(() => {
    if (!barDragging) return;
    const move = (ev: PointerEvent) => {
      const cur = barDragLive.current;
      if (!cur) return;
      const dx = ev.clientX - cur.x0;
      const active = cur.active || Math.abs(dx) > 3;
      const delta = Math.round(dx / ppd);
      if (active !== cur.active || delta !== cur.delta) setBarDragBoth({ ...cur, active, delta });
    };
    const up = () => {
      const b = barDragLive.current;
      setBarDragBoth(null);
      if (!b || !b.active || !b.delta) return;
      const p = proj.current()!;
      const s = spanOf(p, b.id);
      const len = daysBetween(s.start, s.end);
      if (b.mode === "move") run((d) => moveDates(d, b.id, addDays(s.start, b.delta)));
      else if (b.mode === "resize-r") run((d) => resize(d, b.id, s.start, Math.max(1, len + b.delta)));
      else {
        const shift = Math.min(b.delta, len - 1);
        run((d) => resize(d, b.id, addDays(s.start, shift), len - shift));
      }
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

  const lastZoom = useRef({ ppd, start: range.start });
  useLayoutEffect(() => {
    const el = scrollRef.current;
    const prev = lastZoom.current;
    lastZoom.current = { ppd, start: range.start };
    if (!el || (prev.ppd === ppd && prev.start.getTime() === range.start.getTime())) return;
    const viewW = el.clientWidth - TASKLIST_W;
    const centreDays = (el.scrollLeft + viewW / 2) / prev.ppd + daysBetween(range.start, prev.start);
    el.scrollLeft = Math.max(0, centreDays * ppd - viewW / 2);
  }, [ppd, range.start]);

  if (!project) return <p className="gd-loading">Loading…</p>;

  // ---- render -------------------------------------------------------------------------------
  const today = startOfDay(new Date());
  const links = Object.values(project.links);

  return (
    <div className="gd-root" style={{ ["--row-h" as any]: `${ROW_H}px` }}>
    <div className="gd-chart" ref={scrollRef}>
      <div
        className="gd-canvas"
        style={{ gridTemplateColumns: `${TASKLIST_W}px ${timelineW}px`, gridTemplateRows: `${HEADER_H}px auto` }}
      >
        {/* header: tasklist */}
        <div className="gd-corner">
          <span>Task</span>
          <button type="button" className="gd-head-add" title="New task" aria-label="New task" onClick={addAtEnd}>
            <Icon name="add" />
          </button>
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
                  {isEditing ? (
                    <input
                      ref={inputRef}
                      className={`gd-entry${editing.mode === "owner" ? " owner" : ""}${invalid ? " invalid" : ""}`}
                      value={draft}
                      placeholder={editing.mode === "owner" ? "Owner..." : "Task name..."}
                      title={
                        invalid ??
                        (editing.mode === "owner"
                          ? "Who owns this task? Enter saves; leave empty to clear."
                          : "Add dates with [start, end] or [start, days], e.g. [11/20, 5]")
                      }
                      autoComplete="off"
                      spellCheck={false}
                      onChange={(ev) => {
                        setDraft(ev.target.value);
                        setInvalid(null);
                      }}
                      onKeyDown={onEntryKey}
                      onPointerDown={(ev) => ev.stopPropagation()}
                    />
                  ) : (
                    <>
                      <span className="gd-text">{t.text}</span>
                      {t.owner && <span className="gd-owner" title="Owner">{t.owner}</span>}
                    </>
                  )}
                </div>
                <div className="gd-actions">
                  <span className="gd-dots" title="Task actions"><Icon name="dots" /></span>
                  <div className="gd-menu" role="toolbar" aria-label="Task actions">
                    {([
                      ["delete", "Delete task"],
                      ["owner", "Set owner"],
                      ["outdent", "Outdent (Shift+Tab)"],
                      ["indent", "Indent (Tab)"],
                      ["add", "New task below"],
                    ] as const).map(([a, title]) => (
                      <button key={a} type="button" data-action={a} title={title} aria-label={title} onClick={() => onMenu(a, t.id)}>
                        <Icon name={a} />
                      </button>
                    ))}
                  </div>
                </div>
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
            return (
              <div
                key={t.id}
                data-bar-id={t.id}
                className={`gd-bar${isSummary ? " summary" : ""}${selected === t.id ? " selected" : ""}`}
                style={{ left: b.left, top: b.top, width: b.width, height: BAR_H }}
                onPointerDown={(ev) => onBarPointerDown(ev, t.id, "move")}
                onDoubleClick={() => startEdit(t.id, "name")}
              >
                {isSummary && <Bracket width={b.width} />}
                <span className="gd-bar-text">{t.text}</span>
                {!isSummary && (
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
  const leg = Math.min(11, w / 2 - 1); // where the inner side meets the bar
  const R = 6; // outer corner: how far down the leg it starts...
  const Rx = 8; // ...and how far along the bar it ends (wider = shallower)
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

