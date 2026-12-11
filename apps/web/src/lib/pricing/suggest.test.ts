import { describe, expect, it } from "vitest";
import { defaultStep, priceForMargin, roundUpToStep, shelfPrice, storedPrice, suggestPrice } from "./suggest";

describe("rounding", () => {
  it("rounds up to the step and never down", () => {
    expect(roundUpToStep(5_286.67, 50)).toBe(5_300);
    expect(roundUpToStep(5_300, 50)).toBe(5_300);
    expect(roundUpToStep(5_300.01, 50)).toBe(5_350);
    expect(roundUpToStep(12.34, 5)).toBe(15);
    expect(roundUpToStep(0, 5)).toBe(0);
    expect(roundUpToStep(99.5, 1)).toBe(100);
  });
  it("picks a default step by the size of the price", () => {
    expect([40, 400, 4_000, 40_000].map(defaultStep)).toEqual([5, 10, 50, 100]);
  });
});

describe("price for a margin", () => {
  it("solves price = cost / (1 - margin)", () => {
    expect(priceForMargin(75, 25)).toBe(100);
    expect(priceForMargin(3950, 25)).toBeCloseTo(5266.67, 2);
  });
  it("has no answer for a 100% margin or a bad target", () => {
    expect(priceForMargin(10, 100)).toBeNull();
    expect(priceForMargin(10, -1)).toBeNull();
  });
});

describe("suggestPrice", () => {
  const base = { productId: "p", name: "Michelin", targetMarginPct: 25 };
  it("suggests nothing when the margin at the new cost is already healthy", () => {
    expect(suggestPrice({ ...base, newCost: 3950, currentPriceExVat: 5490 })).toBeNull();
  });
  it("suggests the rounded price that restores the target when it is under", () => {
    const s = suggestPrice({ ...base, newCost: 4480, currentPriceExVat: 5490 })!; // margin 18.4%
    expect(s.currentMarginPct).toBe(18.4);
    expect(s.suggestedPriceExVat).toBe(6000); // 4480 / 0.75 = 5973.33 -> step 50 -> 6000
    expect(s.suggestedMarginPct).toBeGreaterThanOrEqual(25);
    expect(s.increase).toBe(510);
  });
  it("honours the chosen rounding step", () => {
    const s = suggestPrice({ ...base, newCost: 4480, currentPriceExVat: 5490, step: 100 })!;
    expect(s.suggestedPriceExVat).toBe(6000);
    const t = suggestPrice({ ...base, newCost: 4480, currentPriceExVat: 5490, step: 10 })!;
    expect(t.suggestedPriceExVat).toBe(5980);
  });
  it("skips products with no price or no cost, and a margin exactly on target", () => {
    expect(suggestPrice({ ...base, newCost: 100, currentPriceExVat: 0 })).toBeNull();
    expect(suggestPrice({ ...base, newCost: 0, currentPriceExVat: 100 })).toBeNull();
    expect(suggestPrice({ ...base, newCost: 75, currentPriceExVat: 100 })).toBeNull();
  });
  it("always suggests a price above the current one when the margin is under target", () => {
    const s = suggestPrice({ ...base, newCost: 82, currentPriceExVat: 101, targetMarginPct: 20.5 })!;
    expect(s.suggestedPriceExVat).toBeGreaterThan(101);
    expect(s.suggestedMarginPct).toBeGreaterThanOrEqual(20.5);
  });
  it("copes with a 100% target", () => {
    expect(suggestPrice({ ...base, newCost: 10, currentPriceExVat: 100, targetMarginPct: 100 })).toBeNull();
  });
});

describe("stored and shelf prices", () => {
  it("stores gross for a VAT-inclusive product and ex-VAT otherwise", () => {
    expect(storedPrice(100, false, 15)).toBe(100);
    expect(storedPrice(100, true, 15)).toBe(115);
    expect(storedPrice(5_973.33, true, 15)).toBe(6_869.33);
  });
  it("shows the shelf price the way the shop quotes", () => {
    expect(shelfPrice(100, true, 15)).toBe(115);
    expect(shelfPrice(100, false, 15)).toBe(100);
  });
});

describe("shelfFromStored", () => {
  it("uses the stored gross for a VAT-inclusive product and grosses up an ex-VAT one only when the shop quotes gross", async () => {
    const { shelfFromStored } = await import("./suggest");
    expect(shelfFromStored(115, true, false, 15)).toBe(115);
    expect(shelfFromStored(100, false, true, 15)).toBe(115);
    expect(shelfFromStored(100, false, false, 15)).toBe(100);
  });
});

describe("gross-priced products and stale overrides", () => {
  it("rounds the shelf price of a VAT-inclusive product, not the ex-VAT price", async () => {
    const { suggestPrice } = await import("./suggest");
    const s = suggestPrice({ productId: "p", name: "P", newCost: 600, currentPriceExVat: 700, targetMarginPct: 25, inclusiveVatPct: 15, step: 10 })!;
    // 600 / 0.75 = 800 ex-VAT = 920 gross -> rounds to 920
    expect(s.suggestedStoredGross).toBe(920);
    expect(s.suggestedPriceExVat).toBe(800);
    const t = suggestPrice({ productId: "p", name: "P", newCost: 650, currentPriceExVat: 700, targetMarginPct: 25, inclusiveVatPct: 15, step: 50 })!;
    // 650 / 0.75 = 866.67 ex = 996.67 gross -> up to 1000 shelf
    expect(t.suggestedStoredGross).toBe(1000);
    expect(t.suggestedMarginPct).toBeGreaterThanOrEqual(25);
  });
  it("ignores a typed price once the cost it was typed for has changed", async () => {
    const { buildPriceRows } = await import("./suggest");
    const line = { productId: "a", name: "A", newCost: 4480, currentPriceExVat: 5490 };
    const kept = buildPriceRows([line], 25, { a: { priceText: "7000", atCost: 4480 } })[0];
    expect(kept.chosenPriceExVat).toBe(7000);
    const stale = buildPriceRows([{ ...line, newCost: 4600 }], 25, { a: { priceText: "7000", atCost: 4480 } })[0];
    expect(stale.chosenPriceExVat).toBe(stale.suggestedPriceExVat);
  });
});

describe("buildPriceRows", () => {
  it("lists only the products under target, with the typed price and rounding step applied", async () => {
    const { buildPriceRows } = await import("./suggest");
    const rows = buildPriceRows(
      [
        { productId: "a", name: "A", newCost: 4480, currentPriceExVat: 5490 },
        { productId: "b", name: "B", newCost: 3950, currentPriceExVat: 5490 },
        { productId: "a", name: "A again", newCost: 1, currentPriceExVat: 5490 },
      ],
      25,
      { a: { step: 10, priceText: "6,100" } },
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ productId: "a", on: true, step: 10, suggestedPriceExVat: 5980, chosenPriceExVat: 6100, typedInvalid: false });
    expect(rows[0].chosenMarginPct).toBeCloseTo(26.56, 1);
  });
  it("falls back to the suggestion for an invalid typed price and honours an off switch", async () => {
    const { buildPriceRows } = await import("./suggest");
    const [row] = buildPriceRows([{ productId: "a", name: "A", newCost: 4480, currentPriceExVat: 5490 }], 25, { a: { on: false, priceText: "abc" } });
    expect(row.on).toBe(false);
    expect(row.typedInvalid).toBe(true);
    expect(row.chosenPriceExVat).toBe(row.suggestedPriceExVat);
  });
});
