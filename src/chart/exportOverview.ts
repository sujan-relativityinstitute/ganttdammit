import { PdfCanvas } from "./pdfCanvas";
/**
 * The Overview drawn for a slide (PNG / PDF / Copy image): 16:9, with the title, the "As of"
 * date, the logo and a legend. The same layout rules as the on-screen view (Overview.tsx):
 * the plan fits across the width, bars show only what fits, key-date labels step down when
 * they'd collide. A plan too tall for 16:9 makes a taller image rather than squashing rows.
 */
import type { Id } from "../model/project";
import type { Overview, OverviewMilestone } from "../model/overview";
import { formatDate, formatShort } from "../entry/dateFormat";
import { BRAND_GAP, WORDMARK_FONT, WORDMARK_WEIGHT, logoUrl, wordmark } from "../brand";
import { keyDateLines, overviewRange } from "./Overview";

const W = 1600, H = 900; // CSS px (16:9); the image is twice this
const SCALE = 2;
const PAD = 40;
const LABEL_W = 200;
const ROW_PAD = 12;
const MIN_LANE = 40, MAX_LANE = 72; // a packed line; spread out (up to MAX) to fill the slide
const BAR_MAX = 38; // bars stay this thick at most; the extra goes between them
const LOGO = 30;
const DAY = 864e5;
const addMonths = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth() + n, 1);

function tokens() {
  const cs = getComputedStyle(document.documentElement);
  const v = (n: string, fb: string) => cs.getPropertyValue(n).trim() || fb;
  return {
    bg: v("--bg", "#ffffff"),
    fg: v("--fg", "#1f2328"),
    muted: v("--muted", "#59636e"),
    border: v("--border", "#d1d9e0"),
    grid: v("--grid", "#eef1f4"),
    today: v("--today", "#ee6232"),
    milestone: v("--milestone", "#3d4752"),
    palette: (key: string) => v(`--c-${key}`, v("--bar", "#4f7cf7")),
  };
}

/** `a` mixed into `b` (`t` of a); any CSS colour in, rgb() out. */
function mix(ctx: CanvasRenderingContext2D, a: string, b: string, t: number): string {
  const rgb = (c: string) => {
    ctx.fillStyle = "#000";
    ctx.fillStyle = c;
    const s = String(ctx.fillStyle);
    if (s.startsWith("#")) return [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
    return (s.match(/[\d.]+/g) ?? ["0", "0", "0"]).slice(0, 3).map(Number);
  };
  const x = rgb(a), y = rgb(b);
  return `rgb(${x.map((c, i) => Math.round(c * t + y[i] * (1 - t))).join(",")})`;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export async function drawOverview(rm: Overview, colors: Map<Id, string>, name: string): Promise<HTMLCanvasElement> {
  return (await paintOverview(rm, colors, name, "png")) as HTMLCanvasElement;
}
/** The Overview slide as a vector PDF (sharp shapes, selectable text): see pdfCanvas.ts. */
export async function overviewPdf(rm: Overview, colors: Map<Id, string>, name: string): Promise<Blob> {
  return ((await paintOverview(rm, colors, name, "pdf")) as PdfCanvas).toPdf();
}
async function paintOverview(rm: Overview, colors: Map<Id, string>, name: string, target: "png" | "pdf"): Promise<HTMLCanvasElement | PdfCanvas> {
  await document.fonts?.load(`${WORDMARK_WEIGHT} 10px ${WORDMARK_FONT}`).catch(() => {});
  await document.fonts?.ready;
  const logoImg = await new Promise<HTMLImageElement | null>((done) => {
    const img = new Image();
    img.onload = () => done(img);
    img.onerror = () => done(null);
    img.src = logoUrl;
  });
  const T = tokens();
  const font = getComputedStyle(document.body).fontFamily;
  const measure = document.createElement("canvas").getContext("2d")!;
  const tw = (s: string, f: string) => {
    measure.font = `${f} ${font}`;
    return measure.measureText(s).width;
  };
  const colorOf = (id: Id) => T.palette(colors.get(id) ?? "blue");

  // ---- layout ---------------------------------------------------------------------------------
  const { start, end } = overviewRange(rm);
  const tlLeft = PAD + LABEL_W, tlW = W - PAD - tlLeft;
  const total = (end.getTime() - start.getTime()) / DAY;
  const X = (d: Date) => tlLeft + ((d.getTime() - start.getTime()) / DAY / total) * tlW;
  const msX = (m: OverviewMilestone) => X(new Date(m.date.getTime() + DAY * 0.75));
  const titleH = 92, headTop = PAD + titleH, headH = 48;
  const kd = rm.keyDates;
  const kdX = kd.map(msX);
  const kdLines = keyDateLines(kdX, kd.map((m) => tw(`${m.name}  ${formatShort(m.date)}`, "400 13px") + (m.pinned ? 66 : 0)));
  const kdH = kd.length ? 36 + (Math.max(0, ...kdLines) + 1) * 20 : 0;
  const rowsTop = headTop + headH + kdH;
  const legendH = 44;
  const lanes = rm.rows.reduce((a, r) => a + r.lanes, 0);
  const room = H - PAD - legendH - rowsTop - rm.rows.length * ROW_PAD * 2; // what the lines can share on a 16:9 slide
  const LANE_H = lanes ? Math.max(MIN_LANE, Math.min(MAX_LANE, Math.floor(room / lanes))) : MIN_LANE;
  const BH = Math.min(BAR_MAX, LANE_H - 10);
  const rowH = rm.rows.map((r) => r.lanes * LANE_H + ROW_PAD * 2);
  const rowsH = rowH.reduce((a, b) => a + b, 0);
  const height = Math.max(H, Math.ceil(rowsTop + rowsH + legendH + PAD));

  const pdf = target === "pdf" ? await PdfCanvas.create(W, height) : null;
  const canvas = document.createElement("canvas");
  if (!pdf) {
    canvas.width = W * SCALE;
    canvas.height = height * SCALE;
  }
  const ctx = (pdf ?? canvas.getContext("2d")!) as CanvasRenderingContext2D;
  if (!pdf) ctx.scale(SCALE, SCALE);
  ctx.fillStyle = T.bg;
  ctx.fillRect(0, 0, W, height);
  ctx.textBaseline = "alphabetic";

  // ---- title, date, logo ------------------------------------------------------------------------
  ctx.fillStyle = T.fg;
  ctx.font = `700 30px ${font}`;
  ctx.fillText(`${name} · Overview`, PAD, PAD + 30);
  ctx.fillStyle = T.muted;
  ctx.font = `400 15px ${font}`;
  ctx.fillText(`As of ${formatDate(new Date())}`, PAD, PAD + 56);
  {
    const wm = wordmark();
    const right = W - PAD, top = PAD - 6, cx = right - wm.w / 2;
    if (logoImg) ctx.drawImage(logoImg, cx - LOGO / 2, top, LOGO, LOGO);
    ctx.save();
    ctx.fillStyle = T.fg;
    ctx.font = `${WORDMARK_WEIGHT} ${wm.size}px ${WORDMARK_FONT}`;
    const natural = ctx.measureText("GanttDammit").width;
    ctx.translate(right - wm.w, top + LOGO + BRAND_GAP + wm.size);
    ctx.scale(wm.w / natural, 1);
    ctx.fillText("GanttDammit", 0, 0);
    ctx.restore();
  }

  // ---- quarters and months --------------------------------------------------------------------
  const months: Date[] = [];
  for (let m = start; m < end; m = addMonths(m, 1)) months.push(m);
  const monthW = tlW / months.length;
  let lastQ = "";
  for (const m of months) {
    const x = X(m);
    const q = `Q${Math.floor(m.getMonth() / 3) + 1} ${m.getFullYear()}`;
    if (q !== lastQ) {
      lastQ = q;
      ctx.fillStyle = T.border;
      ctx.fillRect(Math.round(x), headTop, 1, 22);
      ctx.fillStyle = T.fg;
      ctx.font = `700 13px ${font}`;
      ctx.fillText(q, x + 6, headTop + 15);
    }
    ctx.fillStyle = T.grid;
    ctx.fillRect(Math.round(x), headTop + 26, 1, 20);
    ctx.fillStyle = T.muted;
    ctx.font = `400 13px ${font}`;
    const label = m.toLocaleString(undefined, { month: monthW >= 40 ? "short" : "narrow" });
    ctx.fillText(label, x + monthW / 2 - tw(label, "400 13px") / 2, headTop + 41);
  }
  ctx.fillStyle = T.border;
  ctx.fillRect(PAD, headTop + headH - 1, W - PAD * 2, 1);

  const diamond = (x: number, y: number, s: number, color: string, filled: boolean, round: boolean) => {
    ctx.save();
    ctx.lineWidth = s / 4;
    ctx.strokeStyle = color;
    ctx.fillStyle = filled ? color : T.bg;
    ctx.beginPath();
    if (round) ctx.arc(x, y, s / 2 - ctx.lineWidth / 2, 0, Math.PI * 2);
    else {
      const r = s / 2 * 1.2;
      ctx.moveTo(x, y - r);
      ctx.lineTo(x + r, y);
      ctx.lineTo(x, y + r);
      ctx.lineTo(x - r, y);
      ctx.closePath();
    }
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  };

  // ---- key dates --------------------------------------------------------------------------------
  if (kd.length) {
    const top = headTop + headH;
    ctx.fillStyle = mix(ctx, T.fg, T.bg, 0.02);
    ctx.fillRect(PAD, top, W - PAD * 2, kdH);
    ctx.fillStyle = T.border;
    ctx.fillRect(PAD, top + kdH - 1, W - PAD * 2, 1);
    ctx.fillStyle = T.muted;
    ctx.font = `700 12px ${font}`;
    ctx.fillText("KEY DATES", PAD, top + 26);
    kd.forEach((m, i) => {
      const x = kdX[i], c = colorOf(m.id);
      diamond(x, top + 16, 13, c, m.done, m.pinned);
      const y = top + 42 + kdLines[i] * 20;
      const date = formatShort(m.date), nameW = tw(m.name, "400 13px"), dateW = tw(date, "700 13px"), pinW = m.pinned ? tw("deadline", "400 12px") + 6 : 0;
      let lx = x - (nameW + 6 + dateW + pinW) / 2;
      lx = Math.max(tlLeft - 60, Math.min(lx, W - PAD - (nameW + 6 + dateW + pinW)));
      ctx.fillStyle = T.fg;
      ctx.font = `400 13px ${font}`;
      ctx.fillText(m.name, lx, y);
      ctx.font = `700 13px ${font}`;
      ctx.fillText(date, lx + nameW + 6, y);
      if (m.pinned) {
        ctx.fillStyle = T.muted;
        ctx.font = `400 12px ${font}`;
        ctx.fillText("deadline", lx + nameW + 6 + dateW + 6, y);
      }
    });
  }

  // ---- rows -----------------------------------------------------------------------------------
  const today = new Date();
  const todayIn = today >= start && today < end;
  if (todayIn && rm.rows.length) {
    ctx.fillStyle = mix(ctx, T.today, T.bg, 0.06);
    ctx.fillRect(tlLeft, rowsTop, X(today) - tlLeft, rowsH);
  }
  let y = rowsTop;
  rm.rows.forEach((r, ri) => {
    const h = rowH[ri];
    // the row's name, % done, regions
    ctx.fillStyle = T.fg;
    ctx.font = `700 16px ${font}`;
    let label = r.name;
    while (label.length > 1 && tw(label, "700 16px") > LABEL_W - 16) label = label.slice(0, -2) + "…";
    ctx.fillText(label, PAD, y + 28);
    ctx.fillStyle = T.muted;
    ctx.font = `400 13px ${font}`;
    ctx.fillText(`${Math.round(r.progress * 100)}% done`, PAD, y + 48);
    if (r.regions.length) ctx.fillText(r.regions.join(" · "), PAD, y + 66);
    // bars
    for (const b of r.bars) {
      const left = X(b.start), w = Math.max(4, X(b.end) - left), top = y + ROW_PAD + b.lane * LANE_H + (LANE_H - BH) / 2, bh = BH;
      const c = colorOf(b.id), tint = mix(ctx, c, T.bg, 0.45);
      ctx.save();
      roundRect(ctx, left, top, w, bh, 7);
      ctx.clip();
      ctx.fillStyle = tint;
      ctx.fillRect(left, top, w, bh);
      ctx.fillStyle = c;
      ctx.fillRect(left, top, w * Math.min(1, b.progress), bh);
      ctx.restore();
      roundRect(ctx, left + 0.5, top + 0.5, w - 1, bh - 1, 7);
      ctx.strokeStyle = mix(ctx, c, T.bg, 0.7);
      ctx.lineWidth = 1;
      ctx.stroke();
      const done = b.progress >= 1, pct = `${Math.round(b.progress * 100)}%`;
      const nameW = tw(b.name, "600 13px") + 20, markW = done ? 26 : tw(pct, "400 11px") + 16;
      if (w >= nameW) {
        ctx.fillStyle = b.progress < 0.5 ? T.fg : "#fff";
        ctx.font = `600 13px ${font}`;
        ctx.fillText(b.name, left + 10, top + bh / 2 + 5);
        if (w >= nameW + markW) {
          if (done) {
            ctx.fillStyle = "#2f9e5b";
            ctx.beginPath();
            ctx.arc(left + w - 15, top + bh / 2, 9, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = "#fff";
            ctx.font = `700 11px ${font}`;
            ctx.fillText("✓", left + w - 15 - tw("✓", "700 11px") / 2, top + bh / 2 + 4);
          } else {
            ctx.fillStyle = mix(ctx, T.fg, T.bg, 0.75);
            ctx.font = `400 11px ${font}`;
            ctx.fillText(pct, left + w - 8 - tw(pct, "400 11px"), top + bh / 2 + 4);
          }
        }
      }
    }
    // milestones in the row
    for (const m of r.milestones) {
      const x = msX(m);
      diamond(x, y + h / 2, 13, colorOf(m.id), m.done, m.pinned);
      ctx.fillStyle = T.muted;
      ctx.font = `400 12px ${font}`;
      ctx.fillText(m.name, x + 12, y + h / 2 + 4);
    }
    y += h;
    ctx.fillStyle = T.grid;
    ctx.fillRect(PAD, y - 1, W - PAD * 2, 1);
  });
  if (todayIn && rm.rows.length) {
    ctx.fillStyle = T.today;
    ctx.fillRect(Math.round(X(today)) - 1, rowsTop, 2, rowsH);
    ctx.font = `700 11px ${font}`;
    ctx.fillText("Today", X(today) + 4, rowsTop + 11);
  }

  // ---- legend ---------------------------------------------------------------------------------
  let lx = PAD;
  const ly = rowsTop + rowsH + 26;
  ctx.font = `400 13px ${font}`;
  const item = (draw: () => number, text: string) => {
    const w = draw();
    ctx.fillStyle = T.muted;
    ctx.font = `400 13px ${font}`;
    ctx.fillText(text, lx + w + 6, ly + 4);
    lx += w + 6 + tw(text, "400 13px") + 22;
  };
  const purple = T.palette("purple");
  item(() => {
    ctx.save();
    roundRect(ctx, lx, ly - 5, 26, 10, 3);
    ctx.clip();
    ctx.fillStyle = mix(ctx, purple, T.bg, 0.45);
    ctx.fillRect(lx, ly - 5, 26, 10);
    ctx.fillStyle = purple;
    ctx.fillRect(lx, ly - 5, 14, 10);
    ctx.restore();
    return 26;
  }, "Filled part: done so far");
  item(() => {
    ctx.fillStyle = "#2f9e5b";
    ctx.beginPath();
    ctx.arc(lx + 9, ly, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.font = `700 11px ${font}`;
    ctx.fillText("✓", lx + 9 - tw("✓", "700 11px") / 2, ly + 4);
    return 18;
  }, "Done");
  item(() => (diamond(lx + 7, ly, 11, T.palette("blue"), false, false), 14), "Milestone");
  item(() => (diamond(lx + 7, ly, 11, T.palette("blue"), false, true), 14), "Pinned date (deadline)");

  return pdf ?? canvas;
}
