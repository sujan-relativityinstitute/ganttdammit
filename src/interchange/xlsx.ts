/**
 * A small Excel (.xlsx) writer for the task table, with no library: an Office Open XML package
 * (a zip of XML parts, stored uncompressed). Dates are real Excel dates (sortable, in the reader's
 * own date format), % Done a percentage, names indented by level with groups in bold, and the rows
 * grouped by outline level so Excel's [+]/[−] can fold them. The header row stays in view.
 */
import type { Cell, Table } from "./table";

const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Excel's day number for a calendar date (days since 1899-12-30). */
const serial = (d: Date) => (Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(1899, 11, 30)) / 86_400_000;

/** A1-style column letters: 0 → A, 25 → Z, 26 → AA. */
const colName = (k: number): string => (k < 26 ? String.fromCharCode(65 + k) : colName(Math.floor(k / 26) - 1) + String.fromCharCode(65 + (k % 26)));

const MAX_INDENT = 10;
// Cell styles (cellXfs), by index: 0 plain, 1 header (bold), 2 date, 3 percent,
// then names: 4 + level (plain), 4 + MAX_INDENT + 1 + level (bold, for groups).
const STYLE = { plain: 0, header: 1, date: 2, pct: 3, name: (level: number, bold: boolean) => 4 + (bold ? MAX_INDENT + 1 : 0) + Math.min(level, MAX_INDENT) };

function stylesXml(): string {
  const names: string[] = [];
  for (const bold of [0, 1]) for (let i = 0; i <= MAX_INDENT; i++) names.push(`<xf numFmtId="0" fontId="${bold}" fillId="0" borderId="0" applyFont="1" applyAlignment="1"><alignment indent="${i}"/></xf>`);
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>
<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="${4 + names.length}">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>
<xf numFmtId="0" fontId="1" fillId="0" borderId="0" applyFont="1"/>
<xf numFmtId="14" fontId="0" fillId="0" borderId="0" applyNumberFormat="1"/>
<xf numFmtId="9" fontId="0" fillId="0" borderId="0" applyNumberFormat="1"/>
${names.join("\n")}
</cellXfs>
</styleSheet>`;
}

function sheetXml(t: Table): string {
  const cell = (c: Cell, ref: string, style?: number): string => {
    if (!c) return "";
    if ("date" in c) return `<c r="${ref}" s="${STYLE.date}"><v>${serial(c.date)}</v></c>`;
    if ("num" in c) return `<c r="${ref}"${c.pct ? ` s="${STYLE.pct}"` : ""}><v>${c.num}</v></c>`;
    return `<c r="${ref}" t="inlineStr"${style !== undefined ? ` s="${style}"` : ""}><is><t xml:space="preserve">${xml(c.text)}</t></is></c>`;
  };
  const head = `<row r="1">${t.header.map((h, k) => `<c r="${colName(k)}1" t="inlineStr" s="${STYLE.header}"><is><t>${xml(h)}</t></is></c>`).join("")}</row>`;
  const rows = t.body.map((r, i) => {
    const n = i + 2, level = t.levels[i];
    const cells = r.map((c, k) => cell(c, `${colName(k)}${n}`, k === 1 ? STYLE.name(level, t.groups[i]) : undefined)).join("");
    return `<row r="${n}"${level ? ` outlineLevel="${Math.min(level, 7)}"` : ""}>${cells}</row>`;
  });
  const maxLevel = Math.min(7, Math.max(0, ...t.levels));
  // Widths: about the longest value in each column (names count their indent), within reason.
  const widths = t.header.map((h, k) => {
    let w = h.length;
    t.body.forEach((r, i) => {
      const c = r[k];
      const len = !c ? 0 : "date" in c ? 10 : "num" in c ? String(c.num).length + 1 : c.text.length + (k === 1 ? t.levels[i] * 2 : 0);
      w = Math.max(w, len);
    });
    return Math.min(60, w + 2);
  });
  const cols = `<cols>${widths.map((w, k) => `<col min="${k + 1}" max="${k + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<sheetPr><outlinePr summaryBelow="0"/></sheetPr>
<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
<sheetFormatPr defaultRowHeight="15"${maxLevel ? ` outlineLevelRow="${maxLevel}"` : ""}/>
${cols}
<sheetData>${head}${rows.join("")}</sheetData>
</worksheet>`;
}

/** The workbook: one sheet, named after the project (Excel allows 31 characters, no []:*?/\). */
export function tableToXlsx(t: Table, sheetName: string): Blob {
  const name = xml((sheetName.replace(/[[\]:*?/\\]/g, " ").trim() || "Tasks").slice(0, 31));
  const files: [string, string][] = [
    ["[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`],
    ["_rels/.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`],
    ["xl/workbook.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheets><sheet name="${name}" sheetId="1" r:id="rId1"/></sheets>
</workbook>`],
    ["xl/_rels/workbook.xml.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`],
    ["xl/styles.xml", stylesXml()],
    ["xl/worksheets/sheet1.xml", sheetXml(t)],
  ];
  return new Blob([zip(files)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}

// ---- a minimal zip (stored entries, no compression) ----------------------------------------

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(b: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function zip(files: [string, string][]): Uint8Array<ArrayBuffer> {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [], central: Uint8Array[] = [];
  let offset = 0;
  for (const [path, text] of files) {
    const name = enc.encode(path), data = enc.encode(text), crc = crc32(data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true); // local file header
    local.setUint16(4, 20, true); // version needed
    local.setUint16(6, 0x0800, true); // UTF-8 names
    local.setUint16(8, 0, true); // stored
    local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, name.length, true);
    parts.push(new Uint8Array(local.buffer), name, data);
    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 0x02014b50, true); // central directory header
    cen.setUint16(4, 20, true);
    cen.setUint16(6, 20, true);
    cen.setUint16(8, 0x0800, true);
    cen.setUint16(10, 0, true);
    cen.setUint32(16, crc, true);
    cen.setUint32(20, data.length, true);
    cen.setUint32(24, data.length, true);
    cen.setUint16(28, name.length, true);
    cen.setUint32(42, offset, true);
    central.push(new Uint8Array(cen.buffer), name);
    offset += 30 + name.length + data.length;
  }
  const cenSize = central.reduce((n, b) => n + b.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); // end of central directory
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, cenSize, true);
  end.setUint32(16, offset, true);
  const all = [...parts, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(new ArrayBuffer(all.reduce((n, b) => n + b.length, 0)));
  let at = 0;
  for (const b of all) {
    out.set(b, at);
    at += b.length;
  }
  return out;
}
