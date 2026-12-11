import { describe, expect, it } from "vitest";
import { compactCents, niceTicks, smoothPath, sparkPaths } from "./chart-math";

describe("smoothPath", () => {
  it("is empty without points and a bare move with one", () => {
    expect(smoothPath([])).toBe("");
    expect(smoothPath([[1, 2]])).toBe("M1 2");
  });
  it("passes through every point, in order", () => {
    const d = smoothPath([[0, 0], [10, 5], [20, 0]]);
    expect(d.startsWith("M0 0")).toBe(true);
    expect(d.match(/C/g)).toHaveLength(2);
    expect(d.endsWith("20 0")).toBe(true);
  });
});

describe("sparkPaths", () => {
  it("draws a flat series in the middle, never as NaN", () => {
    const { line } = sparkPaths([5, 5, 5]);
    expect(line).not.toContain("NaN");
    expect(line).toContain("22");
  });
  it("puts the highest value at the top and the lowest at the bottom", () => {
    const { line } = sparkPaths([0, 10], 200, 44, 4);
    expect(line.startsWith("M4 40")).toBe(true);
    expect(line.endsWith("196 4")).toBe(true);
  });
  it("closes the area down to the baseline", () => {
    expect(sparkPaths([1, 2, 3]).area.endsWith("Z")).toBe(true);
  });
});

describe("niceTicks", () => {
  it("uses round steps that cover the range", () => {
    const t = niceTicks(-40_000_00, 571_000_00, 4);
    expect(t[0]).toBeLessThanOrEqual(-40_000_00);
    expect(t[t.length - 1]).toBeGreaterThanOrEqual(571_000_00);
    expect(t).toContain(0);
    const step = t[1] - t[0];
    expect([1, 2, 5]).toContain(step / 10 ** Math.floor(Math.log10(step)));
  });
  it("returns one tick for an empty range", () => {
    expect(niceTicks(0, 0)).toEqual([0]);
  });
});

describe("compactCents", () => {
  it("shortens thousands and millions", () => {
    expect(compactCents(0)).toBe("0");
    expect(compactCents(57_075_000)).toBe("570.8k");
    expect(compactCents(20_000_000)).toBe("200k");
    expect(compactCents(130_000_000)).toBe("1.3M");
    expect(compactCents(-4_000_000)).toBe("-40k");
    expect(compactCents(45_000)).toBe("450");
  });
});
