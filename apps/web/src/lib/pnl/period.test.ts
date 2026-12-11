import { describe, expect, it } from "vitest";
import {
  clampMonth, daysInMonth, eachDay, financialYearLabel, financialYearMonths,
  financialYearStart, isMonth, monthLabel, monthRange, shiftMonth,
} from "./period";

describe("months", () => {
  it("validates yyyy-mm", () => {
    expect(isMonth("2026-12")).toBe(true);
    expect(isMonth("2026-13")).toBe(false);
    expect(isMonth("2026-1")).toBe(false);
    expect(isMonth(null)).toBe(false);
    expect(isMonth("0000-05")).toBe(false); // a hand-edited address must not build a broken date
    expect(isMonth("1999-12")).toBe(false);
    expect(isMonth("2101-01")).toBe(false);
  });
  it("shifts across year ends in both directions", () => {
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
    expect(shiftMonth("2026-03", -12)).toBe("2025-03");
    expect(shiftMonth("2026-03", 0)).toBe("2026-03");
  });
  it("knows month lengths, including February in leap and non-leap years", () => {
    expect(daysInMonth("2026-02")).toBe(28);
    expect(daysInMonth("2028-02")).toBe(29);
    expect(daysInMonth("2026-12")).toBe(31);
    expect(monthRange("2026-11")).toEqual({ from: "2026-11-01", to: "2026-11-30" });
  });
  it("labels months", () => {
    expect(monthLabel("2026-07")).toBe("July 2026");
  });
});

describe("financial year (1 July - 30 June)", () => {
  it("starts in the previous calendar year for January to June", () => {
    expect(financialYearStart("2027-01")).toBe(2026);
    expect(financialYearStart("2027-06")).toBe(2026);
    expect(financialYearStart("2026-07")).toBe(2026);
    expect(financialYearStart("2026-06")).toBe(2025);
  });
  it("lists July first and June last", () => {
    const months = financialYearMonths(2026);
    expect(months[0]).toBe("2026-07");
    expect(months[5]).toBe("2026-12");
    expect(months[6]).toBe("2027-01");
    expect(months[11]).toBe("2027-06");
    expect(financialYearLabel(2026)).toBe("FY 2026-27");
  });
});

describe("clamp and days", () => {
  it("never offers a future month", () => {
    expect(clampMonth("2027-03", "2026-12")).toBe("2026-12");
    expect(clampMonth("2026-09", "2026-12")).toBe("2026-09");
  });
  it("lists every day of a month", () => {
    expect(eachDay("2026-02-01", "2026-02-28")).toHaveLength(28);
    expect(eachDay("2026-12-30", "2027-01-02")).toEqual(["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
    expect(eachDay("2026-12-02", "2026-12-01")).toEqual([]);
  });
});
