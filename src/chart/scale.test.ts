import { describe, expect, it } from "vitest";
import { pxPerDay, zoomBy } from "./scale";

describe("pinch zoom", () => {
  it("zooms within a scale", () => {
    const r = zoomBy("day", 50, 1.2);
    expect(r.level).toBe("day");
    expect(pxPerDay(r.level, r.value) / pxPerDay("day", 50)).toBeCloseTo(1.2, 1);
  });
  it("small steps add up (no rounding stall)", () => {
    let z = { level: "day" as const, value: 50 } as { level: "day" | "week" | "month"; value: number };
    for (let i = 0; i < 20; i++) z = zoomBy(z.level, z.value, 1.01);
    expect(z.value).toBeGreaterThan(55);
  });
  it("carries on into the next scale at the same pixels per day", () => {
    const out = zoomBy("day", 0, 0.8);
    expect(out.level).toBe("week");
    expect(pxPerDay(out.level, out.value)).toBeCloseTo(pxPerDay("day", 0) * 0.8, 0);
    const back = zoomBy("week", 100, 1.3);
    expect(back.level).toBe("day");
  });
  it("stops at the ends", () => {
    expect(zoomBy("month", 0, 0.1)).toEqual({ level: "month", value: 0 });
    expect(zoomBy("day", 100, 10)).toEqual({ level: "day", value: 100 });
  });
});
