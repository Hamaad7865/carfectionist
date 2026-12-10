import { describe, expect, it } from "vitest";
import fixture from "./__fixtures__/gemini-supplier-invoice.json";
import { invoiceExtractionSchema } from "./schema";

describe("invoiceExtractionSchema", () => {
  it("accepts the recorded Gemini supplier-invoice fixture", () => {
    const result = invoiceExtractionSchema.parse(fixture);
    expect(result.document_type).toBe("supplier_invoice");
    expect(result.lines).toHaveLength(2);
    expect(result.currency).toBe("MUR");
  });

  it("rejects undocumented response fields", () => {
    expect(() =>
      invoiceExtractionSchema.parse({ ...fixture, catalogue_product_id: "invented" }),
    ).toThrow();
  });

  it("rejects invalid confidence and calendar dates", () => {
    expect(() =>
      invoiceExtractionSchema.parse({
        ...fixture,
        invoice_date: "2026-02-30",
        confidence: { ...fixture.confidence, total: 1.5 },
      }),
    ).toThrow();
  });
});
