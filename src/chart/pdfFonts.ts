/**
 * Roboto for the vector PDF: the static font files (@fontsource/roboto, WOFF) turned back into
 * plain TrueType, which a PDF can embed, with what the PDF needs from each: which glyph draws each
 * character (cmap), how wide each glyph is (hmtx), and the font's size and outline box. Fontsource
 * splits Roboto by script (latin, latin-ext, greek, cyrillic, vietnamese…), so a weight is several
 * fonts; a character is drawn with the first that has it. No library: WOFF tables are zlib, which the
 * browser's DecompressionStream inflates.
 */

/** Every Roboto file the package has, by name ("roboto-latin-400-normal.woff" → its URL). */
const FILES = import.meta.glob("/node_modules/@fontsource/roboto/files/roboto-*-normal.woff", { query: "?url", import: "default", eager: true }) as Record<string, string>;
/** Scripts, most used first (a character is drawn with the first font that has it). */
const SUBSETS = ["latin", "latin-ext", "vietnamese", "greek", "greek-ext", "cyrillic", "cyrillic-ext", "symbols", "math"];

export type PdfFont = {
  /** PostScript-style name, unique per file: "Roboto-700-latin". */
  name: string;
  sfnt: Uint8Array<ArrayBuffer>;
  unitsPerEm: number;
  ascent: number;
  descent: number;
  capHeight: number;
  bbox: [number, number, number, number];
  /** character code → glyph id */
  cmap: Map<number, number>;
  /** a glyph's advance width, in font units */
  advance: (gid: number) => number;
};

const inflate = async (data: Uint8Array<ArrayBuffer>) =>
  new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate"))).arrayBuffer());

/** WOFF 1.0 → the TrueType file it was made from. */
async function woffToSfnt(buf: ArrayBuffer): Promise<Uint8Array<ArrayBuffer>> {
  const v = new DataView(buf);
  if (v.getUint32(0) !== 0x774f4646) throw new Error("Not a WOFF font");
  const flavor = v.getUint32(4), n = v.getUint16(12);
  const tables: { tag: number; data: Uint8Array<ArrayBuffer>; sum: number }[] = [];
  for (let i = 0; i < n; i++) {
    const e = 44 + i * 20;
    const tag = v.getUint32(e), off = v.getUint32(e + 4), comp = v.getUint32(e + 8), orig = v.getUint32(e + 12), sum = v.getUint32(e + 16);
    const raw = new Uint8Array(buf.slice(off, off + comp));
    tables.push({ tag, data: comp < orig ? await inflate(raw) : raw, sum });
  }
  tables.sort((a, b) => a.tag - b.tag);
  const head = 12 + 16 * n;
  const size = tables.reduce((s, t) => s + ((t.data.length + 3) & ~3), head);
  const out = new Uint8Array(new ArrayBuffer(size));
  const o = new DataView(out.buffer);
  const es = Math.floor(Math.log2(n)), sr = 2 ** es * 16;
  o.setUint32(0, flavor);
  o.setUint16(4, n);
  o.setUint16(6, sr);
  o.setUint16(8, es);
  o.setUint16(10, n * 16 - sr);
  let at = head;
  tables.forEach((t, i) => {
    o.setUint32(12 + i * 16, t.tag);
    o.setUint32(16 + i * 16, t.sum);
    o.setUint32(20 + i * 16, at);
    o.setUint32(24 + i * 16, t.data.length);
    out.set(t.data, at);
    at += (t.data.length + 3) & ~3;
  });
  return out;
}

function parse(name: string, sfnt: Uint8Array<ArrayBuffer>): PdfFont {
  const v = new DataView(sfnt.buffer);
  const dir = new Map<string, number>();
  for (let i = 0, n = v.getUint16(4); i < n; i++) {
    const e = 12 + i * 16;
    dir.set(String.fromCharCode(v.getUint8(e), v.getUint8(e + 1), v.getUint8(e + 2), v.getUint8(e + 3)), v.getUint32(e + 8));
  }
  const at = (t: string) => {
    const x = dir.get(t);
    if (x === undefined) throw new Error(`Font ${name} has no ${t} table`);
    return x;
  };
  const head = at("head"), hhea = at("hhea"), hmtx = at("hmtx"), cmapT = at("cmap");
  const unitsPerEm = v.getUint16(head + 18);
  const bbox: [number, number, number, number] = [v.getInt16(head + 36), v.getInt16(head + 38), v.getInt16(head + 40), v.getInt16(head + 42)];
  const ascent = v.getInt16(hhea + 4), descent = v.getInt16(hhea + 6), nh = v.getUint16(hhea + 34);
  const os2 = dir.get("OS/2");
  const capHeight = os2 !== undefined && v.getUint16(os2) >= 2 ? v.getInt16(os2 + 88) : Math.round(ascent * 0.7);
  const advance = (gid: number) => v.getUint16(hmtx + 4 * Math.min(gid, nh - 1));
  // cmap: the Windows Unicode subtable (format 12 for the full range, else format 4)
  const cmap = new Map<number, number>();
  let f4 = -1, f12 = -1;
  for (let i = 0, n = v.getUint16(cmapT + 2); i < n; i++) {
    const e = cmapT + 4 + i * 8, plat = v.getUint16(e), enc = v.getUint16(e + 2), off = cmapT + v.getUint32(e + 4);
    const fmt = v.getUint16(off);
    if (fmt === 12 && (plat === 3 || plat === 0)) f12 = off;
    if (fmt === 4 && ((plat === 3 && enc === 1) || plat === 0)) f4 = off;
  }
  if (f12 >= 0) {
    for (let g = 0, n = v.getUint32(f12 + 12); g < n; g++) {
      const e = f12 + 16 + g * 12, s = v.getUint32(e), end = v.getUint32(e + 4), gid = v.getUint32(e + 8);
      for (let c = s; c <= end; c++) cmap.set(c, gid + c - s);
    }
  } else if (f4 >= 0) {
    const seg = v.getUint16(f4 + 6) / 2;
    const ends = f4 + 14, starts = ends + seg * 2 + 2, deltas = starts + seg * 2, ranges = deltas + seg * 2;
    for (let i = 0; i < seg; i++) {
      const end = v.getUint16(ends + i * 2), s = v.getUint16(starts + i * 2), d = v.getInt16(deltas + i * 2), ro = v.getUint16(ranges + i * 2);
      for (let c = s; c <= end && c !== 0xffff; c++) {
        let gid: number;
        if (!ro) gid = (c + d) & 0xffff;
        else {
          const g = v.getUint16(ranges + i * 2 + ro + (c - s) * 2);
          gid = g ? (g + d) & 0xffff : 0;
        }
        if (gid) cmap.set(c, gid);
      }
    }
  }
  return { name, sfnt, unitsPerEm, ascent, descent, capHeight, bbox, cmap, advance };
}

const cache = new Map<number, Promise<PdfFont[]>>();
/** Roboto at `weight` (400, 600 or 700): its fonts, by script, most used first. */
export function robotoFonts(weight: number): Promise<PdfFont[]> {
  const w = [400, 600, 700].reduce((a, b) => (Math.abs(b - weight) < Math.abs(a - weight) ? b : a));
  if (!cache.has(w)) {
    cache.set(
      w,
      Promise.all(
        SUBSETS.map(async (sub) => {
          const url = Object.entries(FILES).find(([k]) => k.endsWith(`/roboto-${sub}-${w}-normal.woff`))?.[1];
          if (!url) return null;
          const buf = await (await fetch(url)).arrayBuffer();
          return parse(`Roboto-${w}-${sub}`, await woffToSfnt(buf));
        }),
      ).then((fs) => fs.filter((f): f is PdfFont => !!f)),
    );
  }
  return cache.get(w)!;
}
