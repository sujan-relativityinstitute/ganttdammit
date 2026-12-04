import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { FF, FS, SF, SS, type LinkType } from "../model/project";

/** The four kinds, in the order people reach for them. */
const KINDS: { type: LinkType; label: string; hint: string }[] = [
  { type: FS, label: "Finish → Start", hint: "the usual: one after the other" },
  { type: SS, label: "Start → Start", hint: "start together" },
  { type: FF, label: "Finish → Finish", hint: "finish together" },
  { type: SF, label: "Start → Finish", hint: "rare: finishes once the other starts" },
];

/** The link in plain words, so the lag's sign is never a puzzle. */
export function linkSentence(type: LinkType, lag: number, a: string, b: string): string {
  const own = type === FS || type === SS ? "start" : "finish"; // what the gated task (b) does
  const other = type === FS || type === FF ? "finishes" : "starts"; // what the gating task (a) does
  if (!lag) return `${b} can ${own} once ${a} ${other}.`;
  const n = Math.abs(lag);
  return `${b} can ${own} ${n} working day${n === 1 ? "" : "s"} ${lag > 0 ? "after" : "before"} ${a} ${other}.`;
}

/** "+2", "2", "2d", "-1", "−1 d" → whole working days; anything else → null. */
export function parseLag(text: string): number | null {
  const m = text.trim().replace("−", "-").match(/^([+-]?)\s*(\d{1,4})\s*d?$/i);
  if (!m) return null;
  return (m[1] === "-" ? -1 : 1) * Number(m[2]);
}

const fmtLag = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : "0");

/**
 * A dependency's editor: a small popover by the point clicked on its line. Kind and lag apply as
 * they're changed (each its own undo step); Escape, or a click anywhere else, closes it.
 */
export function LinkEditor(props: {
  x: number; // viewport px: where the line was clicked
  y: number;
  source: string;
  target: string;
  type: LinkType;
  lag: number;
  onType: (t: LinkType) => void;
  onLag: (n: number) => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const { x, y, source, target, type, lag, onType, onLag, onRemove, onClose } = props;
  const ref = useRef<HTMLDivElement>(null);
  const [text, setText] = useState(fmtLag(lag));
  const [bad, setBad] = useState(false);
  useEffect(() => setText(fmtLag(lag)), [lag]);
  // Beside the click, kept inside the window.
  const [pos, setPos] = useState({ left: x + 10, top: y + 10 });
  useLayoutEffect(() => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    const left = Math.max(8, Math.min(x + 10, window.innerWidth - r.width - 8));
    const top = y + 10 + r.height > window.innerHeight - 8 ? Math.max(8, y - 10 - r.height) : y + 10;
    setPos({ left, top });
  }, [x, y]);
  useEffect(() => {
    const away = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    // Next tick, so the click that opened it doesn't close it.
    const t = window.setTimeout(() => document.addEventListener("pointerdown", away, true), 0);
    document.addEventListener("keydown", key, true);
    return () => {
      window.clearTimeout(t);
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("keydown", key, true);
    };
  }, [onClose]);
  const commit = () => {
    const n = parseLag(text);
    if (n === null) {
      setBad(true);
      return;
    }
    setBad(false);
    if (n !== lag) onLag(n);
    else setText(fmtLag(lag));
  };
  return (
    <div ref={ref} className="gd-linkedit" role="dialog" aria-label={`Dependency: ${source} → ${target}`} style={pos}>
      <div className="gd-linkedit-head">
        <span className="gd-linkedit-title" title={`${source} → ${target}`}>
          {source} <span className="arrow">→</span> {target}
        </span>
        <button type="button" className="gd-linkedit-close" aria-label="Close" onClick={onClose}>
          ×
        </button>
      </div>
      <div className="gd-linkedit-kinds" role="radiogroup" aria-label="Kind">
        {KINDS.map((k) => (
          <button
            key={k.type}
            type="button"
            role="radio"
            aria-checked={k.type === type}
            className={k.type === type ? "on" : ""}
            title={k.hint}
            onClick={() => k.type !== type && onType(k.type)}
          >
            {k.label}
          </button>
        ))}
      </div>
      <label className="gd-linkedit-lag">
        <span>Lag</span>
        <button type="button" aria-label="One working day less" onClick={() => onLag(lag - 1)}>
          −
        </button>
        <input
          value={text}
          aria-label="Lag in working days"
          aria-invalid={bad}
          className={bad ? "bad" : ""}
          onChange={(e) => {
            setText(e.target.value);
            setBad(false);
          }}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commit();
            }
          }}
        />
        <button type="button" aria-label="One working day more" onClick={() => onLag(lag + 1)}>
          +
        </button>
        <span className="unit">working days</span>
      </label>
      <p className="gd-linkedit-say">{bad ? "A whole number of working days: +2 waits, −1 overlaps." : linkSentence(type, lag, source, target)}</p>
      <button type="button" className="gd-linkedit-remove" onClick={onRemove}>
        Remove dependency
      </button>
    </div>
  );
}
