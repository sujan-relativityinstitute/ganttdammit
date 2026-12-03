import { beforeEach, describe, expect, it } from "vitest";
import { setWorkWeek } from "../model/calendar";
import { childrenOf, edit, emptyProject, spanOf, type Project } from "../model/project";
import { addOutline, createTask } from "../model/ops";
import { parseOutline } from "./pasteOutline";

const TODAY = new Date(2026, 10, 15); // Sun Nov 15 2026
beforeEach(() => setWorkWeek([true, true, true, true, true, true, true]));

const shape = (text: string) => parseOutline(text, TODAY)!.rows.map((r) => `${"  ".repeat(r.level)}${r.entry.name}`);

describe("parseOutline: lists", () => {
  it("nests by indentation (spaces or tabs) and strips bullets", () => {
    expect(shape("Phase 1\n  - Design\n  - Build\n    * Frame\n    * Wire\nPhase 2\n\t• Test")).toEqual([
      "Phase 1", "  Design", "  Build", "    Frame", "    Wire", "Phase 2", "  Test",
    ]);
  });
  it("Markdown headings group what's under them; checkboxes and bold go", () => {
    expect(shape("# Launch\n## Prep\n- [ ] Brief\n- [x] **Budget**\n## Go\n1. Ship")).toEqual([
      "Launch", "  Prep", "    Brief", "    Budget", "  Go", "    Ship",
    ]);
  });
  it("Word's plain-text bullets (·, o, § + tab, indented by tabs)", () => {
    expect(shape("·\tPlan\n\to\tScope\n\t\t§\tDraft\n·\tShip")).toEqual(["Plan", "  Scope", "    Draft", "Ship"]);
  });
    it("outline numbers nest when there's no indentation", () => {
    expect(shape("1. Plan\n1.1 Scope\n1.2 Budget\n2. Do\n2.1 Build")).toEqual(["Plan", "  Scope", "  Budget", "Do", "  Build"]);
  });
  it("never jumps more than one level deeper", () => {
    expect(shape("A\n        B\n  C")).toEqual(["A", "  B", "  C"]);
  });
  it("reads quick-entry dates on a line", () => {
    const r = parseOutline("Kickoff [11/20, 2]\nReview [0]", TODAY)!.rows;
    expect(r[0].entry).toMatchObject({ name: "Kickoff", start: new Date(2026, 10, 20), duration: 2 });
    expect(r[1].entry).toMatchObject({ name: "Review", duration: 0 });
  });
  it("counts lines whose brackets can't be read, keeping the name", () => {
    const o = parseOutline("Odd [blah]\nFine", TODAY)!;
    expect(o.unreadable).toBe(1);
    expect(o.rows[0].entry.name).toBe("Odd");
  });
  it("nothing to add: null", () => {
    expect(parseOutline("  \n\n", TODAY)).toBeNull();
  });
});

describe("parseOutline: spreadsheet rows", () => {
  it("maps columns by their header", () => {
    const o = parseOutline("Task\tOwner\tStart\tFinish\nDesign\tAna\t11/20/2026\t11/24/2026\nBuild\tRaj\t11/25/2026\t\n", TODAY)!;
    expect(o.kind).toBe("table");
    expect(o.rows[0]).toMatchObject({ level: 0, owner: "Ana", entry: { name: "Design", start: new Date(2026, 10, 20), end: new Date(2026, 10, 24) } });
    expect(o.rows[1]).toMatchObject({ owner: "Raj", entry: { name: "Build", start: new Date(2026, 10, 25) } });
  });
  it("MS Project-style: outline level, weekday dates and \"5 days\"", () => {
    const o = parseOutline("Outline Level\tName\tDuration\tStart\n1\tPhase\t10 days\tMon 11/23/26\n2\tStep\t5 days?\tMon 11/23/26", TODAY)!;
    expect(o.rows.map((r) => r.level)).toEqual([0, 1]);
    expect(o.rows[1].entry).toMatchObject({ name: "Step", duration: 5, start: new Date(2026, 10, 23) });
  });
  it("WBS numbers nest", () => {
    expect(parseOutline("WBS\tTask\n1\tA\n1.1\tB\n1.1.1\tC\n2\tD", TODAY)!.rows.map((r) => r.level)).toEqual([0, 1, 2, 0]);
  });
  it("no header: guesses name, dates and length; leading empty cells indent", () => {
    // groups in column A, their tasks in column B, then dates and lengths
    const o = parseOutline("Phase\t\t\t\n\tDesign\t11/20/2026\t3d\n\tSketch\t11/23/2026\t1d\nLaunch\t\t\t", TODAY)!;
    expect(o.rows.map((r) => `${r.level}:${r.entry.name}`)).toEqual(["0:Phase", "1:Design", "1:Sketch", "0:Launch"]);
    expect(o.rows[1].entry).toMatchObject({ start: new Date(2026, 10, 20), duration: 3 });
  });
});

describe("addOutline", () => {
  const names = (p: Project, parent: string | null = null): string[] =>
    childrenOf(p, parent).flatMap((t) => [t.text, ...names(p, t.id).map((n) => "  " + n)]);
  it("builds groups and chains the undated tasks, in an empty plan from today", () => {
    const rows = parseOutline("Phase 1\n  Design [3]\n  Build [2]\nPhase 2\n  Test", TODAY)!.rows;
    const { project: p } = edit(emptyProject(), (d) => addOutline(d, rows, null, TODAY));
    expect(names(p)).toEqual(["Phase 1", "  Design", "  Build", "Phase 2", "  Test"]);
    const t = (n: string) => Object.values(p.tasks).find((x) => x.text === n)!;
    expect(t("Design").start).toEqual(TODAY);
    expect(t("Design").duration).toBe(3);
    expect(t("Build").start).toEqual(spanOf(p, t("Design").id).end);
    expect(t("Test").start).toEqual(spanOf(p, t("Build").id).end); // the chain runs on into the next group
    const links = Object.values(p.links).map((l) => `${p.tasks[l.source].text}>${p.tasks[l.target].text}`);
    expect(links.sort()).toEqual(["Build>Test", "Design>Build"]);
  });
  it("a row with a start date goes there, unlinked; the next one chains after it", () => {
    const rows = parseOutline("A\nB [11/30, 2]\nC", TODAY)!.rows;
    const { project: p } = edit(emptyProject(), (d) => addOutline(d, rows, null, TODAY));
    const t = (n: string) => Object.values(p.tasks).find((x) => x.text === n)!;
    expect(t("B").start).toEqual(new Date(2026, 10, 30));
    const links = Object.values(p.links).map((l) => `${p.tasks[l.source].text}>${p.tasks[l.target].text}`);
    expect(links).toEqual(["B>C"]);
  });
  it("after a selected task: right below it as siblings, chained after it", () => {
    let id = "";
    const base = edit(emptyProject(), (d) => {
      id = createTask(d, { parentId: null, start: TODAY });
      createTask(d, { parentId: null, start: TODAY });
    }).project;
    const rows = parseOutline("X\nY", TODAY)!.rows;
    const { project: p } = edit(base, (d) => addOutline(d, rows, id, TODAY));
    expect(childrenOf(p, null).map((t) => t.text)).toEqual(["Task name", "X", "Y", "Task name"]);
    const x = Object.values(p.tasks).find((t) => t.text === "X")!;
    expect(Object.values(p.links).some((l) => l.source === id && l.target === x.id)).toBe(true);
  });
  it("owners from a table come along", () => {
    const rows = parseOutline("Task\tOwner\nA\tAna\nB\tRaj", TODAY)!.rows;
    const { project: p } = edit(emptyProject(), (d) => addOutline(d, rows, null, TODAY));
    expect(Object.values(p.tasks).map((t) => t.owner).sort()).toEqual(["Ana", "Raj"]);
  });
});
