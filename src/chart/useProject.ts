import { useCallback, useEffect, useRef, useState } from "react";
import type { ProjectStore } from "../data";
import { saveDiff, projectFromRows } from "../model/persist";
import { edit, isEmptyDiff, type Draft, type Project } from "../model/project";
import { allIds, enforce } from "../model/schedule";

/**
 * Holds one project's state. `act(fn)` runs an edit on a Draft, swaps in the
 * new state immediately, and writes the diff to the store in order behind the
 * scenes. (Every change goes through here, which is also where undo will hook in.)
 */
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
    <T,>(fn: (d: Draft) => T): T | undefined => {
      const base = ref.current;
      if (!base) return undefined;
      let out: T | undefined;
      const r = edit(base, (d) => {
        out = fn(d);
      });
      const loopAt = (out as { loopAt?: string } | undefined)?.loopAt;
      if (loopAt) loopRef.current(loopAt);
      if (isEmptyDiff(r.diff)) return out;
      ref.current = r.project;
      setProject(r.project);
      persist(r.project, r.diff);
      return out;
    },
    [persist],
  );

  return { project, act, current: () => ref.current };
}
