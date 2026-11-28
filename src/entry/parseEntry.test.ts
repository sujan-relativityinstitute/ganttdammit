import { describe, expect, it } from "vitest";
import { addMonths, durationDays, parseDate, parseDuration, parseEntry, parseMonths } from "./parseEntry";

const TODAY = new Date(2026, 10, 27, 15, 30); // Fri 27 Nov 2026, mid-afternoon
const d = (y: number, m: number, day: number) => new Date(y, m - 1, day);

describe("parseDate", () => {
  it.each([
    ["11/20/26", d(2026, 11, 20)],
    ["11/20/2026", d(2026, 11, 20)],
    ["11/20", d(2026, 11, 20)],
    ["11-20-26", d(2026, 11, 20)],
    ["2026-11-20", d(2026, 11, 20)],
    ["20 Nov", d(2026, 11, 20)],
    ["20nov", d(2026, 11, 20)],
    ["20 November 2026", d(2026, 11, 20)],
    ["Nov 20", d(2026, 11, 20)],
    ["nov. 20 2026", d(2026, 11, 20)],
    ["November 20, 2026", d(2026, 11, 20)],
    ["Dec 1st", d(2026, 12, 1)],
    ["sept 3 27", d(2027, 9, 3)],
    ["today", d(2026, 11, 27)],
    ["tomorrow", d(2026, 11, 28)],
  ])("%s", (input, expected) => {
    expect(parseDate(input, TODAY)).toEqual(expected);
  });

  it("rolls a yearless date >90 days in the past into next year", () => {
    expect(parseDate("1/5", TODAY)).toEqual(d(2027, 1, 5));
    expect(parseDate("Sep 1", TODAY)).toEqual(d(2026, 9, 1)); // 87 days ago: stays
  });

  it.each(["2/30", "13/1", "hello", "5", "Nov", ""])("rejects %j", (input) => {
    expect(parseDate(input, TODAY)).toBeNull();
  });
});

describe("parseDuration", () => {
  it.each([["5", 5], ["5d", 5], ["5 days", 5], ["2w", 14], ["3 weeks", 21]])("%s", (i, n) =>
    expect(parseDuration(i)).toBe(n),
  );
  it("rejects dates", () => expect(parseDuration("11/20")).toBeNull());
});

describe("parseEntry", () => {
  it("plain name", () => {
    expect(parseEntry("  Design   review ", TODAY)).toEqual({ name: "Design review" });
  });

  it("start + end date (end inclusive)", () => {
    expect(parseEntry("Design [11/20, 11/24]", TODAY)).toEqual({
      name: "Design",
      start: d(2026, 11, 20),
      end: d(2026, 11, 24),
    });
  });

  it("start + integer = duration", () => {
    expect(parseEntry("Build [20 Nov, 7]", TODAY)).toEqual({
      name: "Build",
      start: d(2026, 11, 20),
      duration: 7,
    });
  });

  it("brackets anywhere, name stitched together", () => {
    expect(parseEntry("Write [12/1, 3] the spec", TODAY).name).toBe("Write the spec");
    expect(parseEntry("[12/1,3] Kickoff", TODAY).name).toBe("Kickoff");
  });

  it("start only / duration only / empty brackets", () => {
    expect(parseEntry("A [12/1]", TODAY)).toEqual({ name: "A", start: d(2026, 12, 1) });
    expect(parseEntry("A [, 3]", TODAY)).toEqual({ name: "A", duration: 3 });
    expect(parseEntry("A []", TODAY)).toEqual({ name: "A" });
  });

  it("dates with commas inside", () => {
    expect(parseEntry("X [Nov 20, 2026, 5]", TODAY)).toEqual({
      name: "X",
      start: d(2026, 11, 20),
      duration: 5,
    });
    expect(parseEntry("X [Nov 20, 2026]", TODAY)).toEqual({ name: "X", start: d(2026, 11, 20) });
    // 2-digit trailing number stays a duration
    expect(parseEntry("X [20 Nov, 26]", TODAY)).toEqual({ name: "X", start: d(2026, 11, 20), duration: 26 });
  });

  it("semicolon and dash separators", () => {
    const nov20to24 = { name: "A", start: d(2026, 11, 20), end: d(2026, 11, 24) };
    expect(parseEntry("A [11/20; 11/24]", TODAY)).toEqual(nov20to24);
    expect(parseEntry("A [11/20-11/24]", TODAY)).toEqual(nov20to24);
    expect(parseEntry("A [11/20 - 11/24]", TODAY)).toEqual(nov20to24);
    expect(parseEntry("A [Nov 20 – Nov 24]", TODAY)).toEqual(nov20to24);
    expect(parseEntry("A [20 Nov - 5]", TODAY)).toEqual({ name: "A", start: d(2026, 11, 20), duration: 5 });
    expect(parseEntry("A [Nov 20, 2026; 5]", TODAY)).toEqual({ name: "A", start: d(2026, 11, 20), duration: 5 });
    expect(parseEntry("A [; 3]", TODAY)).toEqual({ name: "A", duration: 3 });
  });

  it("dashes inside dates stay part of the date", () => {
    expect(parseEntry("A [11-20-26]", TODAY)).toEqual({ name: "A", start: d(2026, 11, 20) });
    expect(parseEntry("A [2026-11-20]", TODAY)).toEqual({ name: "A", start: d(2026, 11, 20) });
    expect(parseEntry("A [20-nov-26]", TODAY)).toEqual({ name: "A", start: d(2026, 11, 20) });
    expect(parseEntry("A [2026-11-20 - 2026-11-24]", TODAY)).toEqual({
      name: "A", start: d(2026, 11, 20), end: d(2026, 11, 24),
    });
    expect(parseEntry("A [11-20 - 5]", TODAY)).toEqual({ name: "A", start: d(2026, 11, 20), duration: 5 });
  });

  it("only brackets, no name", () => {
    expect(parseEntry("[12/1, 2w]", TODAY)).toEqual({ name: "", start: d(2026, 12, 1), duration: 14 });
    expect(parseEntry("[1/25, 4d]", TODAY)).toEqual({ name: "", start: d(2027, 1, 25), duration: 4 });
    expect(parseEntry("[1/25; 4w]", TODAY)).toEqual({ name: "", start: d(2027, 1, 25), duration: 28 });
    expect(parseEntry("[1/25, 4m]", TODAY)).toEqual({ name: "", start: d(2027, 1, 25), months: 4 });
    expect(parseEntry("[1/25 - 2 months]", TODAY)).toEqual({ name: "", start: d(2027, 1, 25), months: 2 });
    expect(parseEntry("[, 3mo]", TODAY)).toEqual({ name: "", months: 3 });
  });

  it("errors keep the name", () => {
    expect(parseEntry("A [11/24, 11/20]", TODAY).error).toMatch(/before start/);
    expect(parseEntry("A [blah, 3]", TODAY).error).toMatch(/Can't read date "blah"/);
    expect(parseEntry("A [12/1, zzz]", TODAY).error).toMatch(/zzz/);
    expect(parseEntry("A [12/1, 0]", TODAY).error).toBeDefined();
    expect(parseEntry("A [12/1", TODAY)).toEqual({ name: "A", error: "Missing ]" });
  });
});

describe("months", () => {
  it("a month is a calendar month: Jan 25 + 4m runs through May 24", () => {
    expect(durationDays({ months: 4 }, d(2027, 1, 25))).toBe(120);
  });
  it("a day the month lacks clamps to its end", () => {
    expect(addMonths(d(2027, 1, 31), 1)).toEqual(d(2027, 2, 28));
    expect(durationDays({ months: 1 }, d(2027, 1, 31))).toBe(28);
  });
  it("plain days win when given", () => expect(durationDays({ duration: 4 }, d(2027, 1, 25))).toBe(4));
  it.each(["4m", "4mo", "4 mos", "4 months", "1 month"])("%s reads as months", (s) => expect(parseMonths(s)).not.toBeNull());
  it("a month name isn't a length: [1/25, 4 mar] is not months", () => expect(parseMonths("4 mar")).toBeNull());
});
