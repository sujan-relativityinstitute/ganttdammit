import { useCallback, useEffect, useRef, useState } from "react";
import type { ProjectStore } from "../data";
import { saveDiff, projectFromRows } from "../model/persist";
import { edit, isEmptyDiff, type Draft, type Project } from "../model/project";
import { allIds, dropGroupLinks, enforce } from "../model/schedule";
import { History } from "../model/history";

/**
 * Holds one project's state. `act(fn)` runs an edit on a Draft, swaps in the
 * new state immediately, and writes the diff to the store in order behind the
 * scenes. Every change goes through here, so this is also where undo/redo lives:
 * each act() is one undo step unless `merge` folds it into the previous one,
 * and `history: false` keeps view-only changes (expand/collapse) out of it.
 */
export interface ActOptions {
  merge?: boolean;
  history?: boolean;
}

export function useProject(
  store: ProjectStore,
  projectId: string,
  onError: (e: unknown) => void,
  onLoop: (taskId: string) => void,
) {
  const [project, setProject] = useState<Project | null>(null);
  const ref = useRef<Project | null>(null);
  const saving = useRef<Promise<void>>(Promise.resolve());
  const errRef = useRef(onError);
  errRef.current = onError;
  const loopRef = useRef(onLoop);
  loopRef.current = onLoop;
  const history = useRef(new History());
  const [historySize, setHistorySize] = useState(history.current.size);

  const persist = useCallback(
    (p: Project, diff: ReturnType<typeof edit>["diff"]) => {
      saving.current = saving.current
        .then(() => saveDiff(store, projectId, p, diff))
        .catch((e) => errRef.current(e));
    },
    [store, projectId],
  );

  useEffect(() => {
    let cancelled = false;
    ref.current = null;
    setProject(null);
    store
      .loadProject(projectId)
      .then(({ tasks, links }) => {
        if (cancelled) return;
        // Data saved before the dependency rules existed may break them: fix once.
        let loopAt: string | undefined;
        const r = edit(projectFromRows(tasks, links), (d) => {
          dropGroupLinks(d); // links on groups (allowed before) aren't any more
          loopAt = enforce(d, allIds(d.project)).loopAt;
        });
        ref.current = r.project;
        setProject(r.project);
        if (!isEmptyDiff(r.diff)) persist(r.project, r.diff);
        if (loopAt) loopRef.current(loopAt);
      })
      .catch((e) => errRef.current(e));
    return () => {
      cancelled = true;
    };
  }, [store, projectId, persist]);

  const act = useCallback(
    <T,>(fn: (d: Draft) => T, opts: ActOptions = {}): T | undefined => {
      const base = ref.current;
      if (!base) return undefined;
      let out: T | undefined;
      const r = edit(base, (d) => {
        out = fn(d);
      });
      const loopAt = (out as { loopAt?: string } | undefined)?.loopAt;
      if (loopAt) loopRef.current(loopAt);
      if (isEmptyDiff(r.diff)) return out;
      if (opts.history !== false) {
        history.current.record(base, r.project, r.diff, opts.merge);
        setHistorySize(history.current.size);
      }
      ref.current = r.project;
      setProject(r.project);
      persist(r.project, r.diff);
      return out;
    },
    [persist],
  );

  const step = useCallback(
    (dir: "undo" | "redo"): boolean => {
      const cur = ref.current;
      if (!cur) return false;
      const r = dir === "undo" ? history.current.undo(cur) : history.current.redo(cur);
      setHistorySize(history.current.size);
      if (!r) return false;
      ref.current = r.project;
      setProject(r.project);
      if (!isEmptyDiff(r.diff)) persist(r.project, r.diff);
      return true;
    },
    [persist],
  );
  const undo = useCallback(() => step("undo"), [step]);
  const redo = useCallback(() => step("redo"), [step]);

  return { project, act, undo, redo, canUndo: historySize.undo > 0, canRedo: historySize.redo > 0, current: () => ref.current };
}
