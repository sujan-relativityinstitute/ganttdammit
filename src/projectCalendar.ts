import { useCallback, useEffect, useState } from "react";
import type { ProjectStore } from "./data";
import { DEFAULT_WORK_WEEK, defaultCalendar, parseCalendar, type ProjectCalendar } from "./model/calendar";

/**
 * Each project keeps its own working calendar (regions, their working weeks, and holidays),
 * saved with it and carried in its exported file. A project without one (new, or saved before
 * regions) starts from the calendar last edited in this browser, so holidays you've set carry
 * over to new projects; failing that, from the working week and holidays this browser kept in
 * Preferences before calendars moved into projects; failing that, Mon–Fri and no holidays.
 */
const LAST_KEY = "gd.lastCalendar";
const LEGACY_WEEK = "gd.workweek";
const LEGACY_HOLIDAYS = "gd.holidays";

function seedCalendar(): ProjectCalendar {
  try {
    const last = parseCalendar(localStorage.getItem(LAST_KEY));
    if (last) return last;
    const c = defaultCalendar();
    const w = JSON.parse(localStorage.getItem(LEGACY_WEEK) ?? "null");
    if (Array.isArray(w) && w.length === 7 && w.some(Boolean)) c.regions[0].workWeek = w.map(Boolean);
    else c.regions[0].workWeek = [...DEFAULT_WORK_WEEK];
    const h = JSON.parse(localStorage.getItem(LEGACY_HOLIDAYS) ?? "[]");
    if (Array.isArray(h))
      c.holidays = h
        .filter((r) => r && typeof r.start === "string")
        .map((r) => ({ id: String(r.id ?? crypto.randomUUID()), name: String(r.name ?? ""), start: r.start, end: r.end || r.start, regions: [] }));
    return c;
  } catch {
    return defaultCalendar();
  }
}

/** The current project's calendar (null while it loads), and a setter that saves it. */
export function useProjectCalendar(store: ProjectStore | null, projectId: string | null, onError: (e: unknown) => void) {
  const [state, setState] = useState<{ id: string; calendar: ProjectCalendar } | null>(null);

  useEffect(() => {
    if (!store || !projectId) return;
    let cancelled = false;
    store
      .loadCalendar(projectId)
      .then(async (json) => {
        let c = parseCalendar(json);
        if (!c) {
          c = seedCalendar();
          await store.saveCalendar(projectId, JSON.stringify(c));
        }
        if (!cancelled) setState({ id: projectId, calendar: c });
      })
      .catch(onError);
    return () => {
      cancelled = true;
    };
  }, [store, projectId, onError]);

  const setCalendar = useCallback(
    (c: ProjectCalendar) => {
      if (!store || !projectId) return;
      setState({ id: projectId, calendar: c });
      const json = JSON.stringify(c);
      store.saveCalendar(projectId, json).catch(onError);
      try {
        localStorage.setItem(LAST_KEY, json);
      } catch {
        /* only the seed for new projects */
      }
    },
    [store, projectId, onError],
  );

  // Only the calendar of the project on screen (never the previous one's while switching).
  return { calendar: state && state.id === projectId ? state.calendar : null, setCalendar };
}
