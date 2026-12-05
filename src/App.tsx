import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { formatShort } from "./entry/dateFormat";
import { toMspdi } from "./interchange/mspdi";
import { tableToCsv } from "./interchange/table";
import { tableToXlsx } from "./interchange/xlsx";
import { openStore, type Project, type ProjectStore } from "./data";
import { openBundleFromFile, saveBlobToFile, saveBundleToFile } from "./data/files";
import { Chart, type ChartApi, type ZoomLevel } from "./chart/Chart";
import { columnWidth, zoomBy } from "./chart/scale";
import { archiveProject, listArchived, pruneArchived, takeArchived } from "./data/archive";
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

/**
 * Deleting a project: it fades back (like naming a new one) and this note, just under the
 * Delete button, counts down. Undo (or ⌘Z / Ctrl+Z) keeps it; Escape, or the countdown
 * running out, deletes it. Keys are caught before the chart sees them.
 */
const UNDO_SECONDS = 10;
function DeleteCountdown({ name, x, onUndo, onDone }: { name: string; x: number; onUndo: () => void; onDone: () => void }) {
  const [left, setLeft] = useState(UNDO_SECONDS);
  useEffect(() => {
    if (left <= 0) return onDone();
    const t = window.setTimeout(() => setLeft((n) => n - 1), 1000);
    return () => window.clearTimeout(t);
  }, [left]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = /Mac|iPhone|iPad/.test(navigator.platform) ? e.metaKey : e.ctrlKey;
      if (e.key === "Escape") onDone();
      else if (mod && !e.shiftKey && e.key.toLowerCase() === "z") onUndo();
      else return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onUndo, onDone]);
  const undoKey = /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘Z" : "Ctrl+Z";
  return (
    <div className="chart-note delete-note" role="status" style={{ left: x - 18 }}>
      <span>
        Deleting “{name}” in <b className="delete-note-count">{left}</b>
      </span>
      <button type="button" onClick={onUndo}>
        Undo
      </button>
      <span className="delete-note-keys">
        {undoKey} to undo · Esc to delete now
      </span>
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
  const [view, setView] = useState(loadView);
  const [naming, setNaming] = useState(false); // a new project's name is being typed
  // Row height (Preferences → View), remembered in this browser.
  const [density, setDensityPref] = useState<"comfortable" | "compact">(() => {
    try {
      return localStorage.getItem("gd.density") === "compact" ? "compact" : "comfortable";
    } catch {
      return "comfortable";
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem("gd.density", density);
    } catch {
      /* not remembered */
    }
  }, [density]);
  // The baseline (Baseline ▾): shown or not (remembered), and whether this project has one.
  const [showBaseline, setShowBaseline] = useState(() => {
    try {
      return localStorage.getItem("gd.baseline") !== "off";
    } catch {
      return true;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem("gd.baseline", showBaseline ? "on" : "off");
    } catch {
      /* not remembered */
    }
  }, [showBaseline]);
  const [hasBase, setHasBase] = useState(false);
  const [baseAt, setBaseAt] = useState<Date | null>(null); // the day the baseline was set
  const onBaselineInfo = useCallback((has: boolean, at: Date | null) => {
    setHasBase(has);
    setBaseAt(at);
  }, []);
  // The critical path highlight (toolbar toggle), remembered in this browser.
  const [showCritical, setShowCritical] = useState(() => {
    try {
      return localStorage.getItem("gd.critical") === "on";
    } catch {
      return false;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem("gd.critical", showCritical ? "on" : "off");
    } catch {
      /* not remembered */
    }
  }, [showCritical]);
  const [namingX, setNamingX] = useState(0); // the middle of the name field, for the hint's arrow
  useLayoutEffect(() => {
    if (!naming) return;
    const field = document.querySelector(".project-picker input")?.getBoundingClientRect();
    const main = document.querySelector("main.chart")?.getBoundingClientRect();
    if (field && main) setNamingX(field.left + field.width / 2 - main.left);
  }, [naming]); // View switches: gridlines, lighter bars on days off
  const [error, setError] = useState<string | null>(null);
  const [chartApi, setChartApi] = useState<ChartApi | null>(null);
  // Timeline (the editor) or Overview (the plan summarised for presenting); remembered per browser.
  const [mode, setMode] = useState<"timeline" | "overview">(() => {
    try {
      return localStorage.getItem("gd.mode") === "overview" ? "overview" : "timeline";
    } catch {
      return "timeline";
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem("gd.mode", mode);
    } catch {
      /* not remembered */
    }
  }, [mode]);
  const overview = mode === "overview";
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
        // A copy archived for a deletion that never finished (the page closed mid-countdown) isn't needed.
        pruneArchived(new Set((await s.listProjects()).map((p) => p.id)));
        setArchived(listArchived());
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
      await finishDelete(s);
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

  // Deleting a project: no question first. Its project file is archived straight away
  // (data/archive.ts), the project fades back and a countdown under the Delete button offers
  // Undo; when it runs out (or Escape) the project is removed. It stays restorable from the
  // list's "Recently deleted". Anything else that changes project finishes the deletion first.
  const [archived, setArchived] = useState(listArchived);
  const [pendingDelete, setPendingDelete] = useState<{ id: string; name: string; x: number } | null>(null);
  // The archived copy for the pending deletion: its key once saved, or null if it couldn't be.
  // Nothing is ever deleted before this has resolved to a key.
  const archiving = useRef<Promise<string | null> | null>(null);
  const finishDelete = async (s: ProjectStore) => {
    const p = pendingDelete;
    if (!p) return;
    setPendingDelete(null);
    const key = await archiving.current;
    archiving.current = null;
    if (!key) return; // no copy kept: leave it be (the error was shown)
    await s.deleteProject(p.id);
    await refresh(s);
  };
  const onDelete = run(async (s) => {
    if (!current || pendingDelete) return;
    const { id, name } = current;
    // Fade and count down at once (so a quick ⌘Z reaches Undo), saving the copy meanwhile.
    // the countdown points up at the project name (Delete is in its ▾ menu)
    const b = document.querySelector(".project-picker input")?.getBoundingClientRect(), main = document.querySelector("main.chart")?.getBoundingClientRect();
    setPendingDelete({ id, name, x: b && main ? b.left + b.width / 2 - main.left : 200 });
    archiving.current = s.exportProject(id).then(archiveProject, () => null);
    const key = await archiving.current;
    setArchived(listArchived());
    if (!key) {
      setPendingDelete((p) => (p?.id === id ? null : p));
      throw new Error(`Couldn't keep a copy of "${name}" (browser storage is full), so it wasn't deleted. Export it as a project file first.`);
    }
  });
  const undoDelete = () => {
    if (!pendingDelete) return;
    setPendingDelete(null);
    const pending = archiving.current;
    archiving.current = null;
    void pending?.then((key) => {
      if (key) takeArchived(key); // still here: no need to keep the copy
      setArchived(listArchived());
    });
  };
  const restore = (key: string) =>
    run(async (s) => {
      await finishDelete(s);
      const bundle = takeArchived(key);
      setArchived(listArchived());
      if (!bundle) return;
      const p = await s.importProject(bundle);
      await refresh(s, p.id);
    })();
  const selectProject = (id: string) =>
    run(async (s) => {
      await finishDelete(s);
      setCurrentId(id);
    })();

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

  // Copy image: the PNG straight onto the clipboard, to paste into a slide, an email or a chat.
  // The clipboard item is handed over at once (with the image still being drawn), so the
  // browser still counts it as part of the click.
  const onCopyImage = () => {
    if (!current || !chartApi) return;
    const png = chartApi.exportImage("png", current.name).then((b) => {
      if (!b) throw new Error("Nothing to copy");
      return b;
    });
    navigator.clipboard
      .write([new ClipboardItem({ "image/png": png })])
      .then(() => chartApi.note("Chart copied as an image: paste it into a slide, an email or a chat"))
      .catch((e) => report(new Error(`Couldn't copy the chart to the clipboard (${e?.message ?? e}). Use Export… → PNG image instead.`)));
  };

  // Export a Microsoft Project XML file (MSPDI; interchange/mspdi.ts) that Project opens as is.
  const onExportMsp = run(async (s) => {
    if (!current) return;
    const xml = toMspdi(await s.exportProject(current.id));
    const base = current.name.replace(/[^\w\- ]+/g, "_") || "project";
    await saveBlobToFile(new Blob([xml], { type: "application/xml" }), `${base}.xml`, { name: "Microsoft Project XML", ext: "xml" });
  });

  // CSV / Excel: every task as a table, with the tasklist's columns in their order (interchange/table.ts).
  const onExportSheet = (kind: "csv" | "xlsx") => () => {
    if (!current || !chartApi) return;
    const table = chartApi.table();
    if (!table) return;
    const base = current.name.replace(/[^\w\- ]+/g, "_") || "project";
    const blob = kind === "csv" ? new Blob([tableToCsv(table)], { type: "text/csv" }) : tableToXlsx(table, current.name);
    saveBlobToFile(blob, `${base}.${kind}`, kind === "csv" ? { name: "CSV", ext: "csv" } : { name: "Excel workbook", ext: "xlsx" }).catch(report);
  };
  const onExportCsv = onExportSheet("csv");
  const onExportXlsx = onExportSheet("xlsx");

  const onImport = run(async (s) => {
    const bundle = await openBundleFromFile();
    if (!bundle) return;
    await finishDelete(s);
    const p = await s.importProject(bundle);
    await refresh(s, p.id);
  });

  return (
    <div className={`app${view.gridlines ? "" : " no-grid"}${view.fadeDaysOff ? "" : " no-fade"}${view.ownerPills ? "" : " no-owners"}${view.holidayNames ? "" : " no-holnames"}${showCritical ? " show-critical" : ""}${showBaseline ? " show-baseline" : ""}`}>
      <Tooltips />
      <header className="toolbar">
        <Brand />

        <ProjectPicker
          projects={projects}
          current={current}
          onSelect={selectProject}
          onRename={onRename}
          onCreate={onCreate}
          onCreatingChange={setNaming}
          deleted={archived}
          onRestore={restore}
          onImport={onImport}
          onDelete={pendingDelete ? undefined : onDelete}
          hasBaseline={hasBase}
          onSetBaseline={() => {
            chartApi?.setBaseline();
            setHasBase(true);
            setShowBaseline(true);
          }}
          onClearBaseline={() => {
            chartApi?.clearBaseline();
            setHasBase(false);
          }}
        />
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
        <div className="zoom mode-switch" role="group" aria-label="View">
          {(["timeline", "overview"] as const).map((m) => (
            <button key={m} className={m === mode ? "active" : ""} aria-pressed={m === mode} title={m === "timeline" ? "The plan, to edit" : "The plan summarised, for presenting"} onClick={() => setMode(m)}>
              {m === "timeline" ? "Timeline" : "Overview"}
            </button>
          ))}
        </div>
        {/* plan analysis: its own group, apart from the scale on the right. None of it, nor the
            scale, applies to the Overview, so there it's left out rather than greyed out. */}
        {!overview && (<>
        <span className="sep" />
        {/* Baseline: a toggle like Critical path. With no baseline yet, the first click saves today's
            plan as one (and shows it); Set again / Clear are in the project ▾ menu. */}
        <span className={`baseline-split${showBaseline && hasBase ? " on with-reset" : ""}`}>
        <button
          type="button"
          className={`baseline-btn${showBaseline && hasBase ? " on" : ""}`}
          aria-pressed={showBaseline && hasBase}
          disabled={!current || !chartApi}
          title={!hasBase ? "Save today's plan as the baseline, and show it" : showBaseline ? "Hide the baseline" : "Show the baseline: grey bars at its dates"}
          onClick={() => {
            if (!hasBase) {
              chartApi?.setBaseline();
              setHasBase(true);
              setShowBaseline(true);
            } else setShowBaseline((v) => !v);
          }}
        >
          {/* a bar, with its baseline ghost underneath it, further left */}
          <svg className="baseline-icon" width="16" height="12" viewBox="0 0 16 12" aria-hidden="true">
            <rect className="bar" x="5" y="1" width="10" height="6" rx="2" />
            <rect className="ghost" x="1" y="9" width="10" height="2" rx="1" />
          </svg>
          Baseline{showBaseline && hasBase && baseAt ? <span className="baseline-date"> · {formatShort(baseAt)}</span> : null}
        </button>
        {/* While it's shown: reset it to the plan as it is now, built into the button's right end
            like the project field's ▾ (Clear is in the project ▾ menu). */}
        {showBaseline && hasBase && (
          <button
            type="button"
            className="baseline-reset"
            title="Reset the baseline to today's plan"
            aria-label="Reset baseline"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              chartApi?.setBaseline();
              setShowBaseline(true);
            }}
          >
            <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M3.5 8a4.5 4.5 0 1 0 1.4-3.3M3 2.5v3h3" />
            </svg>
          </button>
        )}
        </span>
        <button
          type="button"
          className={`crit-toggle${showCritical ? " on" : ""}`}
          aria-pressed={showCritical}
          title={showCritical ? "Hide the critical path" : "Show the critical path: the tasks that drive the end date"}
          onClick={() => setShowCritical((v) => !v)}
        >
          Critical path
        </button>
        </>)}
        {/* last in the group: it sends out what the controls before it set up (exports follow them) */}
        <span className="sep" />
        <ExportMenu disabled={!current} onPng={onExportImage("png")} onCopy={onCopyImage} onPdf={onExportImage("pdf")} onFile={onExport} onMsp={onExportMsp} onCsv={onExportCsv} onXlsx={onExportXlsx} />
        <span className="spacer" />
        {!overview && (<>
        {/* the scale, used all the time, nearer the work; Settings in the corner */}
        <button
          className="icon-btn find-btn"
          title={`Find a task or owner (${/Mac|iPhone|iPad/.test(navigator.platform) ? "⌘F" : "Ctrl+F"})`}
          aria-label="Find"
          disabled={!current || !chartApi}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => chartApi?.find()}
        >
          <Icon name="search" />
        </button>
        <button
          className="icon-btn fit-btn"
          title="Fit the whole plan on screen"
          aria-label="Fit to screen"
          disabled={!current || !chartApi}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            const z = chartApi?.fit();
            if (!z) return;
            setZoom(z.level);
            setZoomValue(z.value);
          }}
        >
          <Icon name="fit" />
        </button>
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
        </>)}
        <Preferences calendar={calendar} onCalendar={setCalendar} view={view} onView={setView} progressStep={progressStep} onProgressStep={setProgressStep} insertKey={insertKey} onInsertKey={setInsertKey} newTaskDays={newTaskDays} onNewTaskDays={setNewTaskDays} undoLevels={undoLevels} onUndoLevels={setUndoLevels} dateFormat={dateFormat} onDateFormat={setDateFormat} theme={themePref} onTheme={setThemePref} density={density} onDensity={setDensityPref} />
      </header>

      {error && (
        <div className="error" role="alert">
          {error}
          <button onClick={() => setError(null)}>Dismiss</button>
        </div>
      )}

      {/* While a new project is being named, or the current one is being deleted, it fades back and can't be edited. */}
      <main className={`chart${naming || pendingDelete ? " naming" : ""}`}>
        {pendingDelete && store && (
          <DeleteCountdown
            key={`delete-${pendingDelete.id}`}
            name={pendingDelete.name}
            x={pendingDelete.x}
            onUndo={undoDelete}
            onDone={() => void finishDelete(store).catch(report)}
          />
        )}
        {naming && (
          // under the name field, from its middle, with an arrow up to it
          <div className="chart-note naming-hint" style={{ left: namingX - 7 }}>
            <svg width="14" height="26" viewBox="0 0 14 26" aria-hidden="true">
              <path d="M7 25V3M2.5 7.5 7 3l4.5 4.5" />
            </svg>
            <span>New project: type a name, Enter to create · Esc to cancel</span>
          </div>
        )}
        {store && currentId && calendar ? (
          <Chart
            key={`${currentId}-${density}`}
            store={store}
            projectId={currentId}
            showCritical={showCritical}
            showBaseline={showBaseline}
            onBaseline={onBaselineInfo}
            density={density}
            hoverDates={view.hoverDates}
            mode={mode}
            projectName={current?.name ?? ""}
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
function ExportMenu({ disabled, onPng, onCopy, onPdf, onFile, onMsp, onCsv, onXlsx }: { disabled: boolean; onPng: () => void; onCopy: () => void; onPdf: () => void; onFile: () => void; onMsp: () => void; onCsv: () => void; onXlsx: () => void }) {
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
          {/* most used first: pictures of the plan, then the project file (the only export that can come back in) */}
          <button type="button" role="menuitem" onClick={pick(onCopy)}>
            Copy image<span>to paste into a slide, an email or a chat</span>
          </button>
          <button type="button" role="menuitem" onClick={pick(onPng)}>
            PNG image<span>for slides</span>
          </button>
          <button type="button" role="menuitem" onClick={pick(onPdf)}>
            PDF<span>sharp at any size, with text you can search and copy</span>
          </button>
          <hr role="separator" />
          <button type="button" role="menuitem" onClick={pick(onFile)}>
            Project file<span>.gantt.json, to import later</span>
          </button>
          <button type="button" role="menuitem" onClick={pick(onMsp)}>
            MS Project file<span>.xml, opens in Microsoft Project</span>
          </button>
          <hr role="separator" />
          <button type="button" role="menuitem" onClick={pick(onXlsx)}>
            Excel workbook<span>.xlsx, the tasks as a table, with your columns</span>
          </button>
          <button type="button" role="menuitem" onClick={pick(onCsv)}>
            CSV<span>the same table, for any spreadsheet</span>
          </button>
        </div>
      )}
    </div>
  );
}
