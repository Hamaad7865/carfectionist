import { describe, expect, it } from "vitest";
import fixture from "./__fixtures__/gemini-supplier-invoice.json";
import { invoiceExtractionSchema } from "./schema";
import { costAndMargin, normaliseInvoice } from "./checks";

describe("normaliseInvoice", () => {
  it("normalises VAT-inclusive line prices while retaining the printed bill totals", () => {
    const result = normaliseInvoice(invoiceExtractionSchema.parse(fixture));
    expect(result.lines[0].unit_price).toBe(500);
    expect(result.lines[0].line_total).toBe(1000);
    expect(result.extraction.subtotal).toBe(2000);
    expect(result.warnings).toEqual([]);
  });

  it("shows total and VAT mismatches rather than repairing them", () => {
    const input = invoiceExtractionSchema.parse({
      ...fixture,
      prices_include_vat: false,
      lines: [{ ...fixture.lines[0], unit_price: 400, line_total: 800 }],
      subtotal: 700,
      vat_amount: 90,
      total: 800,
    });
    const result = normaliseInvoice(input);
    expect(result.extraction.subtotal).toBe(700);
    expect(result.extraction.vat_amount).toBe(90);
    expect(result.warnings.map((warning) => warning.code)).toEqual(
      expect.arrayContaining(["line_subtotal_mismatch", "vat_rate_mismatch", "total_mismatch"]),
    );
  });
});

describe("costAndMargin", () => {
  it("reports price direction and a safe suggested selling price", () => {
    expect(
      costAndMargin({
        previousCost: 100,
        newCost: 125,
        sellingPrice: 200,
        targetMarginPct: 30,
      }),
    ).toEqual({
      changePct: 25,
      direction: "increase",
      marginPct: 37.5,
      belowTarget: false,
      suggestedSellingPrice: 178.57,
    });
  });

  it("flags a post-increase margin below the tenant target", () => {
    const result = costAndMargin({
      previousCost: 100,
      newCost: 150,
      sellingPrice: 200,
      targetMarginPct: 30,
    });
    expect(result.belowTarget).toBe(true);
    expect(result.suggestedSellingPrice).toBe(214.29);
  });
});
