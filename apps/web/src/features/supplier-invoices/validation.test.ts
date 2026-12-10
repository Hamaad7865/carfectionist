import { describe, expect, it } from "vitest";
import { supplierInvoiceDraftSchema } from "./validation";

const id = (digit: string) => `00000000-0000-4000-8000-${digit.padStart(12, "0")}`;

const valid = {
  invoiceId: id("1"),
  supplierId: id("2"),
  invoiceNumber: "INV-001",
  invoiceDate: "2026-12-08",
  currency: "MUR" as const,
  pricesIncludeVat: false,
  subtotalCents: 10_000,
  vatCents: 1_500,
  totalCents: 11_500,
  lines: [
    {
      id: id("3"),
      description: "Ceramic shampoo",
      supplierSku: "CS-5L",
      qtyMilli: 2_000,
      unit: "bottle",
      unitCostUnits: 5_000,
      lineTotalCents: 10_000,
      productId: id("4"),
      applyCost: true,
    },
  ],
};

describe("supplierInvoiceDraftSchema", () => {
  it("accepts a complete review payload", () => {
    expect(supplierInvoiceDraftSchema.parse(valid).lines[0].unitCostUnits).toBe(5_000);
  });

  it("blocks selected cost updates without a product", () => {
    const result = supplierInvoiceDraftSchema.safeParse({
      ...valid,
      lines: [{ ...valid.lines[0], productId: null }],
    });
    expect(result.success).toBe(false);
  });

  it("blocks repeated cost selections for one product and invalid dates", () => {
    const result = supplierInvoiceDraftSchema.safeParse({
      ...valid,
      invoiceDate: "2026-02-30",
      lines: [
        valid.lines[0],
        { ...valid.lines[0], id: id("5") },
      ],
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.map((issue) => issue.message)).toEqual(
        expect.arrayContaining([
          "Enter a valid invoice date.",
          "Select only one price update per product.",
        ]),
      );
    }
  });
});
