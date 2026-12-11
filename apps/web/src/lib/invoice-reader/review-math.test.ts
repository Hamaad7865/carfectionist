import { describe, expect, it } from "vitest";
import {
  PRICE_SPIKE_PCT,
  TOTAL_TOLERANCE_CENTS,
  billedInMonth,
  figuresAddUp,
  findDuplicateBills,
  marginAfter,
  marginBar,
  normaliseBillNumber,
  priceChange,
  sellingPriceExVat,
  signedCents,
  summariseLines,
  type BillKey,
} from "./review-math";

describe("figuresAddUp", () => {
  it("is ok when subtotal + VAT equals total", () => {
    expect(figuresAddUp({ subtotalCents: 8_517_391, vatCents: 1_277_609, totalCents: 9_795_000 })).toEqual({
      state: "ok",
      diffCents: 0,
      addsUp: true,
    });
  });
  it("tolerates up to Rs 0.05 of rounding either way", () => {
    expect(TOTAL_TOLERANCE_CENTS).toBe(5);
    expect(figuresAddUp({ subtotalCents: 10_000, vatCents: 1_500, totalCents: 11_505 }).state).toBe("rounded");
    expect(figuresAddUp({ subtotalCents: 10_000, vatCents: 1_500, totalCents: 11_495 }).addsUp).toBe(true);
  });
  it("fails at Rs 0.06", () => {
    const r = figuresAddUp({ subtotalCents: 10_000, vatCents: 1_500, totalCents: 11_506 });
    expect(r.state).toBe("off");
    expect(r.addsUp).toBe(false);
    expect(r.diffCents).toBe(-6);
  });
  it("is incomplete when any figure is missing", () => {
    expect(figuresAddUp({ subtotalCents: null, vatCents: 1, totalCents: 1 }).state).toBe("incomplete");
  });
  it("handles an all-zero bill", () => {
    expect(figuresAddUp({ subtotalCents: 0, vatCents: 0, totalCents: 0 }).state).toBe("ok");
  });
});

describe("priceChange", () => {
  it("has no comparison when there is no earlier cost (zero, null, negative)", () => {
    expect(priceChange(null, 100).direction).toBe("new");
    expect(priceChange(0, 100).direction).toBe("new");
    expect(priceChange(-5, 100).pct).toBeNull();
  });
  it("treats exactly +10% as not a spike, and +10.01% as a spike", () => {
    expect(PRICE_SPIKE_PCT).toBe(10);
    expect(priceChange(100, 110)).toEqual({ direction: "increase", pct: 10, isSpike: false });
    expect(priceChange(100, 110.01).isSpike).toBe(true);
  });
  it("computes the Michelin example from the design (3720 -> 3950)", () => {
    const c = priceChange(3720, 3950);
    expect(c.direction).toBe("increase");
    expect(c.pct).toBe(6.18);
    expect(c.isSpike).toBe(false);
  });
  it("reports decreases and unchanged costs without a spike", () => {
    expect(priceChange(200, 150)).toEqual({ direction: "decrease", pct: -25, isSpike: false });
    expect(priceChange(612.5, 612.5)).toEqual({ direction: "unchanged", pct: 0, isSpike: false });
  });
  it("is not fooled by 4-decimal costs", () => {
    expect(priceChange(0.1, 0.1001).direction).toBe("increase");
  });
});

describe("margin", () => {
  it("strips VAT from a VAT-inclusive selling price", () => {
    expect(sellingPriceExVat(115, true, 15)).toBe(100);
    expect(sellingPriceExVat(100, false, 15)).toBe(100);
  });
  it("is null (not zero) when there is no selling price", () => {
    expect(marginAfter(0, 50, 25)).toEqual({ marginPct: null, belowTarget: false });
    expect(marginAfter(null, 50, 25).marginPct).toBeNull();
  });
  it("flags a margin under the target and keeps one equal to the target", () => {
    expect(marginAfter(100, 80, 25)).toEqual({ marginPct: 20, belowTarget: true });
    expect(marginAfter(100, 75, 25).belowTarget).toBe(false);
  });
  it("goes negative when cost exceeds the selling price", () => {
    expect(marginAfter(100, 120, 25).marginPct).toBe(-20);
  });
  it("places the target tick at 62.5% for a 25% target (as designed)", () => {
    expect(marginBar(20, 25).tickPct).toBe(62.5);
    expect(marginBar(20, 25).fillPct).toBe(50);
  });
  it("clamps the bar and widens the scale for a big target", () => {
    expect(marginBar(90, 25).fillPct).toBe(100);
    expect(marginBar(-10, 25).fillPct).toBe(0);
    expect(marginBar(30, 50).tickPct).toBe(62.5);
  });
});

describe("summariseLines", () => {
  it("counts increases, spikes, margin risks and selections", () => {
    const s = summariseLines(
      [
        { productId: "a", previousCost: 100, newCost: 120, sellingExVat: 150, applyCost: true }, // +20% spike, 20% margin
        { productId: "b", previousCost: 100, newCost: 105, sellingExVat: 200, applyCost: false }, // +5%
        { productId: "c", previousCost: 100, newCost: 100, sellingExVat: 130, applyCost: false }, // unchanged, 23% margin
        { productId: null, previousCost: null, newCost: 50, sellingExVat: null, applyCost: false },
      ],
      25,
    );
    expect(s.lineCount).toBe(4);
    expect(s.matched).toBe(3);
    expect(s.increases).toBe(2);
    expect(s.spikes).toBe(1);
    expect(s.averageIncreasePct).toBe(12.5);
    expect(s.belowTarget).toBe(2);
    expect(s.selected).toBe(1);
  });
  it("has no average when nothing increased", () => {
    expect(summariseLines([], 25).averageIncreasePct).toBeNull();
  });
});

describe("duplicate bills", () => {
  const base: BillKey = {
    id: "new",
    kind: "invoice",
    status: "needs_review",
    supplierId: "s1",
    invoiceNumber: "INA-0064962",
    invoiceDate: "2026-11-17",
    totalCents: 9_795_000,
  };
  const other = (patch: Partial<BillKey>): BillKey => ({ ...base, id: "old", status: "confirmed", ...patch });

  it("matches the same supplier and invoice number regardless of spacing, case and dashes", () => {
    expect(normaliseBillNumber(" ina 0064-962 ")).toBe("ina0064962");
    const r = findDuplicateBills(base, [other({ invoiceNumber: "ina0064962", totalCents: 1 })]);
    expect(r.confirmed).toEqual([{ id: "old", status: "confirmed", reason: "same_number" }]);
  });
  it("matches the same supplier, total and date even with a different number", () => {
    const r = findDuplicateBills(base, [other({ invoiceNumber: "OTHER-1" })]);
    expect(r.confirmed[0]?.reason).toBe("same_total_and_date");
  });
  it("does not match a different supplier", () => {
    expect(findDuplicateBills(base, [other({ supplierId: "s2" })]).confirmed).toHaveLength(0);
  });
  it("does not match the same total on a different date", () => {
    const r = findDuplicateBills(base, [other({ invoiceNumber: "X", invoiceDate: "2026-11-18" })]);
    expect(r.confirmed).toHaveLength(0);
  });
  it("never matches itself, or discarded and failed scans", () => {
    expect(findDuplicateBills(base, [other({ id: "new" })]).confirmed).toHaveLength(0);
    expect(findDuplicateBills(base, [other({ status: "discarded" }), other({ status: "failed" })]).confirmed).toHaveLength(0);
  });
  it("keeps invoices and credit notes apart", () => {
    expect(findDuplicateBills(base, [other({ kind: "credit_note" })]).confirmed).toHaveLength(0);
  });
  it("reports another scan still in review as pending, not blocking", () => {
    const r = findDuplicateBills(base, [other({ status: "needs_review" })]);
    expect(r.confirmed).toHaveLength(0);
    expect(r.pending).toHaveLength(1);
  });
  it("needs a supplier before it can call anything a duplicate, and ignores zero totals", () => {
    expect(findDuplicateBills({ ...base, supplierId: null }, [other({})]).confirmed).toHaveLength(0);
    const zero = { ...base, invoiceNumber: null, totalCents: 0 };
    expect(findDuplicateBills(zero, [other({ invoiceNumber: null, totalCents: 0 })]).confirmed).toHaveLength(0);
  });
});

describe("credit notes and month totals", () => {
  it("makes credit-note money negative", () => {
    expect(signedCents("credit_note", 5_000)).toBe(-5_000);
    expect(signedCents("invoice", 5_000)).toBe(5_000);
  });
  it("nets confirmed credit notes off the month's billing and ignores other statuses and months", () => {
    const rows = [
      { kind: "invoice", status: "confirmed", invoiceDate: "2026-11-17", createdAt: "2026-11-18T00:00:00Z", totalCents: 100_000 },
      { kind: "credit_note", status: "confirmed", invoiceDate: "2026-11-20", createdAt: "2026-11-21T00:00:00Z", totalCents: 15_000 },
      { kind: "invoice", status: "needs_review", invoiceDate: "2026-11-02", createdAt: "2026-11-02T00:00:00Z", totalCents: 999 },
      { kind: "invoice", status: "confirmed", invoiceDate: "2026-10-30", createdAt: "2026-11-01T00:00:00Z", totalCents: 777 },
      { kind: "invoice", status: "confirmed", invoiceDate: null, createdAt: "2026-11-05T00:00:00Z", totalCents: 5_000 },
    ] as const;
    expect(billedInMonth([...rows], "2026-11")).toEqual({ totalCents: 90_000, count: 3 });
  });
  it("is zero for an empty month", () => {
    expect(billedInMonth([], "2026-11")).toEqual({ totalCents: 0, count: 0 });
  });
});

describe("formatCost", () => {
  it("shows two decimals unless the cost really has four", async () => {
    const { formatCost } = await import("./review-math");
    expect(formatCost(3950)).toBe("Rs 3,950.00");
    expect(formatCost(612.5)).toBe("Rs 612.50");
    expect(formatCost(0.1234)).toBe("Rs 0.1234");
  });
});

describe("parseDecimal", () => {
  it("reads commas and spaces, and gives 0 for nothing", async () => {
    const { parseDecimal } = await import("./review-math");
    expect(parseDecimal("1,000")).toBe(1000);
    expect(parseDecimal(" 3 720.50 ")).toBe(3720.5);
    expect(parseDecimal("")).toBe(0);
    expect(parseDecimal("abc")).toBe(0);
  });
});
