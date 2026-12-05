/**
 * A canvas that writes a vector PDF. It takes the same 2D drawing calls the PNG export makes
 * (paths, fills, strokes, arcs, clipping, transforms, dashes, transparency, text), so one drawing
 * routine gives both: pixels for the PNG, vector shapes and real, selectable text for the PDF.
 *
 * Text is set in Roboto, embedded (see pdfFonts.ts), as Unicode-mapped glyphs, so a PDF reader can
 * search it and copy it out. What Roboto can't draw (another type family, like the mono wordmark,
 * or scripts it lacks, like Chinese) goes in as a sharp picture of the text instead, as does the
 * logo. Coordinates are CSS px, as on the canvas; the page is sized in points (1px = 0.75pt).
 * No library: the PDF is written by hand, its streams compressed with the browser's zlib.
 */
import { robotoFonts, type PdfFont } from "./pdfFonts";

type M = [number, number, number, number, number, number];
const ID: M = [1, 0, 0, 1, 0, 0];
const mul = (m: M, n: M): M => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];
const ap = (m: M, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const n = (v: number) => (Math.abs(v) < 1e-6 ? "0" : (+v.toFixed(3)).toString());

/** A path's segments: M/L one point, C three, Z none. */
type Seg = { op: "M" | "L" | "C" | "Z"; p: number[] };

/** Path building, shared by the canvas's current path and Path2D stand-ins. Points go in through `xf`. */
class Builder {
  segs: Seg[] = [];
  xf: (x: number, y: number) => [number, number] = (x, y) => [x, y];
  private cur: [number, number] | null = null; // in the caller's space
  private start: [number, number] | null = null;
  moveTo(x: number, y: number) {
    this.segs.push({ op: "M", p: this.xf(x, y) });
    this.cur = this.start = [x, y];
  }
  lineTo(x: number, y: number) {
    if (!this.cur) return this.moveTo(x, y);
    this.segs.push({ op: "L", p: this.xf(x, y) });
    this.cur = [x, y];
  }
  bezierCurveTo(a: number, b: number, c: number, d: number, x: number, y: number) {
    if (!this.cur) this.moveTo(a, b);
    this.segs.push({ op: "C", p: [...this.xf(a, b), ...this.xf(c, d), ...this.xf(x, y)] });
    this.cur = [x, y];
  }
  quadraticCurveTo(cx: number, cy: number, x: number, y: number) {
    const [x0, y0] = this.cur ?? [cx, cy];
    this.bezierCurveTo(x0 + (2 / 3) * (cx - x0), y0 + (2 / 3) * (cy - y0), x + (2 / 3) * (cx - x), y + (2 / 3) * (cy - y), x, y);
  }
  closePath() {
    if (!this.cur) return;
    this.segs.push({ op: "Z", p: [] });
    this.cur = this.start;
  }
  /** An arc of `sweep` radians from angle `a0`, as cubic curves of at most a quarter turn each. */
  private sweep(cx: number, cy: number, r: number, a0: number, sweep: number) {
    const parts = Math.max(1, Math.ceil(Math.abs(sweep) / (Math.PI / 2) - 1e-9));
    const d = sweep / parts, k = (4 / 3) * Math.tan(d / 4);
    let a = a0;
    for (let i = 0; i < parts; i++) {
      const c0 = Math.cos(a), s0 = Math.sin(a), c1 = Math.cos(a + d), s1 = Math.sin(a + d);
      this.bezierCurveTo(cx + r * (c0 - k * s0), cy + r * (s0 + k * c0), cx + r * (c1 + k * s1), cy + r * (s1 - k * c1), cx + r * c1, cy + r * s1);
      a += d;
    }
  }
  arc(cx: number, cy: number, r: number, a0: number, a1: number, ccw = false) {
    let s = a1 - a0;
    if (!ccw) { if (s >= 2 * Math.PI) s = 2 * Math.PI; else while (s < 0) s += 2 * Math.PI; }
    else { if (s <= -2 * Math.PI) s = -2 * Math.PI; else while (s > 0) s -= 2 * Math.PI; }
    const sx = cx + r * Math.cos(a0), sy = cy + r * Math.sin(a0);
    if (this.cur) this.lineTo(sx, sy);
    else this.moveTo(sx, sy);
    if (r > 0 && s) this.sweep(cx, cy, r, a0, s);
  }
  arcTo(x1: number, y1: number, x2: number, y2: number, r: number) {
    if (!this.cur) return this.moveTo(x1, y1);
    const [x0, y0] = this.cur;
    const ax = x0 - x1, ay = y0 - y1, bx = x2 - x1, by = y2 - y1;
    const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
    const cross = ax * by - ay * bx;
    if (!r || !la || !lb || Math.abs(cross) < 1e-9) return this.lineTo(x1, y1);
    const ang = Math.acos(Math.max(-1, Math.min(1, (ax * bx + ay * by) / (la * lb))));
    const t = r / Math.tan(ang / 2);
    const t1x = x1 + (ax / la) * t, t1y = y1 + (ay / la) * t, t2x = x1 + (bx / lb) * t, t2y = y1 + (by / lb) * t;
    const bisx = ax / la + bx / lb, bisy = ay / la + by / lb, bl = Math.hypot(bisx, bisy);
    const dist = r / Math.sin(ang / 2), cx = x1 + (bisx / bl) * dist, cy = y1 + (bisy / bl) * dist;
    this.lineTo(t1x, t1y);
    const a0 = Math.atan2(t1y - cy, t1x - cx), a1 = Math.atan2(t2y - cy, t2x - cx);
    let s = a1 - a0;
    while (s > Math.PI) s -= 2 * Math.PI;
    while (s < -Math.PI) s += 2 * Math.PI;
    this.sweep(cx, cy, r, a0, s);
  }
  rect(x: number, y: number, w: number, h: number) {
    this.moveTo(x, y);
    this.lineTo(x + w, y);
    this.lineTo(x + w, y + h);
    this.lineTo(x, y + h);
    this.closePath();
  }
  roundRect(x: number, y: number, w: number, h: number, radii: number | number[] = 0) {
    const r = Math.max(0, Math.min(Array.isArray(radii) ? radii[0] ?? 0 : radii, Math.abs(w) / 2, Math.abs(h) / 2));
    if (!r) return this.rect(x, y, w, h);
    this.moveTo(x + r, y);
    this.arcTo(x + w, y, x + w, y + h, r);
    this.arcTo(x + w, y + h, x, y + h, r);
    this.arcTo(x, y + h, x, y, r);
    this.arcTo(x, y, x + w, y, r);
    this.closePath();
  }
}

/** Stands in for Path2D: built in its own space, placed by the canvas's transform when drawn. */
export class PdfPath extends Builder {
  constructor(d?: string) {
    super();
    if (d) this.svg(d);
  }
  /** An SVG path's M, L, H, V, C, Q, Z (absolute or relative). */
  private svg(d: string) {
    const tok = d.match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/g) ?? [];
    let i = 0, cmd = "", x = 0, y = 0, sx = 0, sy = 0;
    const num = () => Number(tok[i++]);
    while (i < tok.length) {
      if (/[a-zA-Z]/.test(tok[i])) cmd = tok[i++];
      const rel = cmd === cmd.toLowerCase(), C = cmd.toUpperCase();
      const ox = rel ? x : 0, oy = rel ? y : 0;
      if (C === "M") { x = ox + num(); y = oy + num(); this.moveTo(x, y); sx = x; sy = y; cmd = rel ? "l" : "L"; }
      else if (C === "L") { x = ox + num(); y = oy + num(); this.lineTo(x, y); }
      else if (C === "H") { x = ox + num(); this.lineTo(x, y); }
      else if (C === "V") { y = oy + num(); this.lineTo(x, y); }
      else if (C === "C") { const a = ox + num(), b = oy + num(), c = ox + num(), e = oy + num(); x = ox + num(); y = oy + num(); this.bezierCurveTo(a, b, c, e, x, y); }
      else if (C === "Q") { const a = ox + num(), b = oy + num(); x = ox + num(); y = oy + num(); this.quadraticCurveTo(a, b, x, y); }
      else if (C === "Z") { this.closePath(); x = sx; y = sy; }
      else i++; // anything else (unused here): skipped
    }
  }
}

type Img = { w: number; h: number; rgba: Uint8ClampedArray };
type State = {
  m: M;
  fill: string;
  stroke: string;
  lineWidth: number;
  lineJoin: CanvasLineJoin;
  lineCap: CanvasLineCap;
  alpha: number;
  font: string;
  align: CanvasTextAlign;
  baseline: CanvasTextBaseline;
  dash: number[];
};

const zlib = async (data: Uint8Array<ArrayBuffer>) =>
  new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer());

/** How sharp the pictures (logo, text Roboto can't set) are: this many dots per CSS px. */
const RASTER = 4;

export class PdfCanvas {
  private s: State = { m: ID, fill: "#000000", stroke: "#000000", lineWidth: 1, lineJoin: "miter", lineCap: "butt", alpha: 1, font: "10px sans-serif", align: "start", baseline: "alphabetic", dash: [] };
  private stack: State[] = [];
  private path = new Builder();
  private out: string[] = [];
  private helper = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
  private colors = new Map<string, [number, number, number, number]>();
  private alphas = new Map<string, string>();
  private images: Img[] = [];
  private used = new Map<PdfFont, Map<number, number>>(); // font → glyph → character
  filter = "none"; // accepted, not drawn (a PDF has no blur)

  private constructor(readonly width: number, readonly height: number, private fonts: Map<number, PdfFont[]>) {}

  /** A page `width` × `height` CSS px, with Roboto (400, 600, 700) ready. */
  static async create(width: number, height: number): Promise<PdfCanvas> {
    const fonts = new Map<number, PdfFont[]>();
    for (const w of [400, 600, 700]) fonts.set(w, await robotoFonts(w).catch(() => []));
    return new PdfCanvas(width, height, fonts);
  }

  // ---- state -------------------------------------------------------------------------------
  save() { this.stack.push({ ...this.s, dash: [...this.s.dash] }); this.out.push("q"); }
  restore() { const s = this.stack.pop(); if (s) { this.s = s; this.out.push("Q"); } }
  translate(x: number, y: number) { this.s.m = mul(this.s.m, [1, 0, 0, 1, x, y]); }
  scale(x: number, y: number) { this.s.m = mul(this.s.m, [x, 0, 0, y, 0, 0]); }
  rotate(a: number) { const c = Math.cos(a), s = Math.sin(a); this.s.m = mul(this.s.m, [c, s, -s, c, 0, 0]); }
  setTransform(a: number, b: number, c: number, d: number, e: number, f: number) { this.s.m = [a, b, c, d, e, f]; }
  resetTransform() { this.s.m = ID; }
  /** Read back the way a canvas does (normalised), so code that mixes colours this way works. */
  private norm(v: string) { this.helper.fillStyle = "#000"; this.helper.fillStyle = v; return String(this.helper.fillStyle); }
  get fillStyle(): string { return this.s.fill; }
  set fillStyle(v: string | CanvasGradient | CanvasPattern) { if (typeof v === "string") this.s.fill = this.norm(v); }
  get strokeStyle(): string { return this.s.stroke; }
  set strokeStyle(v: string | CanvasGradient | CanvasPattern) { if (typeof v === "string") this.s.stroke = this.norm(v); }
  get lineWidth() { return this.s.lineWidth; }
  set lineWidth(v: number) { if (v > 0) this.s.lineWidth = v; }
  get lineJoin() { return this.s.lineJoin; }
  set lineJoin(v: CanvasLineJoin) { this.s.lineJoin = v; }
  get lineCap() { return this.s.lineCap; }
  set lineCap(v: CanvasLineCap) { this.s.lineCap = v; }
  get globalAlpha() { return this.s.alpha; }
  set globalAlpha(v: number) { this.s.alpha = Math.max(0, Math.min(1, v)); }
  get font() { return this.s.font; }
  set font(v: string) { this.s.font = v; }
  get textAlign() { return this.s.align; }
  set textAlign(v: CanvasTextAlign) { this.s.align = v; }
  get textBaseline() { return this.s.baseline; }
  set textBaseline(v: CanvasTextBaseline) { this.s.baseline = v; }
  setLineDash(d: number[]) { this.s.dash = [...d]; }
  getLineDash() { return [...this.s.dash]; }
  measureText(t: string) { this.helper.font = this.s.font; return this.helper.measureText(t); }

  // ---- colour ------------------------------------------------------------------------------
  /** A CSS colour as 0–1 RGB plus alpha: painted on the helper and read back, so any CSS works. */
  private rgba(css: string): [number, number, number, number] {
    let c = this.colors.get(css);
    if (!c) {
      const h = this.helper;
      h.clearRect(0, 0, 1, 1);
      h.fillStyle = css;
      h.fillRect(0, 0, 1, 1);
      const d = h.getImageData(0, 0, 1, 1).data;
      const a = d[3] / 255;
      c = a ? [d[0] / 255 / a, d[1] / 255 / a, d[2] / 255 / a, a] : [0, 0, 0, 0];
      c = [Math.min(1, c[0]), Math.min(1, c[1]), Math.min(1, c[2]), c[3]];
      this.colors.set(css, c);
    }
    return c;
  }
  /** Set the fill (or stroke) colour and the transparency it needs. */
  private paint(css: string, stroke: boolean) {
    const [r, g, b, a] = this.rgba(css);
    this.out.push(`${n(r)} ${n(g)} ${n(b)} ${stroke ? "RG" : "rg"}`);
    const alpha = +(a * this.s.alpha).toFixed(3);
    const key = `${stroke ? "S" : "F"}${alpha}`;
    if (!this.alphas.has(key)) this.alphas.set(key, `GS${this.alphas.size}`);
    this.out.push(`/${this.alphas.get(key)} gs`);
  }

  // ---- paths -------------------------------------------------------------------------------
  private here() { const m = this.s.m; this.path.xf = (x, y) => ap(m, x, y); return this.path; }
  beginPath() { this.path = new Builder(); }
  moveTo(x: number, y: number) { this.here().moveTo(x, y); }
  lineTo(x: number, y: number) { this.here().lineTo(x, y); }
  bezierCurveTo(a: number, b: number, c: number, d: number, x: number, y: number) { this.here().bezierCurveTo(a, b, c, d, x, y); }
  quadraticCurveTo(a: number, b: number, x: number, y: number) { this.here().quadraticCurveTo(a, b, x, y); }
  arc(cx: number, cy: number, r: number, a0: number, a1: number, ccw?: boolean) { this.here().arc(cx, cy, r, a0, a1, ccw); }
  arcTo(a: number, b: number, c: number, d: number, r: number) { this.here().arcTo(a, b, c, d, r); }
  rect(x: number, y: number, w: number, h: number) { this.here().rect(x, y, w, h); }
  roundRect(x: number, y: number, w: number, h: number, r?: number | number[]) { this.here().roundRect(x, y, w, h, r); }
  closePath() { this.path.closePath(); }
  /** The segments to draw: the current path (already placed) or a Path2D stand-in, placed now. */
  private segsOf(p?: unknown): Seg[] {
    if (!(p instanceof PdfPath)) return this.path.segs;
    const m = this.s.m;
    return p.segs.map((s) => {
      const q: number[] = [];
      for (let i = 0; i < s.p.length; i += 2) q.push(...ap(m, s.p[i], s.p[i + 1]));
      return { op: s.op, p: q };
    });
  }
  private emit(segs: Seg[]) {
    for (const s of segs) {
      if (s.op === "M") this.out.push(`${n(s.p[0])} ${n(s.p[1])} m`);
      else if (s.op === "L") this.out.push(`${n(s.p[0])} ${n(s.p[1])} l`);
      else if (s.op === "C") this.out.push(`${s.p.map(n).join(" ")} c`);
      else this.out.push("h");
    }
  }
  /** The transform's scale, for line widths and dashes. */
  private k() { const m = this.s.m; return Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1; }
  private strokeState() {
    const k = this.k();
    this.out.push(`${n(this.s.lineWidth * k)} w ${{ butt: 0, round: 1, square: 2 }[this.s.lineCap]} J ${{ miter: 0, round: 1, bevel: 2 }[this.s.lineJoin]} j`);
    this.out.push(`[${this.s.dash.map((d) => n(d * k)).join(" ")}] 0 d`);
  }
  fill(a?: unknown, b?: CanvasFillRule) {
    const rule = typeof a === "string" ? a : b;
    const segs = this.segsOf(a);
    if (!segs.length) return;
    this.paint(this.s.fill, false);
    this.emit(segs);
    this.out.push(rule === "evenodd" ? "f*" : "f");
  }
  stroke(p?: unknown) {
    const segs = this.segsOf(p);
    if (!segs.length) return;
    this.paint(this.s.stroke, true);
    this.strokeState();
    this.emit(segs);
    this.out.push("S");
  }
  clip(a?: unknown, b?: CanvasFillRule) {
    const rule = typeof a === "string" ? a : b;
    const segs = this.segsOf(a);
    this.emit(segs.length ? segs : [{ op: "M", p: [0, 0] }, { op: "Z", p: [] }]);
    this.out.push(rule === "evenodd" ? "W* n" : "W n");
  }
  fillRect(x: number, y: number, w: number, h: number) { const p = new PdfPath(); p.rect(x, y, w, h); this.fill(p); }
  strokeRect(x: number, y: number, w: number, h: number) { const p = new PdfPath(); p.rect(x, y, w, h); this.stroke(p); }
  clearRect() { /* the page starts blank */ }

  // ---- text --------------------------------------------------------------------------------
  private parseFont() {
    const m = this.s.font.match(/(?:(\d{3}|bold|normal)\s+)?(\d+(?:\.\d+)?)px\s+(.+)$/);
    const weight = !m?.[1] ? 400 : m[1] === "bold" ? 700 : m[1] === "normal" ? 400 : +m[1];
    return { weight, size: m ? +m[2] : 10, family: m?.[3] ?? "" };
  }
  /** Where the text starts (its left end, on its baseline), for the current alignment and baseline. */
  private origin(text: string, x: number, y: number): [number, number] {
    const mt = this.measureText(text);
    const w = mt.width;
    const left = this.s.align === "center" ? x - w / 2 : this.s.align === "right" || this.s.align === "end" ? x - w : x;
    const asc = mt.fontBoundingBoxAscent ?? 0, desc = mt.fontBoundingBoxDescent ?? 0;
    const b = this.s.baseline;
    const dy = b === "top" || b === "hanging" ? asc : b === "middle" ? (asc - desc) / 2 : b === "bottom" || b === "ideographic" ? -desc : 0;
    return [left, y + dy];
  }
  fillText(text: string, x: number, y: number) { this.text(text, x, y, false); }
  strokeText(text: string, x: number, y: number) { this.text(text, x, y, true); }
  private text(text: string, x: number, y: number, stroke: boolean) {
    if (!text) return;
    const { weight, size, family } = this.parseFont();
    const [x0, y0] = this.origin(text, x, y);
    const fonts = /roboto(?!\s*mono)/i.test(family) || !/mono/i.test(family) ? this.fonts.get([400, 600, 700].reduce((a, b) => (Math.abs(b - weight) < Math.abs(a - weight) ? b : a))) ?? [] : [];
    // Runs: consecutive characters drawn by the same font (null: no Roboto font has them).
    const runs: { font: PdfFont | null; text: string }[] = [];
    for (const ch of text) {
      const cp = ch.codePointAt(0)!;
      const f = fonts.find((ff) => ff.cmap.has(cp)) ?? null;
      const last = runs[runs.length - 1];
      if (last && last.font === f) last.text += ch;
      else runs.push({ font: f, text: ch });
    }
    let dx = 0;
    for (const r of runs) {
      const w = this.measureText(r.text).width;
      if (r.font) this.glyphs(r.font, r.text, x0 + dx, y0, size, stroke);
      else if (!stroke) this.rasterText(r.text, x0 + dx, y0, size);
      dx += w;
    }
  }
  private glyphs(f: PdfFont, text: string, x: number, y: number, size: number, stroke: boolean) {
    const used = this.used.get(f) ?? new Map<number, number>();
    this.used.set(f, used);
    let hex = "";
    for (const ch of text) {
      const cp = ch.codePointAt(0)!, gid = f.cmap.get(cp) ?? 0;
      used.set(gid, cp);
      hex += gid.toString(16).padStart(4, "0");
    }
    const m = mul(this.s.m, [1, 0, 0, -1, x, y]); // glyphs' y runs up; the page's (flipped) runs down
    this.paint(stroke ? this.s.stroke : this.s.fill, stroke);
    if (stroke) this.strokeState();
    this.out.push(`BT /${this.fontKey(f)} ${n(size)} Tf ${stroke ? 1 : 0} Tr ${m.map(n).join(" ")} Tm <${hex}> Tj ET`);
  }
  private fontKeys = new Map<PdfFont, string>();
  private fontKey(f: PdfFont) {
    if (!this.fontKeys.has(f)) this.fontKeys.set(f, `F${this.fontKeys.size}`);
    return this.fontKeys.get(f)!;
  }
  /** Text no Roboto font can set: a sharp picture of it, where it would be. */
  private rasterText(text: string, x: number, y: number, size: number) {
    const h = this.helper;
    h.font = this.s.font;
    const mt = h.measureText(text);
    const asc = Math.ceil(mt.fontBoundingBoxAscent ?? size), desc = Math.ceil(mt.fontBoundingBoxDescent ?? size * 0.3);
    const w = Math.ceil(mt.width) + 2, ht = asc + desc;
    const c = document.createElement("canvas");
    c.width = w * RASTER;
    c.height = ht * RASTER;
    const g = c.getContext("2d")!;
    g.scale(RASTER, RASTER);
    g.font = this.s.font;
    g.fillStyle = this.s.fill;
    g.globalAlpha = this.s.alpha;
    g.textBaseline = "alphabetic";
    g.fillText(text, 0, asc);
    this.place({ w: c.width, h: c.height, rgba: g.getImageData(0, 0, c.width, c.height).data }, x, y - asc, w, ht);
  }
  drawImage(img: CanvasImageSource, x: number, y: number, w: number, h: number) {
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(w * RASTER));
    c.height = Math.max(1, Math.round(h * RASTER));
    const g = c.getContext("2d")!;
    g.drawImage(img, 0, 0, c.width, c.height);
    this.place({ w: c.width, h: c.height, rgba: g.getImageData(0, 0, c.width, c.height).data }, x, y, w, h);
  }
  private place(img: Img, x: number, y: number, w: number, h: number) {
    this.images.push(img);
    const m = mul(this.s.m, [w, 0, 0, -h, x, y + h]); // the image's unit square, its top row at y
    this.out.push(`q ${m.map(n).join(" ")} cm /Im${this.images.length - 1} Do Q`);
  }

  // ---- the file ----------------------------------------------------------------------------
  async toPdf(): Promise<Blob> {
    const enc = new TextEncoder();
    const W = +(this.width * 0.75).toFixed(2), H = +(this.height * 0.75).toFixed(2);
    // CSS px with y running down, as drawn: scaled to points and flipped once for the whole page.
    const content = `0.75 0 0 -0.75 0 ${H} cm\n${this.out.join("\n")}`;
    const objs: (string | Uint8Array<ArrayBuffer>)[][] = [];
    const add = (...parts: (string | Uint8Array<ArrayBuffer>)[]) => (objs.push(parts), objs.length);
    const stream = async (dict: string, data: Uint8Array<ArrayBuffer>, compress = true) => {
      const body = compress ? await zlib(data) : data;
      return add(`<< ${dict}${compress ? " /Filter /FlateDecode" : ""} /Length ${body.length} >>\nstream\n`, body, "\nendstream");
    };
    // fonts
    const fontRefs: string[] = [];
    for (const [f, key] of this.fontKeys) {
      const used = this.used.get(f) ?? new Map();
      const per = 1000 / f.unitsPerEm;
      const gids = [...used.keys()].sort((a, b) => a - b);
      const widths = gids.map((g) => `${g} [${Math.round(f.advance(g) * per)}]`).join(" ");
      const file = await stream(`/Length1 ${f.sfnt.length}`, f.sfnt);
      const desc = add(`<< /Type /FontDescriptor /FontName /${f.name} /Flags 32 /FontBBox [${f.bbox.map((v) => Math.round(v * per)).join(" ")}] /ItalicAngle 0 /Ascent ${Math.round(f.ascent * per)} /Descent ${Math.round(f.descent * per)} /CapHeight ${Math.round(f.capHeight * per)} /StemV 80 /FontFile2 ${file} 0 R >>`);
      const cid = add(`<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${f.name} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${desc} 0 R /DW 0 /W [${widths}] /CIDToGIDMap /Identity >>`);
      // ToUnicode: so the text can be searched and copied out as what it says
      const hex4 = (v: number) => v.toString(16).padStart(4, "0");
      const utf16 = (cp: number) => (cp > 0xffff ? hex4(0xd800 + ((cp - 0x10000) >> 10)) + hex4(0xdc00 + ((cp - 0x10000) & 0x3ff)) : hex4(cp));
      const map = gids.map((g) => `<${hex4(g)}> <${utf16(used.get(g))}>`);
      const chunks: string[] = [];
      for (let i = 0; i < map.length; i += 100) chunks.push(`${Math.min(100, map.length - i)} beginbfchar\n${map.slice(i, i + 100).join("\n")}\nendbfchar`);
      const cmap = `/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n${chunks.join("\n")}\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend`;
      const tu = await stream("", enc.encode(cmap));
      const t0 = add(`<< /Type /Font /Subtype /Type0 /BaseFont /${f.name} /Encoding /Identity-H /DescendantFonts [${cid} 0 R] /ToUnicode ${tu} 0 R >>`);
      fontRefs.push(`/${key} ${t0} 0 R`);
    }
    // images: colour, with their transparency as a soft mask
    const imgRefs: string[] = [];
    for (let i = 0; i < this.images.length; i++) {
      const { w, h, rgba } = this.images[i];
      const rgb = new Uint8Array(new ArrayBuffer(w * h * 3)), a = new Uint8Array(new ArrayBuffer(w * h));
      for (let p = 0; p < w * h; p++) {
        rgb[p * 3] = rgba[p * 4];
        rgb[p * 3 + 1] = rgba[p * 4 + 1];
        rgb[p * 3 + 2] = rgba[p * 4 + 2];
        a[p] = rgba[p * 4 + 3];
      }
      const mask = await stream(`/Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceGray /BitsPerComponent 8`, a);
      const im = await stream(`/Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /SMask ${mask} 0 R`, rgb);
      imgRefs.push(`/Im${i} ${im} 0 R`);
    }
    const gs = [...this.alphas].map(([k, name]) => `/${name} << /${k[0] === "S" ? "CA" : "ca"} ${k.slice(1)} >>`).join(" ");
    const contents = await stream("", enc.encode(content));
    const res = `<< /Font << ${fontRefs.join(" ")} >> /XObject << ${imgRefs.join(" ")} >> /ExtGState << ${gs} >> >>`;
    // fixed numbers for the tree: catalog, pages, page come last
    const pageN = objs.length + 3, pagesN = objs.length + 2, catN = objs.length + 1;
    add(`<< /Type /Catalog /Pages ${pagesN} 0 R >>`);
    add(`<< /Type /Pages /Kids [${pageN} 0 R] /Count 1 >>`);
    add(`<< /Type /Page /Parent ${pagesN} 0 R /MediaBox [0 0 ${W} ${H}] /Resources ${res} /Contents ${contents} 0 R >>`);
    // write
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    let len = 0;
    const push = (x: string | Uint8Array<ArrayBuffer>) => {
      const b = typeof x === "string" ? enc.encode(x) : x;
      chunks.push(b);
      len += b.length;
    };
    push("%PDF-1.7\n%\xE2\xE3\xCF\xD3\n");
    const offsets: number[] = [];
    objs.forEach((parts, i) => {
      offsets.push(len);
      push(`${i + 1} 0 obj\n`);
      parts.forEach(push);
      push("\nendobj\n");
    });
    const xref = len;
    push(`xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`);
    push(`trailer\n<< /Size ${objs.length + 1} /Root ${catN} 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    return new Blob(chunks, { type: "application/pdf" });
  }
}
