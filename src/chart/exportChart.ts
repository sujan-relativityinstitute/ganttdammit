import { holidayOn, inRegion, isNarrowDay, isWorkday, workdaysBetween, type ProjectCalendar } from "../model/calendar";
import { SF, SS, addDays, plannedSpanOf, daysBetween, inTaskRegion, isDone, isMilestone, nameWithRegion, regionOf, usesRegions, rollupProgress, spanOf, startOfDay, type Id, type LinkType, type Project, type Row } from "../model/project";
import { formatDate } from "../entry/dateFormat";
import { BRAND_GAP, WORDMARK_FONT, WORDMARK_WEIGHT, logoUrl, wordmark } from "../brand";
import { DAY_OFF_WIDTH, makeAxis, scaleRows, type ZoomLevel } from "./scale";
import { LINK_BEHIND_W, LINK_W, BAR_H, BRACKET_TOP, GHOST_H, GHOST_SKEW, HOL_TAG_TOP, MS_GHOST_RAISE, ghostDrop, milestoneShadow, MS_HALF, MS_SIZE, PIN_RING, ROW_H, bracketPath, lagText, routeLinks, type Box } from "./Chart";
import { holidayTags } from "./holidayTags";
import { criticalPath } from "../model/critical";
import { pinOverrun } from "../model/schedule";
import { baselineOf, endVariance, varianceText } from "../model/baseline";

/**
 * PNG / PDF export: the plan drawn fresh onto a canvas, not a screenshot. Presentation-shaped:
 * about 1600px wide (drawn at 2× for crispness), the whole project span fitted across it
 * (Day, Week or Month headings, whichever fits), task names in a column on the left, in the
 * current theme. Shows the rows as they are (collapsed groups stay collapsed) with the same
 * bars, brackets, diamonds, names beside them, link routing and day-off shading as the timeline. Once the plan uses
 * regions, each group shows its region, in the names column and in its name on the timeline:
 * "Assembly (TW)".
 */
export interface ExportInput {
  name: string;
  project: Project;
  rows: Row[];
  links: { id: string; source: Id; target: Id; type: LinkType }[];
  /** Palette key per task ("blue", …), as on screen. */
  colors: Map<Id, string>;
  /** The default region's id (rows not in a region group use it). */
  defaultRegion: string;
  /** The project's calendar, for holiday names in group rows. */
  calendar: ProjectCalendar;
  /** The tasklist's optional columns, as shown (Start, Duration, End, Progress, Owner). */
  columns: { id: "start" | "duration" | "end" | "pstart" | "pend" | "progress" | "owner" | "variance"; label: string }[];
  /** "Owner's name in tasklist" (Preferences → View): the owner beside each name, unless there's an Owner column. */
  ownerNames: boolean;
}

const WIDTH = 1600; // CSS px; the PNG is twice this
const SCALE = 2;
const PAD = 28;
const TITLE_H = 46;
const HEAD_ROW = 20;
const EXPORT_LOGO = 30; // a little smaller than the toolbar's; the wordmark keeps the toolbar's size
const CELL_PAD = 8;
const NAME_GAP = 9; // a name placed after its bar starts this far past the vertical of a link turning down from it // a column cell's side padding (.gd-cell)

/** Theme colours, read from the page so the export matches light or dark. */
function tokens() {
  const cs = getComputedStyle(document.documentElement);
  const v = (n: string, fb: string) => cs.getPropertyValue(n).trim() || fb;
  return {
    bg: v("--bg", "#ffffff"),
    fg: v("--fg", "#1f2328"),
    muted: v("--muted", "#59636e"),
    border: v("--border", "#d1d9e0"),
    grid: v("--grid", "#eef1f4"),
    weekend: v("--weekend", "#f8f9fb"),
    link: v("--link", "#8a96a3"),
    today: v("--today", "#ee6232"),
    bracket: v("--bracket", "#a3acb6"),
    bracketDone: v("--bracket-selected", "#6e7781"),
    label: v("--task-label", "#737d88"),
    owner: v("--owner-fg", "#4b5259"),
    critical: v("--critical", "#d92d43"),
    palette: (key: string) => v(`--c-${key}`, v("--bar", "#4f7cf7")),
  };
}

/** `a` mixed into `b` (`t` of a), like CSS color-mix in srgb; any CSS colour in, rgb() out. */
function mix(ctx: CanvasRenderingContext2D, a: string, b: string, t: number): string {
  const rgb = (c: string) => {
    ctx.fillStyle = "#000";
    ctx.fillStyle = c; // the canvas normalises any colour to #rrggbb (or rgba())
    const s = String(ctx.fillStyle);
    if (s.startsWith("#")) return [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
    const m = s.match(/[\d.]+/g) ?? ["0", "0", "0"];
    return m.slice(0, 3).map(Number);
  };
  const x = rgb(a), y = rgb(b);
  return `rgb(${x.map((c, i) => Math.round(c * t + y[i] * (1 - t))).join(",")})`;
}

const startOfWeek = (d: Date) => addDays(startOfDay(d), -((d.getDay() + 6) % 7)); // Monday

/** Draws the chart; returns the canvas (WIDTH-ish × as tall as the rows need, at SCALE). */
export async function drawChart(input: ExportInput): Promise<HTMLCanvasElement> {
  await document.fonts?.load(`${WORDMARK_WEIGHT} 10px ${WORDMARK_FONT}`).catch(() => {});
  await document.fonts?.ready;
  const logoImg = await new Promise<HTMLImageElement | null>((done) => {
    const img = new Image();
    img.onload = () => done(img);
    img.onerror = () => done(null); // export without it rather than fail
    img.src = logoUrl;
  });
  const { project: p, rows, links, colors } = input;
  const T = tokens();
  const font = getComputedStyle(document.body).fontFamily;
  const measure = document.createElement("canvas").getContext("2d")!;

  // ---- the names column ---------------------------------------------------------------------
  const nameX = (level: number) => 18 + level * 16; // after the progress dot
  let namesW = 160;
  const showRegions = usesRegions(p);
  const regionTag = (r: Row) => (showRegions && r.isSummary ? nameWithRegion(p, r.task.id, true).slice(r.task.text.length) : ""); // " (TW)"
  const ownerOf = (r: Row) => (input.ownerNames && !input.columns.some((c) => c.id === "owner") ? r.task.owner ?? "" : "");
  const pillW = (owner: string) => {
    measure.font = `400 11px ${font}`;
    return owner ? Math.ceil(measure.measureText(owner).width) + 12 : 0; // padding 6 each side
  };
  for (const r of rows) {
    measure.font = `${r.isSummary ? 700 : 400} 12px ${font}`;
    const own = ownerOf(r);
    namesW = Math.max(namesW, nameX(r.level) + measure.measureText(r.task.text + regionTag(r)).width + 22 + (own ? pillW(own) + 10 : 0));
  }
  namesW = Math.min(input.ownerNames ? 420 : 340, Math.ceil(namesW));

  // ---- optional columns, as in the tasklist: each as wide as its widest value -----------------
  const cellText = (r: Row, id: ExportInput["columns"][number]["id"]): string => {
    const t = r.task, span = spanOf(p, t.id);
    return id === "start" ? formatDate(span.start)
      : id === "end" ? formatDate(addDays(span.end, -1))
      : id === "pstart" ? formatDate(plannedSpanOf(p, t.id).start)
      : id === "pend" ? formatDate(addDays(plannedSpanOf(p, t.id).end, -1))
      : id === "duration" ? (!r.isSummary && t.duration === 0 ? "◆" : `${inTaskRegion(p, t.id, () => workdaysBetween(span.start, span.end))}d`)
      : id === "progress" ? `${Math.round(rollupProgress(p, t.id) * 100)}%`
      : id === "variance" ? varianceText(endVariance(p, t.id))
      : t.owner ?? "";
  };
  const cols = input.columns.map((c) => {
    measure.font = `600 11px ${font}`;
    let w = measure.measureText(c.label).width;
    measure.font = `400 12px ${font}`;
    for (const r of rows) w = Math.max(w, measure.measureText(cellText(r, c.id)).width);
    return { ...c, w: Math.ceil(w) + 2 * CELL_PAD, x: 0 };
  });
  let colX = PAD + namesW;
  for (const c of cols) { c.x = colX; colX += c.w; }
  const colsW = colX - PAD - namesW;

  // ---- time range and scale: the whole project, fitted across -----------------------------
  const spans = rows.map((r) => spanOf(p, r.task.id));
  const today = startOfDay(new Date());
  let start = spans.length ? new Date(Math.min(...spans.map((s) => s.start.getTime()))) : today;
  let end = spans.length ? new Date(Math.max(...spans.map((s) => s.end.getTime()))) : addDays(today, 14);
  start = addDays(start, -2);
  end = addDays(end, 3);
  const avail = WIDTH - 2 * PAD - namesW - colsW;
  const fit = (a: Date, b: Date) => {
    let weight = 0;
    for (let d = a; d < b; d = addDays(d, 1)) weight += isNarrowDay(d) ? DAY_OFF_WIDTH : 1;
    return avail / Math.max(1, weight);
  };
  let ppd = fit(start, end);
  const level: ZoomLevel = ppd >= 16 ? "day" : ppd >= 2 ? "week" : "month";
  if (level === "week") {
    start = startOfWeek(start);
    end = addDays(startOfWeek(addDays(end, -1)), 7);
  } else if (level === "month") {
    start = new Date(start.getFullYear(), start.getMonth(), 1);
    end = new Date(end.getFullYear(), end.getMonth() + 1, 1);
  }
  ppd = Math.min(48, fit(start, end)); // a short plan doesn't get giant days
  const days = daysBetween(start, end);
  const axis = makeAxis(start, days, ppd);
  const scale = scaleRows({ start, end }, level, ppd);

  const tlLeft = PAD + namesW + colsW;
  const headTop = PAD + TITLE_H;
  const headH = scale.length * HEAD_ROW;
  const bodyTop = headTop + headH;
  const bodyH = rows.length * ROW_H;
  const W = Math.ceil(tlLeft + axis.width + PAD);
  const H = Math.ceil(bodyTop + Math.max(bodyH, ROW_H) + PAD);
  const X = (d: Date) => tlLeft + axis.x(d);

  const canvas = document.createElement("canvas");
  canvas.width = W * SCALE;
  canvas.height = H * SCALE;
  const ctx = canvas.getContext("2d")!;
  ctx.scale(SCALE, SCALE);
  ctx.fillStyle = T.bg;
  ctx.fillRect(0, 0, W, H);
  const app = document.querySelector(".app");
  const grid = !app?.classList.contains("no-grid");
  const fade = !app?.classList.contains("no-fade");
  const holNames = !app?.classList.contains("no-holnames"); // holiday names in group rows (Preferences → View)
  const crit = app?.classList.contains("show-critical") ? criticalPath(p) : null; // the critical path, when it's shown
  const ghosts = !!app?.classList.contains("show-baseline"); // the baseline, when it's shown
  const GROUP_DROP = holNames ? 3 : 0; // brackets and their names sit lower, under the holiday names

  // ---- title -------------------------------------------------------------------------------
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = T.fg;
  ctx.font = `700 18px ${font}`;
  ctx.fillText(input.name, PAD, PAD + 18);
  ctx.fillStyle = T.muted;
  ctx.font = `400 11px ${font}`;
  ctx.fillText(`As of ${formatDate(today)}`, PAD, PAD + 34);

  // ---- the logo, top right, with the GanttDammit wordmark under it (as in the toolbar) -------
  {
    const wm = wordmark();
    const brandH = EXPORT_LOGO + BRAND_GAP + wm.h;
    const right = W - PAD, top = Math.max(8, headTop - 8 - brandH);
    const cx = right - wm.w / 2;
    if (logoImg) ctx.drawImage(logoImg, cx - EXPORT_LOGO / 2, top, EXPORT_LOGO, EXPORT_LOGO);
    ctx.save();
    ctx.fillStyle = T.fg;
    ctx.font = `${WORDMARK_WEIGHT} ${wm.size}px ${WORDMARK_FONT}`;
    const natural = ctx.measureText("GanttDammit").width;
    ctx.translate(right - wm.w, top + EXPORT_LOGO + BRAND_GAP + wm.size);
    ctx.scale(wm.w / natural, 1); // stretched to the wordmark's width (textLength in the toolbar)
    ctx.fillText("GanttDammit", 0, 0);
    ctx.restore();
  }

  // ---- day-off shading: narrow columns (one region), and each row's own region's days off ----
  const dayCells = scale[scale.length - 1].cells[0]?.days === 1;
  if (grid) {
    ctx.fillStyle = T.weekend;
    for (let d = start; d < end; d = addDays(d, 1))
      if (dayCells && isNarrowDay(d)) ctx.fillRect(X(d), headTop + HEAD_ROW, X(addDays(d, 1)) - X(d), headH - HEAD_ROW + bodyH);
    rows.forEach((r, i) => {
      const region = regionOf(p, r.task.id) ?? input.defaultRegion;
      let runStart: Date | null = null;
      const flush = (d: Date) => {
        if (runStart) ctx.fillRect(X(runStart), bodyTop + i * ROW_H, X(d) - X(runStart), ROW_H);
        runStart = null;
      };
      for (let d = start; d < end; d = addDays(d, 1)) {
        const [off, name] = inRegion(region, () => [!isWorkday(d), holidayOn(d)] as const);
        const shade = off && !(dayCells && isNarrowDay(d)) && (level !== "month" || !!name);
        if (shade && !runStart) runStart = d;
        else if (!shade) flush(d);
      }
      flush(end);
    });
  }

  // ---- header ------------------------------------------------------------------------------
  scale.forEach((row, k) => {
    const y = headTop + k * HEAD_ROW;
    for (const c of row.cells) {
      const x0 = X(c.start), x1 = X(addDays(c.start, c.days));
      ctx.strokeStyle = T.grid;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(Math.round(x0) + 0.5, y + (k ? 4 : 0));
      ctx.lineTo(Math.round(x0) + 0.5, y + HEAD_ROW);
      ctx.stroke();
      if (row.kind !== "top" && c.weekend && level === "day" && row.kind === "mid") continue; // days off: just the letter
      ctx.font = `${row.kind === "top" ? 600 : 400} ${row.kind === "dow" ? 10 : 11}px ${font}`;
      const tw = ctx.measureText(c.label).width;
      if (tw + (row.kind === "top" ? 10 : 6) > x1 - x0) continue; // too narrow for its label (a month cut off at either end shows none)
      ctx.fillStyle = row.kind === "dow" ? T.muted : T.fg;
      ctx.save();
      ctx.beginPath();
      ctx.rect(x0, y, x1 - x0, HEAD_ROW);
      ctx.clip();
      ctx.fillText(c.label, row.kind === "top" ? x0 + 6 : (x0 + x1 - tw) / 2, y + 14);
      ctx.restore();
    }
  });
  ctx.strokeStyle = T.border;
  ctx.beginPath();
  ctx.moveTo(PAD, bodyTop - 0.5);
  ctx.lineTo(W - PAD, bodyTop - 0.5);
  ctx.stroke();

  // ---- grid: day (or week) lines and row lines ---------------------------------------------
  if (grid) {
    ctx.strokeStyle = T.grid;
    for (const c of scale[scale.length - 1].cells) {
      const x = Math.round(X(c.start)) + 0.5;
      ctx.beginPath();
      ctx.moveTo(x, bodyTop);
      ctx.lineTo(x, bodyTop + bodyH);
      ctx.stroke();
    }
  }
  if (grid) {
    // row lines (with gridlines off, the tasklist keeps its own; see the names column)
    ctx.strokeStyle = T.grid;
    for (let i = 1; i <= rows.length; i++) {
      const y = bodyTop + i * ROW_H - 0.5;
      ctx.beginPath();
      ctx.moveTo(tlLeft, y);
      ctx.lineTo(W - PAD, y);
      ctx.stroke();
    }
  }

  // ---- today -------------------------------------------------------------------------------
  if (today >= start && today < end) {
    const x0 = X(today), x1 = X(addDays(today, 1));
    ctx.fillStyle = mix(ctx, T.today, T.bg, 0.1);
    ctx.fillRect(x0, bodyTop, x1 - x0, bodyH);
    ctx.fillStyle = mix(ctx, T.today, T.bg, 0.6);
    ctx.fillRect(Math.round(x0), bodyTop, 1, bodyH);
  }

  // ---- geometry, as the timeline's (bar boxes centred in their rows) -----------------------
  const index = new Map(rows.map((r, i) => [r.task.id, i]));
  const box = (id: Id): Box | null => {
    const i = index.get(id);
    if (i === undefined) return null;
    const s = spanOf(p, id);
    const top = bodyTop + i * ROW_H + (ROW_H - 1 - BAR_H) / 2;
    if (isMilestone(p, id)) {
      const centre = Math.max((X(s.start) + X(s.end)) / 2, X(s.end) - MS_HALF - 1);
      const left = centre - BAR_H / 2;
      return { left, width: BAR_H, top, right: left + BAR_H, bottom: top + BAR_H, mid: top + BAR_H / 2 };
    }
    const left = X(s.start), width = Math.max(4, X(s.end) - left);
    return { left, width, top, right: left + width, bottom: top + BAR_H, mid: top + BAR_H / 2 };
  };
  const colorOf = (id: Id) => T.palette(colors.get(id) ?? "blue");

  // ---- holiday names in group rows: centred over the holiday, between round-cornered brackets --
  if (holNames) {
    const line = mix(ctx, T.muted, T.bg, 0.3), ink = mix(ctx, T.muted, T.bg, 0.5); // as .gd-hol-tag
    const holH = ROW_H < 30 ? 8 : 9; // the holiday name's height and type follow the row density
    ctx.font = `400 ${holH}px ${font}`;
    for (const h of holidayTags(p, rows, input.calendar)) {
      const x0 = Math.round(X(h.start)) + 0.5, x1 = Math.round(X(h.end)) - 0.5, y0 = bodyTop + h.row * ROW_H + HOL_TAG_TOP + 0.5, y1 = y0 + holH;
      if (x1 - x0 < 6) continue;
      ctx.strokeStyle = line;
      ctx.lineWidth = 1;
      ctx.beginPath(); // [ with rounded corners
      ctx.moveTo(x0 + 4, y0);
      ctx.arcTo(x0, y0, x0, y0 + 3, 3);
      ctx.arcTo(x0, y1, x0 + 4, y1, 3);
      ctx.lineTo(x0 + 4, y1);
      ctx.moveTo(x1 - 4, y0); // ]
      ctx.arcTo(x1, y0, x1, y0 + 3, 3);
      ctx.arcTo(x1, y1, x1 - 4, y1, 3);
      ctx.lineTo(x1 - 4, y1);
      ctx.stroke();
      if (x1 - x0 < 28) continue; // too narrow for its name: just the brackets
      let text = h.name;
      while (text.length > 1 && ctx.measureText(text).width > x1 - x0 - 10) text = text.slice(0, -2) + "…";
      ctx.fillStyle = ink;
      ctx.fillText(text, (x0 + x1 - ctx.measureText(text).width) / 2, y0 + holH - 1.5);
    }
  }

  const rounded = (x: number, y: number, w: number, h: number, r: number) => {
    const path = new Path2D();
    path.roundRect(x, y, w, h, Math.min(r, w / 2));
    return path;
  };

  // ---- baseline ghosts: soft shadows of the bars at their baseline dates, down and a little left
  //      (the light from the front-top-right), as on screen
  if (ghosts) {
    // parallelograms leaning left (top edge left of the bottom edge), bottoms on the bars' bottoms, as on screen
    const lean = Math.tan((GHOST_SKEW * Math.PI) / 180);
    ctx.save();
    ctx.filter = "blur(1px)";
    ctx.fillStyle = T.fg;
    ctx.globalAlpha = 0.34;
    rows.forEach((r, i) => {
      if (r.isSummary) return; // no ghosts for groups (as on screen)
      const bl = baselineOf(p, r.task.id);
      if (!bl) return;
      const bottom = bodyTop + i * ROW_H + (ROW_H - 1 - BAR_H) / 2 + BAR_H + ghostDrop(), top = bottom - BAR_H * GHOST_H; // low, dropped just short of the row's lower edge
      const sk = (x: number, y: number): [number, number] => [x - (bottom - y) * lean, y]; // lean about the bottom edge
      let pts: [number, number][];
      if (r.task.duration === 0) {
        // the diamond flattened and leaning left, its bottom point right under the diamond's (as on screen)
        const cx = Math.max((X(bl.start) + X(bl.end)) / 2, X(bl.end) - MS_HALF - 1);
        pts = milestoneShadow(cx, bottom - (BAR_H - 2 * MS_HALF) / 2 - MS_GHOST_RAISE);
      } else {
        const x0 = X(bl.start), x1 = x0 + Math.max(4, X(bl.end) - x0);
        pts = [sk(x0, top), sk(x1, top), [x1, bottom], [x0, bottom]];
      }
      ctx.beginPath();
      if (r.task.duration === 0) {
        pts.forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.closePath();
      } else {
        // a bar's shadow: the parallelogram with rounded corners (5px, as on screen)
        const n = pts.length, mid = (a: [number, number], b: [number, number]): [number, number] => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        const start = mid(pts[n - 1], pts[0]);
        ctx.moveTo(start[0], start[1]);
        for (let k = 0; k < n; k++) ctx.arcTo(pts[k][0], pts[k][1], pts[(k + 1) % n][0], pts[(k + 1) % n][1], 5);
        ctx.closePath();
      }
      if (r.task.duration === 0) {
        // a milestone's: the outline (open), or the same outline filled in (done), as on screen. Drawn
        // opaque in the shadow's shade, so where fill and outline overlap it doesn't darken.
        ctx.save();
        ctx.globalAlpha = 1;
        const shade = mix(ctx, T.fg, T.bg, 0.34);
        ctx.strokeStyle = shade;
        ctx.lineWidth = 2.5;
        ctx.lineJoin = "round";
        if (isDone(p, r.task.id)) {
          ctx.fillStyle = shade;
          ctx.fill();
        }
        ctx.stroke();
        ctx.restore();
      } else ctx.fill();
    });
    ctx.restore();
  }

  // ---- links (under the bars), routed by the timeline's rules ------------------------------
  const obstacles: { id: Id; left: number; right: number; top: number; bottom: number; name?: boolean }[] = [];
  for (const r of rows) {
    if (r.isSummary) continue;
    const b = box(r.task.id);
    if (!b) continue;
    if (isMilestone(p, r.task.id)) {
      const c = b.left + b.width / 2;
      obstacles.push({ id: r.task.id, left: c - MS_HALF, right: c + MS_HALF, top: b.mid - MS_HALF, bottom: b.mid + MS_HALF });
    } else obstacles.push({ id: r.task.id, left: b.left, right: b.right, top: b.top, bottom: b.bottom });
  }
  // Task names on the timeline, as on screen: left of each bar, bracket or diamond (11px, groups
  // bold, with their region once the plan uses regions), or after it when the chart's left edge
  // leaves no room. Links avoid them.
  const nameLabels: { id: Id; text: string; x: number; y: number; w: number; bold: boolean; left: boolean; barLeft: number }[] = [];
  for (const r of rows) {
    const b = box(r.task.id);
    if (!b || !r.task.text) continue;
    measure.font = `${r.isSummary ? 700 : 400} 11px ${font}`;
    const text = nameWithRegion(p, r.task.id, showRegions), w = Math.min(240, Math.ceil(measure.measureText(text).width));
    const left = b.left - 19 - w >= tlLeft + 6;
    const x = left ? b.left - 19 - w : b.right + 10;
    const dy = r.isSummary ? GROUP_DROP : 0;
    nameLabels.push({ id: r.task.id, text, x, y: b.mid + 4 + dy, w, bold: r.isSummary, left, barLeft: b.left });
    obstacles.push({ id: r.task.id, left: x - 4, right: x + w, top: b.top + 3 + dy, bottom: b.bottom - 3 + dy, name: true });
  }
  const { routes, labelRoom } = routeLinks(links, box, (id) => isMilestone(p, id)); // obstacles: only for the dashed stretches behind bars, below
  const drawLinks = (dashed: boolean) => {
    ctx.lineWidth = dashed ? LINK_BEHIND_W : LINK_W; // with the density, as on screen
    ctx.setLineDash(dashed ? [3, 3] : []);
    ctx.lineJoin = "miter";
    for (const [lid, r] of routes) {
      ctx.strokeStyle = crit?.criticalLinks.has(lid) ? T.critical : T.link;
      ctx.stroke(new Path2D(r.d));
      if (dashed) continue;
      const pts = r.head.split(" ").map((xy) => xy.split(",").map(Number));
      ctx.beginPath();
      pts.forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.stroke();
      // its lag, "+2d", beside where it leaves its task (as on screen)
      const l = p.links[lid];
      const m = l?.lag ? r.d.match(/^M\s*(-?[\d.]+)[ ,](-?[\d.]+)/) : null;
      if (m) {
        const fromStart = l.type === SS || l.type === SF;
        ctx.save();
        ctx.font = `600 10px ${font}`;
        ctx.textAlign = fromStart ? "right" : "left";
        ctx.lineWidth = 3;
        ctx.lineJoin = "round";
        ctx.strokeStyle = T.bg;
        const tx = Number(m[1]) + (fromStart ? -3 : 3), ty = Number(m[2]) - 5;
        ctx.strokeText(lagText(l.lag), tx, ty);
        ctx.fillStyle = T.muted;
        ctx.fillText(lagText(l.lag), tx, ty);
        ctx.restore();
      }
    }
    ctx.setLineDash([]);
  };
  drawLinks(false);

  // ---- bars --------------------------------------------------------------------------------
  for (const r of rows) {
    const id = r.task.id;
    const b = box(id);
    if (!b) continue;
    const c = colorOf(id);
    if (r.isSummary) {
      const { d, w } = bracketPath(b.width);
      const done = rollupProgress(p, id);
      ctx.save();
      ctx.translate(b.left, b.top + BRACKET_TOP + GROUP_DROP);
      const path = new Path2D(d);
      ctx.fillStyle = T.bracket;
      ctx.fill(path);
      if (done > 0) {
        ctx.clip(path);
        ctx.fillStyle = T.bracketDone;
        ctx.fillRect(0, 0, w * done, 15);
      }
      ctx.restore();
    } else if (isMilestone(p, id) && p.tasks[id].pinned) {
      // a pinned milestone: an open circle (filled when done) with a pin down to the row's bottom; red if overrun
      const cx = b.left + b.width / 2, cy = b.mid, col = pinOverrun(p, id) ? T.critical : c;
      const rowBottom = bodyTop + (index.get(id)! + 1) * ROW_H - 1;
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(cx - 1.5, cy + PIN_RING / 2 - 1);
      ctx.lineTo(cx + 1.5, cy + PIN_RING / 2 - 1);
      ctx.lineTo(cx + 0.5, rowBottom);
      ctx.lineTo(cx - 0.5, rowBottom);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.arc(cx, cy, isDone(p, id) ? PIN_RING / 2 : PIN_RING / 2 - 1.5, 0, Math.PI * 2);
      if (isDone(p, id)) ctx.fill();
      else {
        ctx.fillStyle = T.bg;
        ctx.fill();
        ctx.strokeStyle = col;
        ctx.lineWidth = 3;
        ctx.stroke();
      }
    } else if (isMilestone(p, id)) {
      const cx = b.left + b.width / 2, cy = b.mid;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(Math.PI / 4);
      if (isDone(p, id)) {
        ctx.fillStyle = c;
        ctx.fill(rounded(-MS_SIZE / 2, -MS_SIZE / 2, MS_SIZE, MS_SIZE, 2));
      } else {
        ctx.strokeStyle = c;
        ctx.lineWidth = 3;
        ctx.stroke(rounded(-MS_SIZE / 2 + 1.5, -MS_SIZE / 2 + 1.5, MS_SIZE - 3, MS_SIZE - 3, 1.5)); // a 3px outline, MS_SIZE across
      }
      ctx.restore();
    } else {
      const path = rounded(b.left, b.top, b.width, BAR_H, 6);
      ctx.fillStyle = mix(ctx, c, T.bg, 0.46);
      ctx.fill(path);
      ctx.save();
      ctx.clip(path);
      ctx.fillStyle = c;
      ctx.fillRect(b.left, b.top, b.width * Math.min(1, Math.max(0, r.task.progress)), BAR_H);
      if (fade) {
        // its region's days off inside the bar, faded
        ctx.fillStyle = mix(ctx, T.bg, T.bg, 1);
        ctx.globalAlpha = 0.35;
        const s = spanOf(p, id), region = regionOf(p, id) ?? input.defaultRegion;
        for (let d = s.start; d < s.end; d = addDays(d, 1)) if (!inRegion(region, () => isWorkday(d))) ctx.fillRect(X(d), b.top, X(addDays(d, 1)) - X(d), BAR_H);
        ctx.globalAlpha = 1;
      }
      ctx.restore();
      // its edge: a darker tint, or on the critical path the background colour (a thin gap inside the red outline)
      ctx.strokeStyle = crit?.critical.has(id) ? T.bg : mix(ctx, c, T.bg, 0.7);
      ctx.lineWidth = 1;
      ctx.stroke(rounded(b.left + 0.5, b.top + 0.5, b.width - 1, BAR_H - 1, 5.5));
    }
  }

  // ---- the critical path: a red outline round its bars and diamonds ------------------------
  if (crit) {
    ctx.strokeStyle = T.critical;
    ctx.lineWidth = 2;
    for (const r of rows) {
      const id = r.task.id, b = box(id);
      if (!b || r.isSummary || !crit.critical.has(id)) continue;
      if (isMilestone(p, id)) {
        ctx.save();
        ctx.translate(b.left + b.width / 2, b.mid);
        ctx.rotate(Math.PI / 4);
        ctx.stroke(rounded(-MS_SIZE / 2 - 3, -MS_SIZE / 2 - 3, MS_SIZE + 6, MS_SIZE + 6, 3));
        ctx.restore();
      } else ctx.stroke(rounded(b.left - 1.5, b.top - 1.5, b.width + 3, BAR_H + 3, 7.5));
    }
    ctx.lineWidth = 1;
  }

  // ---- where a link passes behind a bar, that stretch dashed on top --------------------------
  ctx.save();
  const behind = new Path2D();
  for (const o of obstacles) if (!o.name) behind.rect(o.left + 2, o.top + 2, Math.max(0, o.right - o.left - 4), Math.max(0, o.bottom - o.top - 4));
  ctx.clip(behind);
  drawLinks(true);
  ctx.restore();

  // ---- task names on the timeline, with a solid outline so a link behind one breaks around its letters
  ctx.lineJoin = "round";
  for (const l of nameLabels) {
    // an arrow entering the bar from the side: the name steps left of its column (as on screen)
    const room = labelRoom.get(l.id) ?? 0;
    let x = l.left && room > 13 ? l.barLeft - room - 6 - l.w : l.x;
    // after the bar (no room left of it): clear of where its own links turn down, by NAME_GAP
    if (!l.left)
      for (const lk of links) {
        if (lk.source !== l.id) continue;
        const bend = routes.get(lk.id)?.d.match(/Q\s*(-?[\d.]+)/); // the first corner's x: the vertical
        if (bend) x = Math.max(x, Number(bend[1]) + NAME_GAP);
      }
    ctx.font = `${l.bold ? 700 : 400} 11px ${font}`;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x - 4, l.y - 14, l.w + 8, 20);
    ctx.clip(); // a long name is cut at 240px, as on screen
    ctx.strokeStyle = T.bg;
    ctx.lineWidth = 5;
    ctx.strokeText(l.text, x, l.y);
    ctx.fillStyle = T.label;
    ctx.fillText(l.text, x, l.y);
    ctx.restore();
  }
  ctx.lineWidth = 1;

  // ---- the names column (over anything at the far left), with a progress dot per row -------
  ctx.fillStyle = T.bg;
  ctx.fillRect(0, headTop, tlLeft, H - headTop);
  ctx.fillStyle = T.muted;
  ctx.font = `600 11px ${font}`;
  ctx.fillText("Tasks", PAD, headTop + headH - 7);
  for (const c of cols) {
    const tw = ctx.measureText(c.label).width;
    ctx.fillText(c.label, c.id === "duration" ? c.x + c.w - CELL_PAD - tw : c.x + CELL_PAD, headTop + headH - 7);
  }
  ctx.strokeStyle = T.border;
  ctx.beginPath();
  ctx.moveTo(tlLeft - 0.5, headTop);
  ctx.lineTo(tlLeft - 0.5, bodyTop + bodyH);
  ctx.moveTo(PAD, bodyTop - 0.5);
  ctx.lineTo(tlLeft, bodyTop - 0.5);
  ctx.stroke();
  rows.forEach((r, i) => {
    const id = r.task.id, y = bodyTop + i * ROW_H, mid = y + (ROW_H - 1) / 2;
    const c = colorOf(id), dotX = PAD + r.level * 16 + 6;
    if (!r.isSummary && isMilestone(p, id) && r.task.pinned) {
      ctx.beginPath(); // a pinned milestone: a small circle
      ctx.arc(dotX, mid, isDone(p, id) ? 5 : 4, 0, Math.PI * 2);
      if (isDone(p, id)) {
        ctx.fillStyle = c;
        ctx.fill();
      } else {
        ctx.strokeStyle = c;
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    } else if (!r.isSummary && isMilestone(p, id)) {
      ctx.save();
      ctx.translate(dotX, mid);
      ctx.rotate(Math.PI / 4);
      if (isDone(p, id)) {
        ctx.fillStyle = c;
        ctx.fillRect(-4, -4, 8, 8);
      } else {
        ctx.strokeStyle = c;
        ctx.lineWidth = 1.6;
        ctx.strokeRect(-3.2, -3.2, 6.4, 6.4);
      }
      ctx.restore();
    } else {
      // the progress ring: tint, outer half filling clockwise; solid when done
      const pct = r.isSummary ? rollupProgress(p, id) : r.task.progress;
      ctx.fillStyle = pct >= 1 ? c : mix(ctx, c, T.bg, 0.46);
      ctx.beginPath();
      ctx.arc(dotX, mid, 6, 0, Math.PI * 2);
      ctx.fill();
      if (pct > 0 && pct < 1) {
        ctx.fillStyle = c;
        ctx.beginPath();
        ctx.arc(dotX, mid, 6, -Math.PI / 2, -Math.PI / 2 + pct * Math.PI * 2);
        ctx.arc(dotX, mid, 3, -Math.PI / 2 + pct * Math.PI * 2, -Math.PI / 2, true);
        ctx.closePath();
        ctx.fill();
      }
    }
    ctx.fillStyle = T.fg;
    ctx.font = `${r.isSummary ? 700 : 400} 12px ${font}`;
    // the owner, right-aligned in the names column, in a tint of the row's colour (as in the tasklist)
    const own = ownerOf(r), ow = pillW(own);
    if (own) {
      const px = PAD + namesW - 6 - ow, path = new Path2D();
      path.roundRect(px + 0.5, mid - 8.5, ow - 1, 17, 8.5);
      ctx.fillStyle = mix(ctx, c, T.bg, 0.27);
      ctx.fill(path);
      ctx.strokeStyle = mix(ctx, c, T.bg, 0.45);
      ctx.lineWidth = 1;
      ctx.stroke(path);
      ctx.fillStyle = T.owner;
      ctx.font = `400 11px ${font}`;
      ctx.fillText(own, px + 6, mid + 4);
    }
    // the optional columns; a group's derived values (duration, end, progress) muted, as in the tasklist
    for (const col of cols) {
      const text = cellText(r, col.id);
      const derived = r.isSummary && (col.id === "duration" || col.id === "end" || col.id === "progress");
      ctx.fillStyle = derived ? T.muted : T.fg;
      ctx.font = `400 12px ${font}`;
      const tw = ctx.measureText(text).width;
      ctx.fillText(text, col.id === "duration" ? col.x + col.w - CELL_PAD - tw : col.x + CELL_PAD, mid + 4);
    }
    ctx.fillStyle = T.fg;
    ctx.font = `${r.isSummary ? 700 : 400} 12px ${font}`;
    ctx.save();
    ctx.beginPath();
    ctx.rect(PAD, y, namesW - 10 - (own ? ow + 6 : 0), ROW_H);
    ctx.clip();
    ctx.fillText(r.task.text, PAD + nameX(r.level), mid + 4);
    const tag = regionTag(r);
    if (tag) {
      // the group's region, muted, after its name
      const after = PAD + nameX(r.level) + ctx.measureText(r.task.text).width;
      ctx.fillStyle = T.muted;
      ctx.font = `400 12px ${font}`;
      ctx.fillText(tag, after, mid + 4);
    }
    ctx.restore();
  });
  ctx.strokeStyle = T.grid;
  for (let i = 1; i <= rows.length; i++) {
    const y = bodyTop + i * ROW_H - 0.5;
    ctx.beginPath();
    ctx.moveTo(PAD, y);
    ctx.lineTo(tlLeft - 1, y);
    ctx.stroke();
  }
  // column dividers, header to last row (.gd-cell's left border)
  for (const c of cols) {
    ctx.beginPath();
    ctx.moveTo(Math.round(c.x) + 0.5, headTop + headH - HEAD_ROW);
    ctx.lineTo(Math.round(c.x) + 0.5, bodyTop + bodyH);
    ctx.stroke();
  }
  return canvas;
}

export const canvasToPng = (c: HTMLCanvasElement) =>
  new Promise<Blob>((ok, fail) => c.toBlob((b) => (b ? ok(b) : fail(new Error("Couldn't make the PNG"))), "image/png"));

/**
 * A one-page PDF holding the chart as a high-quality JPEG, the page sized to it (CSS px at
 * 96 dpi → points). Built by hand: one image, one page, no library.
 */
export async function canvasToPdf(c: HTMLCanvasElement): Promise<Blob> {
  const jpeg = await new Promise<Blob>((ok, fail) => c.toBlob((b) => (b ? ok(b) : fail(new Error("Couldn't make the PDF"))), "image/jpeg", 0.95));
  const img = new Uint8Array(await jpeg.arrayBuffer());
  const wPt = +((c.width / SCALE) * 0.75).toFixed(2), hPt = +((c.height / SCALE) * 0.75).toFixed(2);
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const offsets: number[] = [];
  let len = 0;
  const push = (x: string | Uint8Array) => {
    const b = typeof x === "string" ? enc.encode(x) : x;
    parts.push(b);
    len += b.length;
  };
  const obj = (n: number, body: string | (() => void)) => {
    offsets[n] = len;
    push(`${n} 0 obj\n`);
    if (typeof body === "string") push(body);
    else body();
    push("\nendobj\n");
  };
  const content = `q ${wPt} 0 0 ${hPt} 0 0 cm /Im0 Do Q`;
  push("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
  obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
  obj(2, "<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
  obj(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${wPt} ${hPt}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`);
  obj(4, () => {
    push(`<< /Type /XObject /Subtype /Image /Width ${c.width} /Height ${c.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${img.length} >>\nstream\n`);
    push(img);
    push("\nendstream");
  });
  obj(5, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  const xref = len;
  push(`xref\n0 6\n0000000000 65535 f \n${offsets.slice(1).map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`);
  push(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts as BlobPart[], { type: "application/pdf" });
}
