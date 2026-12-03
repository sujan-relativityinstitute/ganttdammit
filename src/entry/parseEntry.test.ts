import { describe, expect, it } from "vitest";
import { beforeEach } from "vitest";
import { addMonths, durationDays, parseDate, parseDuration, parseEntry, parseMonths, parseWeeks } from "./parseEntry";
import { DEFAULT_WORK_WEEK, setWorkWeek } from "../model/calendar";

// These tests count calendar days: every day is a working day here.
beforeEach(() => setWorkWeek([true, true, true, true, true, true, true]));

const TODAY = new Date(2026, 10, 15, 15, 30); // Sun 15 Nov 2026, mid-afternoon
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
    ["today", d(2026, 11, 15)],
    ["tomorrow", d(2026, 11, 16)],
  ])("%s", (input, expected) => {
    expect(parseDate(input, TODAY)).toEqual(expected);
  });

  it("a yearless date is the next one from today on", () => {
    expect(parseDate("1/5", TODAY)).toEqual(d(2027, 1, 5));
    expect(parseDate("Sep 12", TODAY)).toEqual(d(2027, 9, 12)); // already past this year: next year
    expect(parseDate("11/14", TODAY)).toEqual(d(2027, 11, 14)); // yesterday: next year
    expect(parseDate("11/15", TODAY)).toEqual(d(2026, 11, 15)); // today counts
    expect(parseDate("2/29", TODAY)).toEqual(d(2028, 2, 29)); // the next leap day
  });

  it("editing a date (near): a yearless date takes the year closest to the old one", () => {
    expect(parseDate("Sep 12", TODAY, d(2026, 9, 10))).toEqual(d(2026, 9, 12)); // re-saving a past date keeps it
    expect(parseDate("1/3", TODAY, d(2026, 12, 30))).toEqual(d(2027, 1, 3));
    expect(parseDate("12/30", TODAY, d(2027, 1, 2))).toEqual(d(2026, 12, 30));
  });

  it.each(["2/30", "13/1", "hello", "5", "Nov", ""])("rejects %j", (input) => {
    expect(parseDate(input, TODAY)).toBeNull();
  });
});

describe("parseDuration", () => {
  it.each([["5", 5], ["5d", 5], ["5 days", 5]])("%s", (i, n) => expect(parseDuration(i)).toBe(n));
  it.each([["2w", 2], ["3 weeks", 3]])("%s is weeks", (i, n) => expect(parseWeeks(i)).toBe(n));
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
    expect(parseEntry("[12/1, 2w]", TODAY)).toEqual({ name: "", start: d(2026, 12, 1), weeks: 2 });
    expect(parseEntry("[1/25, 4d]", TODAY)).toEqual({ name: "", start: d(2027, 1, 25), duration: 4 });
    expect(parseEntry("[1/25; 4w]", TODAY)).toEqual({ name: "", start: d(2027, 1, 25), weeks: 4 });
    expect(parseEntry("[1/25, 4m]", TODAY)).toEqual({ name: "", start: d(2027, 1, 25), months: 4 });
    expect(parseEntry("[1/25 - 2 months]", TODAY)).toEqual({ name: "", start: d(2027, 1, 25), months: 2 });
    expect(parseEntry("[, 3mo]", TODAY)).toEqual({ name: "", months: 3 });
  });

  it("errors keep the name", () => {
    expect(parseEntry("A [11/24, 11/20]", TODAY).error).toMatch(/before start/);
    expect(parseEntry("A [blah, 3]", TODAY).error).toMatch(/Can't read date "blah"/);
    expect(parseEntry("A [12/1, zzz]", TODAY).error).toMatch(/zzz/);
    expect(parseEntry("A [12/1, 0w]", TODAY).error).toBeDefined(); // 0 days is a milestone; 0 weeks is nonsense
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

describe("lengths with a Mon–Fri week", () => {
  beforeEach(() => setWorkWeek(DEFAULT_WORK_WEEK));
  it("days are working days; weeks and months count the working days they contain", () => {
    const tue = d(2026, 12, 1);
    expect(durationDays({ duration: 5 }, tue)).toBe(5);
    expect(durationDays({ weeks: 2 }, tue)).toBe(10);
    expect(durationDays({ months: 1 }, tue)).toBe(23); // Dec 1 – Dec 31, 2026
  });
});

describe("milestones and bare lengths", () => {
  it("[0] is a milestone; [12/15, 0] pins it; [, 0] keeps the start", () => {
    expect(parseEntry("Launch [0]", TODAY)).toEqual({ name: "Launch", duration: 0 });
    expect(parseEntry("Launch [12/15, 0]", TODAY)).toEqual({ name: "Launch", start: d(2026, 12, 15), duration: 0 });
    expect(parseEntry("Launch [, 0]", TODAY)).toEqual({ name: "Launch", duration: 0 });
  });
  it("a lone length in brackets keeps the start", () => {
    expect(parseEntry("Build [3]", TODAY)).toEqual({ name: "Build", duration: 3 });
    expect(parseEntry("QA [2w]", TODAY)).toEqual({ name: "QA", weeks: 2 });
  });
});

describe("yearless end dates go with the start", () => {
  it("crossing the new year", () => {
    expect(parseEntry("A [12/28, 1/5]", TODAY)).toEqual({ name: "A", start: d(2026, 12, 28), end: d(2027, 1, 5) });
  });
  it("a start next year takes its end along", () => {
    expect(parseEntry("A [9/12, 9/20]", TODAY)).toEqual({ name: "A", start: d(2027, 9, 12), end: d(2027, 9, 20) });
  });
  it("an end a little before the start is still an error, not a year-long task", () => {
    expect(parseEntry("A [11/24, 11/20]", TODAY).error).toMatch(/before start/);
  });
  it("[9/12, 10]: next September, 10 days", () => {
    expect(parseEntry("A [9/12,10]", TODAY)).toEqual({ name: "A", start: d(2027, 9, 12), duration: 10 });
  });
  it("editing an existing task (near its start): the nearest year, not next year", () => {
    expect(parseEntry("A [9/12, 10]", TODAY, d(2026, 9, 1))).toEqual({ name: "A", start: d(2026, 9, 12), duration: 10 });
  });
});
