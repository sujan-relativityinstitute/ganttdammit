/**
 * Tasks as a table: for copying as spreadsheet rows (⌘C) and for the CSV / Excel exports.
 *
 * Columns: an outline level, the name, then the tasklist's optional columns as chosen and ordered
 * there (or, with none chosen, Start, End, Duration, % Done, Owner). The headers are ones the paste
 * reader (entry/pasteOutline.ts) knows, so a copied table pasted into another project keeps its
 * nesting, dates, lengths and owners; columns it doesn't know (% Done, Target Start…) are skipped.
 */
import { workdaysBetween } from "../model/calendar";
import { endVariance } from "../model/baseline";
import { addDays, inTaskRegion, isMilestone, plannedSpanOf, rollupProgress, spanOf, type Id, type Project } from "../model/project";

export type TableCol = "start" | "duration" | "end" | "pstart" | "pend" | "progress" | "owner" | "variance";
export const DEFAULT_TABLE_COLS: TableCol[] = ["start", "end", "duration", "progress", "owner"];
const LABEL: Record<TableCol, string> = {
  start: "Start",
  end: "End",
  duration: "Duration",
  pstart: "Target Start",
  pend: "Target End",
  progress: "% Done",
  owner: "Owner",
  variance: "Variance",
};

/** A cell: a date, a number (a share shown as a percentage), or text; null is empty. */
export type Cell = { date: Date } | { num: number; pct?: boolean } | { text: string } | null;
export type Table = { header: string[]; body: Cell[][]; levels: number[]; groups: boolean[] };

/** `rows`: task ids in outline order, each with its level (0 = top). */
export function taskTable(p: Project, rows: { id: Id; level: number }[], cols: TableCol[]): Table {
  const use = cols.length ? cols : DEFAULT_TABLE_COLS;
  const hasKids = (id: Id) => Object.values(p.tasks).some((t) => t.parentId === id);
  const body = rows.map(({ id, level }): Cell[] => {
    const t = p.tasks[id];
    const span = spanOf(p, id);
    const cell = (c: TableCol): Cell => {
      switch (c) {
        case "start": return { date: span.start };
        case "end": return { date: isMilestone(p, id) ? span.start : addDays(span.end, -1) };
        case "duration": return { num: isMilestone(p, id) ? 0 : inTaskRegion(p, id, () => workdaysBetween(span.start, span.end)) };
        case "pstart": return { date: plannedSpanOf(p, id).start };
        case "pend": { const ps = plannedSpanOf(p, id); return { date: isMilestone(p, id) ? ps.start : addDays(ps.end, -1) }; }
        case "progress": return { num: Math.round(rollupProgress(p, id) * 100) / 100, pct: true };
        case "owner": return t.owner ? { text: t.owner } : null;
        case "variance": { const v = endVariance(p, id); return v === null ? null : { num: v }; }
      }
    };
    return [{ num: level + 1 }, { text: t.text }, ...use.map(cell)];
  });
  return {
    header: ["Outline level", "Name", ...use.map((c) => LABEL[c])],
    body,
    levels: rows.map((r) => r.level),
    groups: rows.map((r) => hasKids(r.id)),
  };
}

const clean = (s: string) => s.replace(/[\t\r\n]+/g, " ");
const pctText = (n: number) => `${Math.round(n * 100)}%`;

/** Tab-separated text, as spreadsheets paste it; dates in the format the user chose. */
export function tableToTsv(t: Table, fmtDate: (d: Date) => string): string {
  const cell = (c: Cell) => (!c ? "" : "date" in c ? fmtDate(c.date) : "num" in c ? (c.pct ? pctText(c.num) : String(c.num)) : clean(c.text));
  return [t.header.join("\t"), ...t.body.map((r) => r.map(cell).join("\t"))].join("\n");
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** An HTML table, for pasting into an email or a document; names indented by level, groups bold. */
export function tableToHtml(t: Table, fmtDate: (d: Date) => string): string {
  const cell = (c: Cell) => (!c ? "" : "date" in c ? fmtDate(c.date) : "num" in c ? (c.pct ? pctText(c.num) : String(c.num)) : esc(c.text));
  const th = t.header.map((h) => `<th style="text-align:left;padding:2px 10px 2px 0;border-bottom:1px solid #999">${esc(h)}</th>`).join("");
  const rows = t.body
    .map((r, i) => {
      const tds = r
        .map((c, k) => {
          const pad = k === 1 ? `padding-left:${t.levels[i] * 16}px;` : "";
          const bold = k === 1 && t.groups[i] ? "font-weight:bold;" : "";
          const right = c && "num" in c ? "text-align:right;" : "";
          return `<td style="${pad}${bold}${right}padding-right:10px">${cell(c)}</td>`;
        })
        .join("");
      return `<tr>${tds}</tr>`;
    })
    .join("");
  return `<table style="border-collapse:collapse;font-family:sans-serif;font-size:13px"><thead><tr>${th}</tr></thead><tbody>${rows}</tbody></table>`;
}

/** CSV with a byte-order mark (so Excel reads it as UTF-8); ISO dates, which every locale reads. */
export function tableToCsv(t: Table): string {
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const field = (s: string) => (/[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const cell = (c: Cell) => (!c ? "" : "date" in c ? iso(c.date) : "num" in c ? (c.pct ? pctText(c.num) : String(c.num)) : field(c.text));
  return "﻿" + [t.header.map(field).join(","), ...t.body.map((r) => r.map(cell).join(","))].join("\r\n") + "\r\n";
}
