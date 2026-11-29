import { useEffect, useRef, useState } from "react";
import { DEFAULT_WORK_WEEK, setWorkWeek, type WorkWeek } from "./model/calendar";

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

/**
 * Preferences: a ⚙ button with a small panel. For now it holds the scheduling
 * rules: which days are working days. Durations and dependency lags count
 * working days, and tasks start on them.
 */
export function Preferences(props: { workWeek: WorkWeek; onChange: (w: WorkWeek) => void }) {
  const { workWeek, onChange } = props;
  const [open, setOpen] = useState(false);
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

  const toggle = (day: number) => {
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
  const count = workWeek.filter(Boolean).length;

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
          <div className="prefs-title">Preferences</div>
          <div className="prefs-label">Working days</div>
          <div className="prefs-days" role="group" aria-label="Working days">
            {DAYS.map(([d, name]) => (
              <button
                key={d}
                type="button"
                className={workWeek[d] ? "on" : ""}
                aria-pressed={workWeek[d]}
                title={workWeek[d] ? `${name}: working day` : `${name}: day off`}
                onClick={() => toggle(d)}
              >
                {name}
              </button>
            ))}
          </div>
          <p className="prefs-note">
            Durations and dependency lags count working days ({count} a week). With Mon–Fri, 5 days
            started on a Tuesday ends the next Monday. Tasks start on working days, and days off are
            shaded on the timeline.
          </p>
        </div>
      )}
    </div>
  );
}
