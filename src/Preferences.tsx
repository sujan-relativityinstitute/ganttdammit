import { saveThemePref, type ThemePref } from "./theme";
import { DATE_FORMATS, DATE_FORMAT_IDS, type DateFormatId } from "./entry/dateFormat";
import { useEffect, useRef, useState } from "react";
import { type HolidaySpec, type ProjectCalendar, type Region } from "./model/calendar";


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

/** View switches, remembered in this browser; on by default except those in OFF_BY_DEFAULT. */
export type ViewOption = "gridlines" | "fadeDaysOff" | "ownerPills" | "holidayNames" | "hoverDates";
const VIEW_KEYS: Record<ViewOption, string> = { gridlines: "gd.gridlines", fadeDaysOff: "gd.fadeDaysOff", ownerPills: "gd.ownerPills", holidayNames: "gd.holidayNames", hoverDates: "gd.hoverDates" };
const OFF_BY_DEFAULT = new Set<ViewOption>(["hoverDates"]);
export function loadView(): Record<ViewOption, boolean> {
  const on = (k: ViewOption) => {
    try {
      const v = localStorage.getItem(VIEW_KEYS[k]);
      return OFF_BY_DEFAULT.has(k) ? v === "on" : v !== "off";
    } catch {
      return !OFF_BY_DEFAULT.has(k);
    }
  };
  return { gridlines: on("gridlines"), fadeDaysOff: on("fadeDaysOff"), ownerPills: on("ownerPills"), holidayNames: on("holidayNames"), hoverDates: on("hoverDates") };
}
const VIEW_ROWS: { id: ViewOption; title: string; note: string }[] = [
  { id: "gridlines", title: "Gridlines", note: "Day and row lines, day-off shading" },
  { id: "fadeDaysOff", title: "Lighter bars on days off", note: "Over weekends and holidays" },
  { id: "ownerPills", title: "Owner's name in tasklist", note: "Beside each task name" },
  { id: "holidayNames", title: "Holiday names on the timeline", note: "Over the holiday, in its groups' rows" },
  { id: "hoverDates", title: "Dates on hover", note: "A bar's dates and length; a group's total" },
];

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
 *   View: appearance (System / Light / Dark), then timeline switches.
 */
export function Preferences(props: {
  /** The current project's calendar (null while it loads). */
  calendar: ProjectCalendar | null;
  onCalendar: (c: ProjectCalendar) => void;
  view: Record<ViewOption, boolean>;
  theme: ThemePref;
  onTheme: (t: ThemePref) => void;
  /** Row height: Comfortable or Compact (more rows on screen). */
  density: "comfortable" | "compact";
  onDensity: (d: "comfortable" | "compact") => void;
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
  const { calendar, onCalendar, view, onView, progressStep, onProgressStep, insertKey, onInsertKey, newTaskDays, onNewTaskDays, undoLevels, onUndoLevels, dateFormat, onDateFormat, theme, onTheme, density, onDensity } = props;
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

  // ---- Schedule: the project's regions and holidays --------------------------------------
  const regions = calendar?.regions ?? [];
  const holidays = calendar?.holidays ?? [];
  const multi = regions.length > 1;
  const save = (patch: Partial<ProjectCalendar>) => calendar && onCalendar({ ...calendar, ...patch });
  const editRegion = (id: string, patch: Partial<Region>) => save({ regions: regions.map((r) => (r.id === id ? { ...r, ...patch } : r)) });
  const toggleDay = (r: Region, day: number) => {
    const next = r.workWeek.map((on, i) => (i === day ? !on : on));
    if (!next.some(Boolean)) return; // keep at least one working day
    editRegion(r.id, { workWeek: next });
  };
  const addRegion = () => {
    const id = crypto.randomUUID();
    save({ regions: [...regions, { id, name: "", workWeek: [...regions[0].workWeek] }] });
    requestAnimationFrame(() => (document.querySelector(`[data-region="${id}"] .prefs-region-name`) as HTMLInputElement | null)?.focus());
  };
  // A region's own holidays go with it; groups set to it fall back to the default region.
  // A holiday only that region took goes with it; one shared with others just drops it.
  const removeRegion = (id: string) =>
    save({
      regions: regions.filter((r) => r.id !== id),
      holidays: holidays.flatMap((h) => (!h.regions.includes(id) ? [h] : h.regions.length === 1 ? [] : [{ ...h, regions: h.regions.filter((r) => r !== id) }])),
    });
  const setOption = (k: ViewOption, on: boolean) => {
    try {
      localStorage.setItem(VIEW_KEYS[k], on ? "on" : "off");
    } catch {
      /* a per-viewer preference */
    }
    onView({ ...view, [k]: on });
  };
  const saveHolidays = (rows: HolidaySpec[]) => save({ holidays: rows });
  const editHoliday = (id: string, patch: Partial<HolidaySpec>) =>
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
    saveHolidays([...holidays, { id: crypto.randomUUID(), name: "", start: iso, end: iso, regions: [] }]);
    requestAnimationFrame(() => (document.querySelector(".prefs-hol-row:last-child .prefs-hol-name") as HTMLInputElement | null)?.focus());
  };
  const days = (r: Region) => (
    <div className="prefs-days" role="group" aria-label={multi ? `Working days: ${r.name || "region"}` : "Working days"}>
      {DAYS.map(([d, name]) => (
        <button
          key={d}
          type="button"
          className={r.workWeek[d] ? "on" : ""}
          aria-pressed={r.workWeek[d]}
          title={r.workWeek[d] ? `${name}: working day` : `${name}: day off`}
          onClick={() => toggleDay(r, d)}
        >
          {name}
        </button>
      ))}
    </div>
  );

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
            {cat === "schedule" && calendar && (
              <section aria-label="Schedule">
                {!multi ? (
                  <>
                    <div className="prefs-label">Working days</div>
                    {days(regions[0])}
                    <p className="prefs-note">Durations and lags count working days only ({regions[0].workWeek.filter(Boolean).length} a week).</p>
                  </>
                ) : (
                  <>
                    <div className="prefs-label">Regions</div>
                    <p className="prefs-note prefs-note-top">Each with its own working days and holidays. Set a group's region in the tasklist.</p>
                    <div className="prefs-regions">
                      {regions.map((r, i) => (
                        <div key={r.id} className="prefs-region" data-region={r.id}>
                          <div className="prefs-region-head">
                            <input
                              className="prefs-region-name"
                              placeholder={i === 0 ? "Region name, e.g. US" : "Region name, e.g. China"}
                              value={r.name}
                              aria-label="Region name"
                              onChange={(e) => editRegion(r.id, { name: e.target.value })}
                            />
                            {i === 0 ? (
                              <span className="prefs-region-default" title="Tasks not in a group with a region use this one">Default</span>
                            ) : (
                              <button type="button" className="prefs-hol-del" title="Remove region" aria-label="Remove region" onClick={() => removeRegion(r.id)}>
                                ×
                              </button>
                            )}
                          </div>
                          {days(r)}
                        </div>
                      ))}
                    </div>
                  </>
                )}
                <button type="button" className="prefs-region-add" onClick={addRegion}>
                  + Add region
                </button>
                {!multi && <span className="prefs-note prefs-inline-note">For teams with different days off</span>}
                <div className="prefs-label prefs-label-gap">Holidays</div>
                <p className="prefs-note prefs-note-top">Days off, not counted in durations.</p>
                {holidays.length > 0 && (
                  <div className="prefs-hols">
                    {holidays.map((h) => (
                      <div key={h.id} className={`prefs-hol-row${multi ? " multi" : ""}`}>
                        <input
                          className="prefs-hol-name"
                          placeholder="Name, e.g. Chinese NY"
                          value={h.name}
                          aria-label="Holiday name"
                          onChange={(e) => editHoliday(h.id, { name: e.target.value })}
                        />
                        {multi && (
                          <RegionPicker regions={regions} value={h.regions} onChange={(ids) => editHoliday(h.id, { regions: ids })} />
                        )}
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
                <div className="prefs-row">
                  <span>
                    <span className="prefs-row-title">Appearance</span>
                    <span className="prefs-row-note">System follows your computer</span>
                  </span>
                  <span className="prefs-seg" role="radiogroup" aria-label="Appearance">
                    {(["system", "light", "dark"] as const).map((t) => (
                      <button
                        key={t}
                        type="button"
                        role="radio"
                        aria-checked={theme === t}
                        className={theme === t ? "on" : ""}
                        onClick={() => {
                          saveThemePref(t);
                          onTheme(t);
                        }}
                      >
                        {t[0].toUpperCase() + t.slice(1)}
                      </button>
                    ))}
                  </span>
                </div>
                <div className="prefs-row">
                  <span>
                    <span className="prefs-row-title">Row height</span>
                    <span className="prefs-row-note">Compact fits more tasks on screen</span>
                  </span>
                  <span className="prefs-seg" role="radiogroup" aria-label="Row height">
                    {(["comfortable", "compact"] as const).map((d) => (
                      <button key={d} type="button" role="radio" aria-checked={density === d} className={density === d ? "on" : ""} onClick={() => onDensity(d)}>
                        {d[0].toUpperCase() + d.slice(1)}
                      </button>
                    ))}
                  </span>
                </div>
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

/**
 * Which regions take a holiday: a compact button ("All regions", or "CN, TW") that opens a
 * checklist right under it, in place (no floating popup). Ticking "All regions" clears the
 * list; unticking the last region goes back to all.
 */
function RegionPicker({ regions, value, onChange }: { regions: Region[]; value: string[]; onChange: (ids: string[]) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);
  const listed = value.filter((id) => regions.some((r) => r.id === id));
  const label = listed.length ? regions.filter((r) => listed.includes(r.id)).map((r) => r.name || "Unnamed").join(", ") : "All regions";
  const toggle = (id: string) => onChange(listed.includes(id) ? listed.filter((x) => x !== id) : regions.map((r) => r.id).filter((x) => x === id || listed.includes(x)));
  return (
    <div
      className={`prefs-hol-region${open ? " open" : ""}`}
      ref={box}
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.stopPropagation(); // closes this list, not Preferences
          setOpen(false);
        }
      }}
    >
      <button type="button" className="prefs-hol-region-btn" aria-label="Holiday regions" aria-expanded={open} title={`Taken by: ${label}`} onClick={() => setOpen((v) => !v)}>
        <span>{label}</span>
        <svg viewBox="0 0 10 6" aria-hidden="true">
          <path d="M1 1l4 4 4-4" />
        </svg>
      </button>
      {open && (
        <div className="prefs-hol-region-list" role="group" aria-label="Regions taking this holiday">
          <label>
            <input type="checkbox" checked={!listed.length} onChange={() => onChange([])} />
            All regions
          </label>
          {regions.map((r) => (
            <label key={r.id}>
              <input type="checkbox" checked={listed.includes(r.id)} onChange={() => toggle(r.id)} />
              {r.name || "Unnamed"}
            </label>
          ))}
        </div>
      )}
    </div>
  );
}
