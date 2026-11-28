import { useEffect, useRef, useState } from "react";
import { Gantt, escapeHTML, type GanttStatic } from "dhtmlx-gantt";
import "dhtmlx-gantt/codebase/dhtmlxgantt.css";
import type { ProjectStore } from "../data";
import { newId } from "../data";
import {
  DATE_FORMAT,
  ganttLinkToRow,
  ganttTaskToRow,
  isRoot,
  rowToGanttLink,
  rowToGanttTask,
} from "./mapping";
import { installQuickEntry } from "./quickEntry";
import { installHierarchy, type HierarchyApi } from "./hierarchy";
import { rowActionsColumn } from "./rowActions";
import { installElbowLinks } from "./elbowLinks";
import { applyTimelineZoom, type ZoomLevel, type ZoomValue } from "./timelineZoom";

export type { ZoomLevel, ZoomValue } from "./timelineZoom";
export type { HierarchyApi } from "./hierarchy";

interface Props {
  store: ProjectStore;
  projectId: string;
  zoomLevel: ZoomLevel;
  zoomValue: ZoomValue;
  onError: (e: unknown) => void;
  /** Receives indent/outdent controls for the toolbar once the chart exists. */
  onReady?: (api: HierarchyApi | null) => void;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Owns one dhtmlx Gantt instance. Vocabulary used throughout:
 *   tasklist = left-hand grid of task names
 *   timeline = right-hand area with the task bars
 *
 * Every edit (add, rename, drag, resize, link, delete) goes through the
 * DataProcessor to the ProjectStore and is persisted immediately.
 */
export function GanttChart({ store, projectId, zoomLevel, zoomValue, onError, onReady }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const ganttRef = useRef<GanttStatic | null>(null);
  const projectIdRef = useRef(projectId);
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;
  const [ready, setReady] = useState(false);

  // ---- create the instance once ------------------------------------------
  useEffect(() => {
    const gantt = Gantt.getGanttInstance();
    ganttRef.current = gantt;

    gantt.config.date_format = DATE_FORMAT;
    gantt.config.order_branch = true; // drag rows to reorder
    gantt.config.order_branch_free = true; // ...including across parents
    gantt.config.open_tree_initially = true;
    // Grow the timeline's date range when a task is added/moved outside it;
    // otherwise e.g. "[11/20, 5]" typed today produces an invisible bar.
    gantt.config.fit_tasks = true;
    // Templates are raw HTML — never let task names (or owners) inject markup.
    gantt.config.columns = [
      { name: "text", label: "Task", tree: true, width: "*", resize: true,
        template: (t: any) =>
          escapeHTML(String(t.text ?? "")) +
          (t.owner ? `<span class="gd-owner" title="Owner">${escapeHTML(String(t.owner))}</span>` : "") },
    ];
    gantt.templates.task_text = (_s, _e, t) => escapeHTML(String(t.text ?? ""));

    gantt.config.grid_width = 300;
    const hierarchy = installHierarchy(gantt);
    const entry = installQuickEntry(gantt, hierarchy);
    gantt.config.columns.push(rowActionsColumn(gantt, hierarchy, entry) as any);
    // the row menu is a bit shorter than a row
    containerRef.current!.style.setProperty("--gd-row-h", `${gantt.config.row_height}px`);

    // Tasks arrive with UUIDs already (quickEntry assigns them). Links, and
    // anything else gantt creates itself, get a temp id we swap for a UUID.
    const idMap = new Map<string | number, string>();
    const real = (id: string | number) => idMap.get(id) ?? String(id);
    const claimId = (id: string | number) => {
      if (UUID.test(String(id))) return { id: String(id), swapped: false };
      const fresh = newId();
      idMap.set(id, fresh);
      return { id: fresh, swapped: true };
    };

    const persistTask = async (action: string, data: any, id: string | number) => {
      if (action === "delete") return store.deleteTask(real(id));
      const claimed = action === "create" ? claimId(id) : { id: real(id), swapped: false };
      await store.saveTask(
        ganttTaskToRow(gantt, data, {
          id: claimed.id,
          projectId: projectIdRef.current,
          parentId: isRoot(data.parent) ? null : real(data.parent),
          sortOrder: gantt.isTaskExists(id) ? gantt.getTaskIndex(id) : 0,
          isOpen: gantt.isTaskExists(id) ? !!gantt.getTask(id).$open : undefined,
        }),
      );
      return claimed.swapped ? { tid: claimed.id } : undefined;
    };

    const persistLink = async (action: string, data: any, id: string | number) => {
      if (action === "delete") return store.deleteLink(real(id));
      const claimed = action === "create" ? claimId(id) : { id: real(id), swapped: false };
      await store.saveLink(
        ganttLinkToRow(data, {
          id: claimed.id,
          projectId: projectIdRef.current,
          source: real(data.source),
          target: real(data.target),
        }),
      );
      return claimed.swapped ? { tid: claimed.id } : undefined;
    };

    gantt.createDataProcessor(async (entity: string, action: string, data: any, id: string | number) => {
      try {
        if (entity === "task") return await persistTask(action, data, id);
        if (entity === "link") return await persistLink(action, data, id);
      } catch (e) {
        onErrorRef.current(e);
        throw e;
      }
    });

    // Remember expanded/collapsed parents.
    gantt.attachEvent("onTaskOpened", (id: string | number) => gantt.updateTask(id));
    gantt.attachEvent("onTaskClosed", (id: string | number) => gantt.updateTask(id));

    // After a drag-reorder in the tasklist, re-save siblings so every sort_order is right.
    gantt.attachEvent("onRowDragEnd", (id: string | number) => {
      const parent = gantt.getParent(id);
      for (const sib of gantt.getChildren(parent)) gantt.updateTask(sib);
    });

    gantt.init(containerRef.current!);
    installElbowLinks(gantt); // link layers only exist once the timeline is initialised
    if (import.meta.env.DEV) (window as any).__gantt = gantt; // devtools/e2e handle
    setReady(true);
    onReadyRef.current?.(hierarchy);

    return () => {
      onReadyRef.current?.(null);
      setReady(false);
      ganttRef.current = null;
      hierarchy.dispose();
      gantt.destructor();
    };
  }, [store]);

  // ---- (re)load whenever the project changes --------------------------------
  useEffect(() => {
    const gantt = ganttRef.current;
    if (!ready || !gantt) return;
    projectIdRef.current = projectId;
    let cancelled = false;
    store
      .loadProject(projectId)
      .then(({ tasks, links }) => {
        if (cancelled) return;
        gantt.ext.inlineEditors.hide();
        gantt.clearAll();
        gantt.parse({ data: tasks.map(rowToGanttTask), links: links.map(rowToGanttLink) });
      })
      .catch((e) => onErrorRef.current(e));
    return () => {
      cancelled = true;
    };
  }, [ready, store, projectId]);

  // ---- timeline zoom -------------------------------------------------------
  useEffect(() => {
    const gantt = ganttRef.current;
    if (ready && gantt) applyTimelineZoom(gantt, zoomLevel, zoomValue);
  }, [ready, zoomLevel, zoomValue]);

  return <div ref={containerRef} className="gantt-container" />;
}
