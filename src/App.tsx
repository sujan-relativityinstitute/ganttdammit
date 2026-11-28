import { useCallback, useEffect, useState } from "react";
import { openStore, type Project, type ProjectStore } from "./data";
import { openBundleFromFile, saveBundleToFile } from "./data/files";
import { Chart, type ChartApi, type ZoomLevel } from "./chart/Chart";
import { columnWidth } from "./chart/scale";
import { confirmDialog } from "./confirm";
import "./App.css";

export default function App() {
  const [store, setStore] = useState<ProjectStore | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [zoom, setZoom] = useState<ZoomLevel>("day");
  const [zoomValue, setZoomValue] = useState(50); // timeline column width, 0..100 within the level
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

  const run = (fn: (s: ProjectStore) => Promise<void>) => () => {
    if (store) fn(store).catch(report);
  };

  const onNew = run(async (s) => {
    const p = await s.createProject("Untitled project");
    await refresh(s, p.id);
  });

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

  const onImport = run(async (s) => {
    const bundle = await openBundleFromFile();
    if (!bundle) return;
    const p = await s.importProject(bundle);
    await refresh(s, p.id);
  });

  return (
    <div className="app">
      <header className="toolbar">
        <span className="brand">GanttDammit</span>

        <select
          aria-label="Project"
          value={currentId ?? ""}
          onChange={(e) => setCurrentId(e.target.value)}
        >
          {projects.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </select>

        {current && (
          <input
            key={current.id + current.name}
            className="project-name"
            aria-label="Project name"
            defaultValue={current.name}
            onBlur={(e) => onRename(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          />
        )}

        <button onClick={onNew}>New</button>
        <button onClick={onDelete} disabled={!current}>Delete</button>
        <span className="sep" />
        <button
          title={`Undo (${undoKey})`}
          aria-label="Undo"
          disabled={!history.canUndo}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => chartApi?.undo()}
        >
          ↶ Undo
        </button>
        <button
          title={`Redo (${redoKey})`}
          aria-label="Redo"
          disabled={!history.canRedo}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => chartApi?.redo()}
        >
          Redo ↷
        </button>
        <span className="sep" />
        <span className="sep" />
        <button onClick={onImport}>Import…</button>
        <button onClick={onExport} disabled={!current}>Export…</button>
        <span className="spacer" />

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
            onChange={(e) => setZoomValue(Number(e.target.value))}
          />
        </div>
      </header>

      {error && (
        <div className="error" role="alert">
          {error}
          <button onClick={() => setError(null)}>Dismiss</button>
        </div>
      )}

      <main className="chart">
        {store && currentId ? (
          <Chart
            key={currentId}
            store={store}
            projectId={currentId}
            zoomLevel={zoom}
            zoomValue={zoomValue}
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
