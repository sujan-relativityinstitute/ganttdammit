/**
 * Paste-to-timeline: turn pasted text into an outline of tasks.
 *
 * Two kinds of text:
 *
 * 1. A list (notes, Word, an email, Markdown): one task per line. Nesting comes from
 *    indentation (spaces or tabs), Markdown headings (# Phase, ## Step), or outline
 *    numbers ("1.", "1.2", "1.2.3") when there's no indentation. Bullets, numbers and
 *    checkboxes are stripped. Each line may carry quick-entry dates, as when typing:
 *    "Assembly [3/1, 2w]".
 *
 * 2. Spreadsheet rows (cells separated by tabs, as Excel, Numbers and Google Sheets copy
 *    them): a header row names the columns (Task / Name, Start, End / Finish, Duration,
 *    Owner / Assignee, Level / Outline level, WBS); without one, columns are guessed from
 *    their contents (dates, lengths, names). Leading empty cells indent a row.
 *
 * The result is plain data; ops.addOutline puts it into the project.
 */
import { parseDate, parseEntry, parseLength, type ParsedEntry } from "./parseEntry";

export interface OutlineRow {
  /** 0 = top of the pasted outline; a row is at most one deeper than the row before it. */
  level: number;
  /** Name and any dates or length, as a quick entry gives them. */
  entry: ParsedEntry;
  owner?: string;
}

export interface Outline {
  rows: OutlineRow[];
  /** "list" or "table", for the confirmation note. */
  kind: "list" | "table";
  /** Rows whose dates or length couldn't be read (they're added with the defaults). */
  unreadable: number;
}

/** Parse pasted text; null when there's nothing to make tasks from. */
export function parseOutline(text: string, today: Date = new Date()): Outline | null {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  if (!lines.some((l) => l.trim())) return null;
  // Cells: a tab between two non-blank stretches of text on a good share of the lines.
  // (A bullet or number followed by a tab, as Word copies lists, isn't a cell.)
  const cellLines = lines
    .map((l) => l.replace(/^\s*(?:[-*+•◦▪▫‣⁃·●○■□–—o§]|\d+[.)]|[a-z][.)])\t/i, "")) // Word: "1.<tab>"; a bare "1<tab>" or "1.2<tab>" is a WBS cell
    .filter((l) => /\S\t+\S/.test(l) || /\t\s*\S/.test(l.replace(/^\t+/, "")));
  const out = cellLines.length >= Math.max(1, lines.filter((l) => l.trim()).length / 2) ? parseTable(lines, today) : parseList(lines, today);
  if (!out.rows.length) return null;
  // A row can only be one level deeper than the one before (the first is at 0).
  let prev = -1;
  for (const r of out.rows) {
    r.level = Math.max(0, Math.min(r.level, prev + 1));
    prev = r.level;
  }
  return out;
}

// ---- lists ---------------------------------------------------------------------------------

const BULLET = /^(?:[-*+•◦▪▫‣⁃·●○■□–—>]|\[[ xX]\])\s+|^[o§]\t/; // Word's plain text uses "·", "o", "§" + tab by level
const NUMBERED = /^(\d+(?:\.\d+)*)[.)]?\s+/; // "1.", "1)", "1.2", "1.2.3"
const LETTERED = /^(?:[a-zA-Z]|[ivxIVX]+)[.)]\s+/; // "a.", "b)", "iv."

function parseList(lines: string[], today: Date): Outline {
  type Raw = { indent: number; heading: number; number: number; text: string };
  const raws: Raw[] = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    const lead = line.match(/^[ \t ]*/)![0];
    const indent = [...lead].reduce((n, c) => n + (c === "\t" ? 4 : 1), 0);
    let text = line.slice(lead.length).trim();
    let heading = 0, number = 0;
    const h = text.match(/^(#{1,6})\s+/);
    if (h) {
      heading = h[1].length;
      text = text.slice(h[0].length);
    }
    // a bullet, then maybe a checkbox ("- [ ] item")
    for (let k = 0; k < 2; k++) {
      const b = text.match(BULLET);
      if (b) text = text.slice(b[0].length);
    }
    const n = text.match(NUMBERED);
    if (n && !/^\d+\s*[dwm]\b/i.test(text)) {
      number = n[1].split(".").length;
      text = text.slice(n[0].length);
    } else {
      const l = text.match(LETTERED);
      if (l) text = text.slice(l[0].length);
    }
    text = text.replace(/^\*\*(.*)\*\*$/, "$1").replace(/^__(.*)__$/, "$1").trim(); // **bold** headings
    if (text) raws.push({ indent, heading, number, text });
  }
  // Indentation levels: each deeper indent opens a level; going back out returns to the
  // nearest level at or above that indent.
  const indentLevel: number[] = [];
  const stack: number[] = [];
  for (const r of raws) {
    if (r.heading) {
      stack.length = 0;
      indentLevel.push(0);
      continue;
    }
    while (stack.length && stack[stack.length - 1] > r.indent) stack.pop();
    if (!stack.length || stack[stack.length - 1] < r.indent) stack.push(r.indent);
    indentLevel.push(stack.length - 1);
  }
  const indented = raws.some((r, i) => !r.heading && indentLevel[i] > 0);
  const numbered = !indented && raws.some((r) => r.number > 1);
  // Headings nest by their #s (the shallowest used is level 0); lines under a heading sit inside it.
  const headDepths = [...new Set(raws.filter((r) => r.heading).map((r) => r.heading))].sort((a, b) => a - b);
  let under = 0; // levels taken by the headings above the current line
  let unreadable = 0;
  const rows = raws.map((r, i) => {
    let level: number;
    if (r.heading) {
      level = headDepths.indexOf(r.heading);
      under = level + 1;
    } else level = under + (numbered ? Math.max(0, r.number - 1) : indentLevel[i]);
    const entry = parseEntry(r.text, today);
    if (entry.error) unreadable++;
    return { level, entry: entry.name ? entry : { ...entry, name: r.text } };
  });
  return { rows, kind: "list", unreadable };
}

// ---- spreadsheet rows ---------------------------------------------------------------------

type Col = "name" | "start" | "end" | "duration" | "owner" | "level" | "wbs";
const HEADERS: [Col, RegExp][] = [
  ["level", /^(outline\s*)?level$|^indent$/],
  ["wbs", /^(wbs|outline\s*(number|no\.?)|#|no\.?|id)$/],
  ["name", /^(task(\s*name)?|name|activity|item|title|description|summary|work\s*item|deliverable|milestone)$/],
  ["start", /^(start(\s*date)?|begin(s)?|from|planned\s*start|baseline\s*start)$/],
  ["end", /^(end(\s*date)?|finish(\s*date)?|due(\s*date)?|to|until|planned\s*(end|finish)|baseline\s*(end|finish))$/],
  ["duration", /^(duration|days|length|work\s*days|effort|dur\.?)$/],
  ["owner", /^(owner|assignee|assigned(\s*to)?|resource(s|\s*names?)?|who|responsible|lead|person)$/],
];

const cellDate = (raw: string, today: Date) =>
  parseDate(raw.replace(/^(mon|tue|wed|thu|fri|sat|sun)[a-z]*\.?,?\s+/i, "").replace(/\s+\d{1,2}:\d{2}(\s*[ap]m)?$/i, ""), today); // "Mon 1/5/27", "1/5/27 8:00 AM"
const cellLength = (raw: string) => parseLength(raw.replace(/\s*(working|work|business)\s*/i, " ").replace(/\?$/, "").trim()); // "5 days", "5 working days", "5d?"

function splitCells(line: string): string[] {
  return line.split("\t").map((c) => c.trim().replace(/^"([\s\S]*)"$/, "$1").replace(/""/g, '"').trim());
}

function parseTable(lines: string[], today: Date): Outline {
  const all = lines.map(splitCells);
  const width = Math.max(...all.map((r) => r.length));
  // A header row: its cells read as known column names (at least one, and no dates in it).
  let cols: (Col | null)[] | null = null;
  const first = all[0];
  const named = first.map((c) => HEADERS.find(([, re]) => re.test(c.toLowerCase().trim()))?.[0] ?? null);
  if (named.some((c) => c) && !first.some((c) => cellDate(c, today))) cols = named;
  const body = cols ? all.slice(1) : all;
  if (!cols) cols = guessColumns(body, width, today);
  const idx = (c: Col) => cols!.indexOf(c);
  const nameCol = idx("name");
  let unreadable = 0;
  const rows: OutlineRow[] = [];
  for (const cells of body) {
    if (!cells.some((c) => c)) continue;
    // The name: its column, or (an indented outline in the sheet) the first filled cell.
    const lead = cells.findIndex((c) => c);
    let name = nameCol >= 0 ? cells[nameCol] ?? "" : "";
    let level = 0;
    if (!name) {
      name = cells[lead];
      level = Math.max(0, lead - Math.max(0, nameCol));
    }
    if (idx("level") >= 0 && /^\d+$/.test(cells[idx("level")] ?? "")) level = Math.max(0, +cells[idx("level")] - 1); // MS Project's Outline Level starts at 1
    else if (idx("wbs") >= 0 && /^\d+(\.\d+)*$/.test(cells[idx("wbs")] ?? "")) level = cells[idx("wbs")].split(".").length - 1;
    // A name cell can itself carry quick-entry dates.
    const entry: ParsedEntry = parseEntry(name, today);
    if (entry.error) unreadable++;
    if (!entry.name) entry.name = name;
    const get = (c: Col) => (idx(c) >= 0 ? cells[idx(c)] ?? "" : "");
    let bad = false;
    if (get("start")) {
      const d = cellDate(get("start"), today);
      if (d) entry.start = d;
      else bad = true;
    }
    if (get("duration")) {
      const len = cellLength(get("duration"));
      if (len) {
        delete entry.end;
        Object.assign(entry, len);
      } else bad = true;
    } else if (get("end")) {
      const d = cellDate(get("end"), today);
      if (d && (!entry.start || d >= entry.start)) entry.end = d;
      else bad = true;
    }
    if (bad) unreadable++;
    const owner = get("owner");
    if (entry.name) rows.push({ level, entry, owner: owner || undefined });
  }
  return { rows, kind: "table", unreadable };
}

/** No header: dates are Start then End, a column of lengths is Duration, the first text column is the name. */
function guessColumns(body: string[][], width: number, today: Date): (Col | null)[] {
  const cols: (Col | null)[] = Array(width).fill(null);
  const share = (k: number, test: (c: string) => boolean) => {
    const filled = body.map((r) => r[k] ?? "").filter((c) => c);
    return filled.length ? filled.filter(test).length / filled.length : 0;
  };
  const dateCols: number[] = [];
  for (let k = 0; k < width; k++) {
    if (share(k, (c) => !!cellDate(c, today)) >= 0.6) dateCols.push(k);
    else if (share(k, (c) => !!cellLength(c)) >= 0.6 && !cols.includes("duration")) cols[k] = "duration";
  }
  if (dateCols[0] !== undefined) cols[dateCols[0]] = "start";
  if (dateCols[1] !== undefined) cols[dateCols[1]] = "end";
  // The name: the first column that's mostly text (an indented outline may start further right).
  for (let k = 0; k < width; k++) if (!cols[k] && share(k, (c) => /[a-z]/i.test(c)) >= 0.5) { cols[k] = "name"; break; }
  if (!cols.includes("name")) cols[cols.findIndex((c) => !c) >= 0 ? cols.findIndex((c) => !c) : 0] = "name";
  return cols;
}
