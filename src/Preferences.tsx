import { DATE_FORMATS, DATE_FORMAT_IDS, type DateFormatId } from "./entry/dateFormat";
import { useEffect, useRef, useState } from "react";
import { DEFAULT_WORK_WEEK, setHolidays, setWorkWeek, type WorkWeek } from "./model/calendar";

const KEY = "gd.workweek";

/** A cog outline: 8 flat-topped teeth around a ring (so it can't be mistaken for the theme toggle's sun). */
const COG = (() => {
  const teeth = 8, rOut = 6.6, rIn = 5, half = Math.PI / teeth;
  const pt = (r: number, a: number) => `${(8 + r * Math.cos(a)).toFixed(2)} ${(8 + r * Math.sin(a)).toFixed(2)}`;
  let d = "";
  for (let i = 0; i < teeth; i++) {
    const a = (i * 2 * Math.PI) / teeth;
    d += `${i ? "L" : "M"} ${pt(rIn, a - half * 0.95)} L ${pt(rOut, a - half * 0.5)} L ${pt(rOut, a + half * 0.5)} L ${pt(rIn, a + half * 0.95)} `;
  }
  return d + "Z";
})();
const DAYS: [number, string][] = [[1, "Mon"], [2, "Tue"], [3, "Wed"], [4, "Thu"], [5, "Fri"], [6, "Sat"], [0, "Sun"]];

/** The saved working week (Mon–Fri by default), applied to the scheduling maths. */
export function loadWorkWeek(): WorkWeek {
  let w: WorkWeek = DEFAULT_WORK_WEEK;
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (Array.isArray(v) && v.length === 7 && v.some(Boolean)) w = v.map(Boolean);
  } catch {
    /* default */
  }
  setWorkWeek(w);
  return w;
}

/** View switches, each on by default and remembered in this browser. */
export type ViewOption = "gridlines" | "fadeDaysOff" | "ownerPills";
const VIEW_KEYS: Record<ViewOption, string> = { gridlines: "gd.gridlines", fadeDaysOff: "gd.fadeDaysOff", ownerPills: "gd.ownerPills" };
export function loadView(): Record<ViewOption, boolean> {
  const on = (k: ViewOption) => {
    try {
      return localStorage.getItem(VIEW_KEYS[k]) !== "off";
    } catch {
      return true;
    }
  };
  return { gridlines: on("gridlines"), fadeDaysOff: on("fadeDaysOff"), ownerPills: on("ownerPills") };
}
const VIEW_ROWS: { id: ViewOption; title: string; note: string }[] = [
  { id: "gridlines", title: "Gridlines", note: "Day and row lines, day-off shading" },
  { id: "fadeDaysOff", title: "Lighter bars on days off", note: "Over weekends and holidays" },
  { id: "ownerPills", title: "Owner pills", note: "Owner beside each task name" },
];

/** A holiday as stored and edited: dates as "YYYY-MM-DD". */
export interface HolidayRow {
  id: string;
  name: string;
  start: string;
  end: string;
}
const HOL_KEY = "gd.holidays";
const fromIso = (s: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
};
/** Apply holidays to the scheduling maths (rows with a missing date are ignored). */
function applyHolidays(rows: HolidayRow[]) {
  setHolidays(
    rows.flatMap((r) => {
      const a = fromIso(r.start), b = fromIso(r.end || r.start);
      return a && b ? [{ id: r.id, name: r.name, start: a, end: b }] : [];
    }),
  );
}
/** The saved holidays, applied to the scheduling maths. */
export function loadHolidays(): HolidayRow[] {
  let rows: HolidayRow[] = [];
  try {
    const v = JSON.parse(localStorage.getItem(HOL_KEY) ?? "[]");
    if (Array.isArray(v)) rows = v.filter((r) => r && typeof r.start === "string");
  } catch {
    /* none */
  }
  applyHolidays(rows);
  return rows;
}
/** What the chart re-settles on: the holidays' dates (not their names). */
export const holidaysKey = (rows: HolidayRow[]) => rows.map((r) => `${r.start}~${r.end}`).join(",");

const STEP_KEY = "gd.progressStep";
export const PROGRESS_STEPS = [5, 10, 20, 25] as const;
/** Progress handle step in percent: 10 by default, 5–25. */
export function loadProgressStep(): number {
  try {
    const v = Number(localStorage.getItem(STEP_KEY));
    return (PROGRESS_STEPS as readonly number[]).includes(v) ? v : 10;
  } catch {
    return 10;
  }
}

const INSERT_KEY = "gd.insertKey";
/** Letters that can be the insert hotkey (none clash with other shortcuts). */
export const INSERT_KEYS = ["i", "n", "a", "o"] as const;
export function loadInsertKey(): string {
  try {
    const v = localStorage.getItem(INSERT_KEY);
    return v !== null && (v === "" || (INSERT_KEYS as readonly string[]).includes(v)) ? v : "i";
  } catch {
    return "i";
  }
}

const DAYS_KEY = "gd.newTaskDays";
/** Length of a new task in working days: 5 by default, any whole number from 1. */
export function loadNewTaskDays(): number {
  try {
    const v = Number(localStorage.getItem(DAYS_KEY));
    return Number.isInteger(v) && v >= 1 && v <= 999 ? v : 5;
  } catch {
    return 5;
  }
}

const UNDO_KEY = "gd.undoLevels";
/** Undo levels: 30 by default, any whole number from 1 to 999. */
export function loadUndoLevels(): number {
  try {
    const v = Number(localStorage.getItem(UNDO_KEY));
    return Number.isInteger(v) && v >= 1 && v <= 999 ? v : 30;
  } catch {
    return 30;
  }
}

const DATEFMT_KEY = "gd.dateFormat";
/** Date format: 11/29/2026 (US) by default. */
export function loadDateFormat(): DateFormatId {
  try {
    const v = localStorage.getItem(DATEFMT_KEY) as DateFormatId | null;
    return v && DATE_FORMATS[v] ? v : "mdy";
  } catch {
    return "mdy";
  }
}

type Category = "general" | "schedule" | "editing" | "view";
const CATEGORIES: { id: Category; label: string }[] = [
  { id: "general", label: "General" },
  { id: "schedule", label: "Schedule" },
  { id: "editing", label: "Editing" },
  { id: "view", label: "View" },
];

/**
 * Preferences: a ⚙ button with a panel. Categories down the left switch on
 * hover (or click); the chosen category's settings sit on the right.
 *   Schedule: which days are working days (durations and lags count them).
 *   Holidays: any number of named date ranges that are days off too.
 *   View: timeline gridlines on or off.
 */
export function Preferences(props: {
  workWeek: WorkWeek;
  onChange: (w: WorkWeek) => void;
  holidays: HolidayRow[];
  onHolidays: (rows: HolidayRow[]) => void;
  view: Record<ViewOption, boolean>;
  onView: (v: Record<ViewOption, boolean>) => void;
  progressStep: number;
  onProgressStep: (n: number) => void;
  insertKey: string;
  onInsertKey: (k: string) => void;
  newTaskDays: number;
  onNewTaskDays: (n: number) => void;
  undoLevels: number;
  onUndoLevels: (n: number) => void;
  dateFormat: DateFormatId;
  onDateFormat: (f: DateFormatId) => void;
}) {
  const { workWeek, onChange, holidays, onHolidays, view, onView, progressStep, onProgressStep, insertKey, onInsertKey, newTaskDays, onNewTaskDays, undoLevels, onUndoLevels, dateFormat, onDateFormat } = props;
  const [open, setOpen] = useState(false);
  const [cat, setCat] = useState<Category>("general");
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  const toggleDay = (day: number) => {
    const next = workWeek.map((on, i) => (i === day ? !on : on));
    if (!next.some(Boolean)) return; // keep at least one working day
    setWorkWeek(next);
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      /* a per-viewer preference */
    }
    onChange(next);
  };
  const setOption = (k: ViewOption, on: boolean) => {
    try {
      localStorage.setItem(VIEW_KEYS[k], on ? "on" : "off");
    } catch {
      /* a per-viewer preference */
    }
    onView({ ...view, [k]: on });
  };
  const count = workWeek.filter(Boolean).length;
  const saveHolidays = (rows: HolidayRow[]) => {
    applyHolidays(rows);
    try {
      localStorage.setItem(HOL_KEY, JSON.stringify(rows));
    } catch {
      /* a per-viewer preference */
    }
    onHolidays(rows);
  };
  const editHoliday = (id: string, patch: Partial<HolidayRow>) =>
    saveHolidays(
      holidays.map((r) => {
        if (r.id !== id) return r;
        const next = { ...r, ...patch };
        // An end before the start follows the start (a one-day holiday).
        if (next.start && next.end && next.end < next.start) next.end = next.start;
        if (patch.start && !r.end) next.end = patch.start;
        return next;
      }),
    );
  const addHoliday = () => {
    const today = new Date();
    const iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
    saveHolidays([...holidays, { id: crypto.randomUUID(), name: "", start: iso, end: iso }]);
    requestAnimationFrame(() => (document.querySelector(".prefs-hol-row:last-child .prefs-hol-name") as HTMLInputElement | null)?.focus());
  };

  return (
    <div className="prefs" ref={root}>
      <button
        type="button"
        className="icon-btn"
        title="Preferences"
        aria-label="Preferences"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" aria-hidden="true">
          <path d={COG} />
          <circle cx="8" cy="8" r="2" />
        </svg>
      </button>
      {open && (
        <div className="prefs-panel" role="dialog" aria-label="Preferences">
          <nav className="prefs-cats" aria-label="Categories">
            <div className="prefs-title">Preferences</div>
            {CATEGORIES.map((c) => (
              <button
                key={c.id}
                type="button"
                className={`prefs-cat${cat === c.id ? " on" : ""}`}
                aria-current={cat === c.id}
                onMouseEnter={() => setCat(c.id)}
                onFocus={() => setCat(c.id)}
                onClick={() => setCat(c.id)}
              >
                {c.label}
              </button>
            ))}
          </nav>
          <div className="prefs-body">
            {cat === "general" && (
              <section aria-label="General" className="prefs-rows">
                <label className="prefs-row">
                  <span>
                    <span className="prefs-row-title">Date format</span>
                    <span className="prefs-row-note">Typed dates follow this order too</span>
                  </span>
                  <select
                    className="prefs-select"
                    aria-label="Date format"
                    value={dateFormat}
                    onChange={(e) => {
                      const f = e.target.value as DateFormatId;
                      try {
                        localStorage.setItem(DATEFMT_KEY, f);
                      } catch {
                        /* a per-viewer preference */
                      }
                      onDateFormat(f);
                    }}
                  >
                    {DATE_FORMAT_IDS.map((f) => (
                      <option key={f} value={f}>
                        {DATE_FORMATS[f].full(new Date())}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="prefs-row">
                  <span>
                    <span className="prefs-row-title">Undo levels</span>
                    <span className="prefs-row-note">Steps ⌘Z can go back</span>
                  </span>
                  <input
                    className="prefs-select prefs-num"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={999}
                    step={1}
                    aria-label="Undo levels"
                    defaultValue={undoLevels}
                    onChange={(e) => {
                      const n = Number(e.target.value);
                      if (!Number.isInteger(n) || n < 1 || n > 999) return;
                      try {
                        localStorage.setItem(UNDO_KEY, String(n));
                      } catch {
                        /* a per-viewer preference */
                      }
                      onUndoLevels(n);
                    }}
                    onBlur={(e) => {
                      e.target.value = String(undoLevels);
                    }}
                  />
                </label>
              </section>
            )}
            {cat === "schedule" && (
              <section aria-label="Schedule">
                <div className="prefs-label">Working days</div>
                <div className="prefs-days" role="group" aria-label="Working days">
                  {DAYS.map(([d, name]) => (
                    <button
                      key={d}
                      type="button"
                      className={workWeek[d] ? "on" : ""}
                      aria-pressed={workWeek[d]}
                      title={workWeek[d] ? `${name}: working day` : `${name}: day off`}
                      onClick={() => toggleDay(d)}
                    >
                      {name}
                    </button>
                  ))}
                </div>
                <p className="prefs-note">Durations and lags count working days only ({count} a week).</p>
                <div className="prefs-label prefs-label-gap">Holidays</div>
                <p className="prefs-note prefs-note-top">Days off, not counted in durations.</p>
                {holidays.length > 0 && (
                  <div className="prefs-hols">
                    {holidays.map((h) => (
                      <div key={h.id} className="prefs-hol-row">
                        <input
                          className="prefs-hol-name"
                          placeholder="Name, e.g. Chinese NY"
                          value={h.name}
                          aria-label="Holiday name"
                          onChange={(e) => editHoliday(h.id, { name: e.target.value })}
                        />
                        <input type="date" value={h.start} aria-label="First day" title="First day" onChange={(e) => editHoliday(h.id, { start: e.target.value })} />
                        <span className="prefs-hol-to">–</span>
                        <input type="date" value={h.end} aria-label="Last day" title="Last day" onChange={(e) => editHoliday(h.id, { end: e.target.value })} />
                        <button type="button" className="prefs-hol-del" title="Remove holiday" aria-label="Remove holiday" onClick={() => saveHolidays(holidays.filter((r) => r.id !== h.id))}>
                          ×
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                <button type="button" className="prefs-hol-add" onClick={addHoliday}>
                  + Add holiday
                </button>
              </section>
            )}
            {cat === "editing" && (
              <section aria-label="Editing" className="prefs-rows">
                <label className="prefs-row">
                  <span>
                    <span className="prefs-row-title">New task length</span>
                    <span className="prefs-row-note">In working days</span>
                  </span>
                  <input
                    className="prefs-select prefs-num"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={999}
                    step={1}
                    aria-label="New task length in days"
                    defaultValue={newTaskDays}
                    onChange={(e) => {
                      const n = Number(e.target.value);
                      if (!Number.isInteger(n) || n < 1 || n > 999) return;
                      try {
                        localStorage.setItem(DAYS_KEY, String(n));
                      } catch {
                        /* a per-viewer preference */
                      }
                      onNewTaskDays(n);
                    }}
                    onBlur={(e) => {
                      e.target.value = String(newTaskDays); // drop anything that isn't a whole number
                    }}
                  />
                </label>
                <label className="prefs-row">
                  <span>
                    <span className="prefs-row-title">Progress steps</span>
                    <span className="prefs-row-note">Per drag step of the triangle</span>
                  </span>
                  <select
                    className="prefs-select"
                    aria-label="Progress steps"
                    value={progressStep}
                    onChange={(e) => {
                      const n = Number(e.target.value);
                      try {
                        localStorage.setItem(STEP_KEY, String(n));
                      } catch {
                        /* a per-viewer preference */
                      }
                      onProgressStep(n);
                    }}
                  >
                    {PROGRESS_STEPS.map((n) => (
                      <option key={n} value={n}>
                        {n}%
                      </option>
                    ))}
                  </select>
                </label>
                <label className="prefs-row">
                  <span>
                    <span className="prefs-row-title">Insert task hotkey</span>
                    <span className="prefs-row-note">Adds a task after the selection (Insert too)</span>
                  </span>
                  <select
                    className="prefs-select"
                    aria-label="Insert task hotkey"
                    value={insertKey}
                    onChange={(e) => {
                      try {
                        localStorage.setItem(INSERT_KEY, e.target.value);
                      } catch {
                        /* a per-viewer preference */
                      }
                      onInsertKey(e.target.value);
                    }}
                  >
                    {INSERT_KEYS.map((k) => (
                      <option key={k} value={k}>
                        {k.toUpperCase()}
                      </option>
                    ))}
                    <option value="">Off</option>
                  </select>
                </label>
              </section>
            )}
            {cat === "view" && (
              <section aria-label="View" className="prefs-rows">
                {VIEW_ROWS.map((r) => (
                  <label key={r.id} className="prefs-row">
                    <span>
                      <span className="prefs-row-title">{r.title}</span>
                      <span className="prefs-row-note">{r.note}</span>
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={view[r.id]}
                      aria-label={r.title}
                      className={`prefs-switch${view[r.id] ? " on" : ""}`}
                      onClick={() => setOption(r.id, !view[r.id])}
                    >
                      <span />
                    </button>
                  </label>
                ))}
              </section>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
