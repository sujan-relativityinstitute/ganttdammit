import { useCallback, useEffect, useRef, useState } from "react";
import { openStore, type Project, type ProjectStore } from "./data";
import { openBundleFromFile, saveBlobToFile, saveBundleToFile } from "./data/files";
import { Chart, type ChartApi, type ZoomLevel } from "./chart/Chart";
import { columnWidth, zoomBy } from "./chart/scale";
import { confirmDialog } from "./confirm";
import { ProjectPicker } from "./ProjectPicker";
import { Icon } from "./chart/icons";
import { loadThemePref, useTheme } from "./theme";
import { Tooltips } from "./Tooltips";
import { Preferences, loadInsertKey, loadNewTaskDays, loadUndoLevels, loadDateFormat, loadProgressStep, loadView } from "./Preferences";
import { useProjectCalendar } from "./projectCalendar";
import "./App.css";
import { LOGO, logoUrl, wordmark } from "./brand";

const ZOOM_KEY = "gd.zoom";
function savedZoom(): { level: ZoomLevel; value: number } {
  try {
    const z = JSON.parse(localStorage.getItem(ZOOM_KEY) ?? "null");
    if (z && ["day", "week", "month"].includes(z.level) && typeof z.value === "number")
      return { level: z.level, value: Math.max(0, Math.min(100, z.value)) };
  } catch {
    /* fall through to the default */
  }
  return { level: "day", value: 50 };
}

/** Logo with the name in tiny mono type under it (brand.ts). */
function Brand() {
  const { w, size, h } = wordmark();
  return (
    <div className="brand" title="GanttDammit" aria-label="GanttDammit">
      <img src={logoUrl} width={LOGO} height={LOGO} alt="" />
      <svg className="wordmark" width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
        <text x="0" y={size} fontSize={size} textLength={w} lengthAdjust="spacingAndGlyphs">GanttDammit</text>
      </svg>
    </div>
  );
}

export default function App() {
  const [store, setStore] = useState<ProjectStore | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [currentId, setCurrentId] = useState<string | null>(null);
  // Zoom is remembered in this browser, so a refresh comes back to the same view.
  const [zoom, setZoom] = useState<ZoomLevel>(() => savedZoom().level);
  const [zoomValue, setZoomValue] = useState(() => savedZoom().value); // timeline column width, 0..100 within the level
  useEffect(() => {
    try {
      localStorage.setItem(ZOOM_KEY, JSON.stringify({ level: zoom, value: zoomValue }));
    } catch {
      /* a per-viewer preference */
    }
  }, [zoom, zoomValue]);
  // Pinch events arrive faster than renders: keep the latest zoom in a ref.
  const zoomNow = useRef({ level: zoom, value: zoomValue });
  zoomNow.current = { level: zoom, value: zoomValue };
  const onPinch = useCallback((factor: number) => {
    const z = zoomBy(zoomNow.current.level, zoomNow.current.value, factor);
    zoomNow.current = z;
    setZoom(z.level);
    setZoomValue(z.value);
  }, []);
  const [progressStep, setProgressStep] = useState(loadProgressStep);
  const [insertKey, setInsertKey] = useState(loadInsertKey);
  const [newTaskDays, setNewTaskDays] = useState(loadNewTaskDays);
  const [undoLevels, setUndoLevels] = useState(loadUndoLevels);
  const [dateFormat, setDateFormat] = useState(loadDateFormat);
  const [themePref, setThemePref] = useState(loadThemePref);
  useTheme(themePref);
  const [view, setView] = useState(loadView); // View switches: gridlines, lighter bars on days off
  const [error, setError] = useState<string | null>(null);
  const [chartApi, setChartApi] = useState<ChartApi | null>(null);
  const [history, setHistory] = useState({ canUndo: false, canRedo: false });
  const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
  const undoKey = isMac ? "⌘Z" : "Ctrl+Z";
  const redoKey = isMac ? "⇧⌘Z" : "Ctrl+Y";

  const report = useCallback((e: unknown) => {
    console.error(e);
    setError(e instanceof Error ? e.message : String(e));
  }, []);

  const refresh = useCallback(
    async (s: ProjectStore, select?: string) => {
      let list = await s.listProjects();
      if (list.length === 0) {
        await s.createProject("My first project");
        list = await s.listProjects();
      }
      setProjects(list);
      setCurrentId((cur) =>
        select ?? (cur && list.some((p) => p.id === cur) ? cur : list[0].id),
      );
    },
    [],
  );

  useEffect(() => {
    openStore()
      .then(async (s) => {
        setStore(s);
        await refresh(s);
      })
      .catch(report);
  }, [refresh, report]);

  const current = projects.find((p) => p.id === currentId) ?? null;
  // The project's own working calendar: regions, working weeks, holidays (Preferences → Schedule).
  const { calendar, setCalendar } = useProjectCalendar(store, currentId, report);

  const run = (fn: (s: ProjectStore) => Promise<void>) => () => {
    if (store) fn(store).catch(report);
  };

  const onCreate = (name: string) =>
    run(async (s) => {
      const p = await s.createProject(name);
      await refresh(s, p.id);
    })();

  const onRename = async (name: string) => {
    if (!store || !current) return;
    const trimmed = name.trim();
    if (!trimmed || trimmed === current.name) return;
    await store.renameProject(current.id, trimmed).catch(report);
    await refresh(store, current.id);
  };

  const onDelete = run(async (s) => {
    if (!current) return;
    if (!(await confirmDialog(`Delete "${current.name}" and all its tasks?`))) return;
    await s.deleteProject(current.id);
    await refresh(s);
  });

  const onExport = run(async (s) => {
    if (current) await saveBundleToFile(await s.exportProject(current.id));
  });
  // PNG / PDF: the chart drawn for a slide or a page (Chart's exportImage).
  const onExportImage = (format: "png" | "pdf") => async () => {
    if (!current || !chartApi) return;
    try {
      const blob = await chartApi.exportImage(format, current.name);
      if (!blob) return;
      const base = current.name.replace(/[^\w\- ]+/g, "_") || "project";
      await saveBlobToFile(blob, `${base}.${format}`, format === "png" ? { name: "PNG image", ext: "png" } : { name: "PDF", ext: "pdf" });
    } catch (e) {
      report(e);
    }
  };

  const onImport = run(async (s) => {
    const bundle = await openBundleFromFile();
    if (!bundle) return;
    const p = await s.importProject(bundle);
    await refresh(s, p.id);
  });

  return (
    <div className={`app${view.gridlines ? "" : " no-grid"}${view.fadeDaysOff ? "" : " no-fade"}${view.ownerPills ? "" : " no-owners"}${view.holidayNames ? "" : " no-holnames"}`}>
      <Tooltips />
      <header className="toolbar">
        <Brand />

        <ProjectPicker
          projects={projects}
          current={current}
          onSelect={setCurrentId}
          onRename={onRename}
          onCreate={onCreate}
        />
        <button onClick={onDelete} disabled={!current}>Delete</button>
        <span className="sep" />
        <button
          className="icon-btn"
          title={`Undo (${undoKey})`}
          aria-label="Undo"
          disabled={!history.canUndo}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => chartApi?.undo()}
        >
          <Icon name="undo" />
        </button>
        <button
          className="icon-btn"
          title={`Redo (${redoKey})`}
          aria-label="Redo"
          disabled={!history.canRedo}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => chartApi?.redo()}
        >
          <Icon name="redo" />
        </button>
        <span className="sep" />
        <button onClick={onImport}>Import…</button>
        <ExportMenu disabled={!current} onPng={onExportImage("png")} onPdf={onExportImage("pdf")} onFile={onExport} />
        <span className="spacer" />
        {/* the scale, used all the time, nearer the work; Settings in the corner */}
        <div className="zoom-control">
          <div className="zoom" role="group" aria-label="Timeline scale">
            {(["day", "week", "month"] as const).map((z) => (
              <button key={z} className={z === zoom ? "active" : ""} onClick={() => setZoom(z)}>
                {z[0].toUpperCase() + z.slice(1)}
              </button>
            ))}
          </div>
          <input
            type="range"
            className="zoom-slider"
            aria-label="Timeline zoom"
            title={`${columnWidth(zoom, zoomValue)} px per ${zoom}`}
            min={0}
            max={100}
            value={zoomValue}
            style={{ ["--pct" as string]: `${zoomValue}%` } as React.CSSProperties}
            onChange={(e) => setZoomValue(Number(e.target.value))}
          />
        </div>
        <Preferences calendar={calendar} onCalendar={setCalendar} view={view} onView={setView} progressStep={progressStep} onProgressStep={setProgressStep} insertKey={insertKey} onInsertKey={setInsertKey} newTaskDays={newTaskDays} onNewTaskDays={setNewTaskDays} undoLevels={undoLevels} onUndoLevels={setUndoLevels} dateFormat={dateFormat} onDateFormat={setDateFormat} theme={themePref} onTheme={setThemePref} />
      </header>

      {error && (
        <div className="error" role="alert">
          {error}
          <button onClick={() => setError(null)}>Dismiss</button>
        </div>
      )}

      <main className="chart">
        {store && currentId && calendar ? (
          <Chart
            key={currentId}
            store={store}
            projectId={currentId}
            zoomLevel={zoom}
            zoomValue={zoomValue}
            onPinch={onPinch}
            calendar={calendar}
            progressStep={progressStep}
            insertKey={insertKey}
            newTaskDays={newTaskDays}
            undoLevels={undoLevels}
            dateFormat={dateFormat}
            onError={report}
            onReady={setChartApi}
            onHistory={setHistory}
          />
        ) : (
          <p className="loading">Loading…</p>
        )}
      </main>
    </div>
  );
}

/** Export: a small menu under the button, PNG and PDF of the chart, or the project file. */
function ExportMenu({ disabled, onPng, onPdf, onFile }: { disabled: boolean; onPng: () => void; onPdf: () => void; onFile: () => void }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  const pick = (fn: () => void) => () => {
    setOpen(false);
    fn();
  };
  return (
    <div className="export" ref={root}>
      <button type="button" disabled={disabled} aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen((v) => !v)}>
        Export…
      </button>
      {open && (
        <div className="export-menu" role="menu" aria-label="Export">
          {/* the whole project first (the only export that can come back in), then pictures of it */}
          <button type="button" role="menuitem" onClick={pick(onFile)}>
            Project file<span>.gantt.json, to import later</span>
          </button>
          <hr role="separator" />
          <button type="button" role="menuitem" onClick={pick(onPng)}>
            PNG image<span>for slides</span>
          </button>
          <button type="button" role="menuitem" onClick={pick(onPdf)}>
            PDF<span>to send or print</span>
          </button>
        </div>
      )}
    </div>
  );
}
