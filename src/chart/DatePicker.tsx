import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { isWorkday } from "../model/calendar";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DOW = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

type View = "days" | "months" | "years";

/**
 * A small calendar popup. Days view by default; click the title to step out
 * to months, then years (12 at a time), and click to step back in. ‹ › move by
 * a month / a year / 12 years depending on the view. Positioned (fixed) under
 * `anchor`, flipping above it if there's no room below.
 */
export function DatePicker(props: { value: Date; anchor: DOMRect; onPick: (d: Date) => void; onClose: () => void }) {
  const { value, anchor, onPick, onClose } = props;
  const [view, setView] = useState<View>("days");
  const [cursor, setCursor] = useState(new Date(value.getFullYear(), value.getMonth(), 1));
  const [pos, setPos] = useState({ left: anchor.left, top: anchor.bottom + 4 });
  const ref = useRef<HTMLDivElement>(null);
  const today = new Date();

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const h = el.offsetHeight, w = el.offsetWidth;
    const top = anchor.bottom + 4 + h > window.innerHeight ? Math.max(4, anchor.top - 4 - h) : anchor.bottom + 4;
    const left = Math.max(4, Math.min(anchor.right - w, window.innerWidth - w - 4));
    setPos({ left, top });
  }, [anchor]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      if (view === "days") onClose();
      else setView(view === "years" ? "months" : "days");
    };
    document.addEventListener("keydown", key, true);
    return () => document.removeEventListener("keydown", key, true);
  }, [view, onClose]);

  const y = cursor.getFullYear(), m = cursor.getMonth();
  const decade = Math.floor(y / 12) * 12;
  const step = (dir: 1 | -1) =>
    setCursor(
      view === "days" ? new Date(y, m + dir, 1) : view === "months" ? new Date(y + dir, m, 1) : new Date(y + 12 * dir, m, 1),
    );
  const title = view === "days" ? `${MONTHS[m]} ${y}` : view === "months" ? String(y) : `${decade} – ${decade + 11}`;

  let body: React.ReactNode;
  if (view === "days") {
    const lead = (new Date(y, m, 1).getDay() + 6) % 7; // Monday first
    const cells = Array.from({ length: 42 }, (_, i) => new Date(y, m, 1 - lead + i));
    body = (
      <div className="dp-days">
        {DOW.map((d) => (
          <span key={d} className="dp-dow">{d}</span>
        ))}
        {cells.map((d) => (
          <button
            key={d.getTime()}
            type="button"
            className={`dp-day${d.getMonth() !== m ? " other" : ""}${sameDay(d, today) ? " today" : ""}${sameDay(d, value) ? " selected" : ""}${!isWorkday(d) ? " weekend" : ""}`}
            onClick={() => onPick(d)}
          >
            {d.getDate()}
          </button>
        ))}
      </div>
    );
  } else if (view === "months") {
    body = (
      <div className="dp-grid">
        {MONTHS.map((name, i) => (
          <button
            key={name}
            type="button"
            className={`dp-cell${i === value.getMonth() && y === value.getFullYear() ? " selected" : ""}${i === today.getMonth() && y === today.getFullYear() ? " today" : ""}`}
            onClick={() => {
              setCursor(new Date(y, i, 1));
              setView("days");
            }}
          >
            {name.slice(0, 3)}
          </button>
        ))}
      </div>
    );
  } else {
    body = (
      <div className="dp-grid">
        {Array.from({ length: 12 }, (_, i) => decade + i).map((yr) => (
          <button
            key={yr}
            type="button"
            className={`dp-cell${yr === value.getFullYear() ? " selected" : ""}${yr === today.getFullYear() ? " today" : ""}`}
            onClick={() => {
              setCursor(new Date(yr, m, 1));
              setView("months");
            }}
          >
            {yr}
          </button>
        ))}
      </div>
    );
  }

  return (
    <div className="gd-editor dp" ref={ref} style={{ left: pos.left, top: pos.top }} role="dialog" aria-label="Choose a date">
      <div className="dp-head">
        <button type="button" className="dp-nav" aria-label="Previous" onClick={() => step(-1)}>‹</button>
        <button
          type="button"
          className="dp-title"
          title={view === "years" ? "" : view === "days" ? "Choose month" : "Choose year"}
          onClick={() => setView(view === "days" ? "months" : "years")}
        >
          {title}
        </button>
        <button type="button" className="dp-nav" aria-label="Next" onClick={() => step(1)}>›</button>
      </div>
      {body}
      <div className="dp-foot">
        <button type="button" onClick={() => onPick(new Date(today.getFullYear(), today.getMonth(), today.getDate()))}>Today</button>
      </div>
    </div>
  );
}
