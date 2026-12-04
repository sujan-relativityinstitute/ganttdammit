import { useEffect, useMemo, useRef, useState } from "react";
import type { Id } from "../model/project";
import type { Overview, OverviewMilestone } from "../model/overview";
import { colorVar } from "./colors";
import { formatShort } from "../entry/dateFormat";

/**
 * The Overview view (see model/overview.ts): the plan summarised for presenting. Quarters and
 * months across the top, the key-dates strip, one row per top-level group with its contents
 * as bars (done part darker, ✓ when done, % where it fits), milestones in their rows, and a
 * today line. It fits the whole plan across the window; no scrolling sideways.
 */
export const OV = {
  labelW: 190, // the row names
  laneH: 40, // one packed line of bars
  rowPad: 12,
  pad: 20,
};
const DAY = 864e5;
const startOfMonth = (d: Date) => new Date(d.getFullYear(), d.getMonth(), 1);
const addMonths = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth() + n, 1);

/** The months shown: from the first month of the plan to the end of its last. */
export function overviewRange(rm: Overview): { start: Date; end: Date } {
  const start = startOfMonth(rm.start);
  let end = addMonths(startOfMonth(new Date(rm.end.getTime() - 1)), 1);
  if (end <= start) end = addMonths(start, 1);
  return { start, end };
}

let measureCtx: CanvasRenderingContext2D | null = null;
/** Text width in px at the bars' type (13px, 600). */
export function textWidth(text: string, font = "600 13px"): number {
  measureCtx ??= document.createElement("canvas").getContext("2d");
  if (!measureCtx) return text.length * 7.5;
  measureCtx.font = `${font} ${getComputedStyle(document.body).fontFamily}`;
  return measureCtx.measureText(text).width;
}

/** Key-date labels that would collide step down a line (up to 3). */
export function keyDateLines(xs: number[], widths: number[]): number[] {
  const lineEnds: number[] = [];
  return xs.map((x, i) => {
    const left = x - widths[i] / 2, right = x + widths[i] / 2;
    let k = lineEnds.findIndex((e) => e + 12 <= left);
    if (k < 0) k = lineEnds.length < 3 ? lineEnds.length : lineEnds.indexOf(Math.min(...lineEnds));
    lineEnds[k] = right;
    return k;
  });
}

export function OverviewView({ overview, colors }: { overview: Overview; colors: Map<Id, string> }) {
  const root = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(1200);
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  const { start, end } = useMemo(() => overviewRange(overview), [overview]);
  const tlLeft = OV.labelW, tlW = Math.max(200, width - OV.labelW - OV.pad * 2);
  const total = (end.getTime() - start.getTime()) / DAY;
  const X = (d: Date) => tlLeft + ((d.getTime() - start.getTime()) / DAY / total) * tlW;
  const msX = (m: OverviewMilestone) => X(new Date(m.date.getTime() + DAY * 0.75)); // a milestone sits at the end of its day

  // header: quarters and months (narrow months show a letter)
  const months: Date[] = [];
  for (let m = start; m < end; m = addMonths(m, 1)) months.push(m);
  const monthW = tlW / months.length;
  const quarters: { label: string; s: Date; e: Date }[] = [];
  for (const m of months) {
    const label = `Q${Math.floor(m.getMonth() / 3) + 1} ${m.getFullYear()}`;
    const last = quarters[quarters.length - 1];
    if (last?.label === label) last.e = addMonths(m, 1);
    else quarters.push({ label, s: m, e: addMonths(m, 1) });
  }
  const today = new Date();
  const todayIn = today >= start && today < end;

  // key dates: labels staggered down when they'd collide
  const kd = overview.keyDates;
  const kdLabel = (m: OverviewMilestone) => `${m.name}  ${formatShort(m.date)}`;
  const kdX = kd.map(msX);
  const kdLines = keyDateLines(kdX, kd.map((m) => textWidth(kdLabel(m), "400 12px") + (m.pinned ? 64 : 0)));
  const kdH = 34 + (Math.max(0, ...kdLines, 0) + 1) * 18;

  if (!overview.rows.length && !kd.length) return <div className="ov-root ov-empty" ref={root}>Add some tasks, and the overview appears here.</div>;

  return (
    <div className="ov-root" ref={root}>
      <div className="ov-head">
        {quarters.map((q) => (
          <div key={q.label} className="ov-q" style={{ left: X(q.s), width: X(q.e) - X(q.s) }}>{X(q.e) - X(q.s) > 54 ? q.label : ""}</div>
        ))}
        {months.map((m) => (
          <div key={m.getTime()} className="ov-mo" style={{ left: X(m), width: monthW }}>
            {m.toLocaleString(undefined, { month: monthW >= 40 ? "short" : "narrow" })}
          </div>
        ))}
      </div>
      {kd.length > 0 && (
        <div className="ov-kd" style={{ height: kdH }}>
          <div className="ov-kd-label">Key dates</div>
          {kd.map((m, i) => (
            <div key={m.id} className={`ov-pin${m.pinned ? " pinned" : ""}${m.done ? " done" : ""}`} style={{ left: kdX[i], ["--c" as string]: colorVar(colors.get(m.id) ?? "blue") }}>
              <span className="ov-dia" />
              <span className="ov-pin-label" style={{ top: 22 + kdLines[i] * 18 }}>
                {m.name} <b>{formatShort(m.date)}</b>
                {m.pinned && <i> deadline</i>}
              </span>
            </div>
          ))}
        </div>
      )}
      <div className="ov-rows">
        {overview.rows.map((r) => {
          const h = r.lanes * OV.laneH + OV.rowPad * 2;
          return (
            <div key={r.id} className="ov-row" style={{ height: h }}>
              <div className="ov-row-label" style={{ width: OV.labelW - 16 }}>
                <b>{r.name}</b>
                <span>{Math.round(r.progress * 100)}% done</span>
                {r.regions.length > 0 && <span>{r.regions.join(" · ")}</span>}
              </div>
              {r.bars.map((b) => {
                const left = X(b.start), w = Math.max(4, X(b.end) - left);
                const done = b.progress >= 1, pct = `${Math.round(b.progress * 100)}%`;
                // only what fits: the name if there's room, then ✓ / % if there's room after it; else a plain bar (hover: its name)
                const nameW = textWidth(b.name) + 20, markW = done ? 26 : textWidth(pct, "400 11px") + 16;
                const showName = w >= nameW, showMark = showName && w >= nameW + markW;
                return (
                  <div
                    key={b.id}
                    className={`ov-bar${done ? " done" : ""}`}
                    title={showName ? undefined : b.name}
                    style={{ left, width: w, top: OV.rowPad + b.lane * OV.laneH, height: OV.laneH - 10, ["--c" as string]: colorVar(colors.get(b.id) ?? "blue") }}
                  >
                    <span className="ov-fill" style={{ width: `${Math.min(100, b.progress * 100)}%` }} />
                    {showName && <span className={`ov-bar-name${b.progress < 0.5 ? " on-tint" : ""}`}>{b.name}</span>}
                    {showMark && (done ? <span className="ov-check">✓</span> : <span className="ov-pct">{pct}</span>)}
                  </div>
                );
              })}
              {r.milestones.map((m) => (
                <div key={m.id} className={`ov-ms${m.pinned ? " pinned" : ""}${m.done ? " done" : ""}`} style={{ left: msX(m), top: h / 2, ["--c" as string]: colorVar(colors.get(m.id) ?? "blue") }}>
                  <span className="ov-dia" />
                  <span className="ov-ms-label">{m.name}</span>
                </div>
              ))}
            </div>
          );
        })}
        {todayIn && <div className="ov-elapsed" style={{ left: tlLeft, width: X(today) - tlLeft }} />}
        {todayIn && (
          <div className="ov-today" style={{ left: X(today) }}>
            <span>Today</span>
          </div>
        )}
      </div>
      <div className="ov-legend">
        <span><span className="ov-sw" />Filled part: done so far</span>
        <span><span className="ov-check legend">✓</span>Done</span>
        <span><span className="ov-dia legend" />Milestone</span>
        <span><span className="ov-dia legend pinned" />Pinned date (deadline)</span>
      </div>
    </div>
  );
}
