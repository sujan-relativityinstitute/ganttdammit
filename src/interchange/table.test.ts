import { beforeEach, describe, expect, it } from "vitest";
import { setWorkWeek } from "../model/calendar";
import { addLink, createTask, setOwner, setProgress } from "../model/ops";
import { edit, emptyProject, outlineRows, type Draft } from "../model/project";
import { parseOutline } from "../entry/pasteOutline";
import { formatDate } from "../entry/dateFormat";
import { tableToCsv, tableToHtml, tableToTsv, taskTable } from "./table";
import { tableToXlsx, zip } from "./xlsx";

beforeEach(() => setWorkWeek([false, true, true, true, true, true, false])); // Mon–Fri

const D = (m: number, d: number) => new Date(2027, m - 1, d);
function plan() {
  const ids: Record<string, string> = {};
  const { project } = edit(emptyProject(), (d: Draft) => {
    const t = (name: string, start: Date, dur: number, parent?: string) => {
      ids[name] = createTask(d, { parentId: parent ? ids[parent] : null, start });
      d.updateTask(ids[name], { text: name, duration: dur });
    };
    t("Build", D(1, 4), 1);
    t("Frame, walls", D(1, 4), 5, "Build"); // a comma, for the CSV
    t("Roof", D(1, 11), 3, "Build");
    t("Done", D(1, 14), 0); // a milestone
    setOwner(d, ids["Frame, walls"], "Ana");
    setProgress(d, ids.Roof, 0.4);
    addLink(d, ids["Frame, walls"], ids.Roof);
  });
  const rows = outlineRows(project).map((r) => ({ id: r.task.id, level: r.level }));
  return { project, ids, rows };
}

describe("task table (copy as rows, CSV / Excel)", () => {
  it("has an outline level, the name, then the default columns", () => {
    const { project, rows } = plan();
    const t = taskTable(project, rows, []);
    expect(t.header).toEqual(["Outline level", "Name", "Start", "End", "Duration", "% Done", "Owner"]);
    expect(t.levels).toEqual([0, 1, 1, 0]);
    expect(t.groups).toEqual([true, false, false, false]);
    const tsv = tableToTsv(t, formatDate).split("\n");
    expect(tsv[2]).toBe("2\tFrame, walls\t01/04/2027\t01/08/2027\t5\t0%\tAna");
    expect(tsv[3]).toBe("2\tRoof\t01/11/2027\t01/13/2027\t3\t40%\t");
    expect(tsv[4]).toBe("1\tDone\t01/14/2027\t01/14/2027\t0\t0%\t"); // a milestone: one day, length 0
  });

  it("follows the tasklist's columns and their order", () => {
    const { project, rows } = plan();
    const t = taskTable(project, rows, ["owner", "duration"]);
    expect(t.header).toEqual(["Outline level", "Name", "Owner", "Duration"]);
  });

  it("pasted into another project, comes back with its nesting, names, dates, lengths and owners", () => {
    const { project, rows } = plan();
    const out = parseOutline(tableToTsv(taskTable(project, rows, []), formatDate), D(1, 1))!;
    expect(out.kind).toBe("table");
    expect(out.unreadable).toBe(0);
    expect(out.rows.map((r) => [r.level, r.entry.name, r.owner ?? ""])).toEqual([
      [0, "Build", ""],
      [1, "Frame, walls", "Ana"],
      [1, "Roof", ""],
      [0, "Done", ""],
    ]);
    expect(out.rows[2].entry.start?.getTime()).toBe(D(1, 11).getTime());
  });

  it("CSV: quoted where needed, ISO dates, a byte-order mark for Excel", () => {
    const { project, rows } = plan();
    const csv = tableToCsv(taskTable(project, rows, []));
    expect(csv.startsWith("﻿Outline level,Name,Start,End,Duration,% Done,Owner\r\n")).toBe(true);
    expect(csv).toContain('2,"Frame, walls",2027-01-04,2027-01-08,5,0%,Ana\r\n');
  });

  it("HTML: escaped, names indented by level, groups bold", () => {
    const { project, rows } = plan();
    const html = tableToHtml(taskTable(project, rows, []), formatDate);
    expect(html).toContain("<th");
    expect(html).toMatch(/font-weight:bold;[^>]*>Build</);
    expect(html).toMatch(/padding-left:16px;[^>]*>Frame, walls</);
  });

  it("Excel: a zip of the workbook's parts, dates as Excel day numbers, rows grouped by level", async () => {
    const { project, rows } = plan();
    const blob = tableToXlsx(taskTable(project, rows, []), "My plan");
    const bytes = new Uint8Array(await blob.arrayBuffer());
    expect([bytes[0], bytes[1], bytes[2], bytes[3]]).toEqual([0x50, 0x4b, 0x03, 0x04]); // "PK\3\4"
    const text = new TextDecoder().decode(bytes);
    expect(text).toContain("xl/worksheets/sheet1.xml");
    expect(text).toContain('<sheet name="My plan"');
    expect(text).toContain('<c r="C3" s="2"><v>46391</v></c>'); // 2027-01-04
    expect(text).toContain('<row r="3" outlineLevel="1">');
    expect(text).toContain('<c r="F4" s="3"><v>0.4</v></c>'); // 40%, as a percentage
  });

  it("zip: stored entries with their sizes and an end record", () => {
    const z = zip([["a.txt", "hello"]]);
    const v = new DataView(z.buffer);
    expect(v.getUint32(0, true)).toBe(0x04034b50);
    expect(v.getUint32(18, true)).toBe(5);
    expect(v.getUint32(z.length - 22, true)).toBe(0x06054b50);
  });
});
