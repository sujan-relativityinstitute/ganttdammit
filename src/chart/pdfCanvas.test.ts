import { describe, expect, it } from "vitest";
import { PdfPath } from "./pdfCanvas";

const last = (p: PdfPath) => {
  const segs = p.segs.filter((x) => x.op !== "Z");
  return segs[segs.length - 1].p.slice(-2).map((v: number) => Math.round(v * 1000) / 1000);
};

describe("PdfPath (Path2D for the vector PDF)", () => {
  it("reads the SVG paths the chart draws: M, L, H, V, C, Q, Z", () => {
    const p = new PdfPath("M 10 20 L 30 20 Q 40 20 40 30 H 50 V 60 C 50 70 60 70 70 70 Z");
    expect(p.segs.map((s) => s.op).join("")).toBe("MLCLLCZ");
    expect(p.segs[2].p.slice(-2)).toEqual([40, 30]); // the quadratic, as a cubic ending at its end point
  });

  it("relative commands too", () => {
    const p = new PdfPath("m 10 10 l 5 0 v 5 h -5 z");
    expect(p.segs.map((s) => s.p.join(","))).toEqual(["10,10", "15,10", "15,15", "10,15", ""]);
  });

  it("an arc ends where it should, as quarter-turn curves", () => {
    const p = new PdfPath();
    p.arc(0, 0, 10, 0, Math.PI); // half a turn, clockwise on screen
    expect(p.segs.filter((s) => s.op === "C")).toHaveLength(2);
    expect(last(p)).toEqual([-10, 0]);
  });

  it("a rounded rectangle: four corners, closed", () => {
    const p = new PdfPath();
    p.roundRect(0, 0, 40, 20, 5);
    expect(p.segs.filter((s) => s.op === "C")).toHaveLength(4);
    expect(p.segs[p.segs.length - 1].op).toBe("Z");
  });

  it("arcTo rounds a corner between two lines", () => {
    const p = new PdfPath();
    p.moveTo(0, 0);
    p.arcTo(10, 0, 10, 10, 4);
    expect(p.segs[1].op).toBe("L");
    expect(p.segs[1].p.map((v) => Math.round(v * 1000) / 1000)).toEqual([6, 0]); // the corner's start: 4px before it
    expect(last(p)).toEqual([10, 4]); // and its end: 4px past it, down the next side
  });
});
