import { afterEach, describe, expect, it } from "vitest";
import { formatDate, formatShort, setDateFormat } from "./dateFormat";
import { parseDate } from "./parseEntry";

const D = new Date(2026, 10, 29);
afterEach(() => setDateFormat("mdy"));

describe("date format", () => {
  it("formats every option", () => {
    const out: Record<string, string> = {};
    for (const f of ["mdy", "dmy", "ymd", "mdy2", "dmy2", "Mdy", "dMy", "Md", "dM"] as const) {
      setDateFormat(f);
      out[f] = formatDate(D);
    }
    expect(out).toEqual({ mdy: "11/29/2026", dmy: "29/11/2026", ymd: "2026-11-29", mdy2: "11/29/26", dmy2: "29/11/26", Mdy: "Nov 29, 2026", dMy: "29 Nov, 2026", Md: "Nov 29", dM: "29 Nov" });
  });
  it("short form follows the order", () => {
    setDateFormat("dmy");
    expect(formatShort(D)).toBe("29/11");
  });
  it("typed numeric dates follow the format's order, and each format reads back", () => {
    const today = new Date(2026, 10, 1);
    expect(parseDate("3/12", today)).toEqual(new Date(2026, 2, 12).getTime() < today.getTime() ? new Date(2027, 2, 12) : new Date(2026, 2, 12));
    setDateFormat("dmy");
    expect(parseDate("3/12", today)).toEqual(new Date(2026, 11, 3));
    for (const f of ["mdy", "dmy", "ymd", "mdy2", "dmy2", "Mdy", "dMy"] as const) {
      setDateFormat(f);
      expect(parseDate(formatDate(D), today)).toEqual(D);
    }
  });
});
