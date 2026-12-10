import { describe, expect, it } from "vitest";
import { matchProduct, matchSupplier, nameSimilarity } from "./matching";

describe("supplier matching", () => {
  const suppliers = [
    { id: "vat", name: "Mauritius Auto Supplies Ltd", brn: "C12345678", vat_number: "VAT20234567" },
    { id: "name", name: "Island Detailing Wholesale", brn: "C999", vat_number: null },
  ];
  const extracted = {
    name: "Mauritius Auto Supplies Ltd",
    brn: "C12345678",
    vat_number: "VAT20234567",
    address: "Port Louis",
    confidence: { name: 1, brn: 1, vat_number: 1, address: 1 },
  };

  it("prefers VAT number, then BRN, then a close name", () => {
    expect(matchSupplier(extracted, suppliers).id).toBe("vat");
    expect(matchSupplier({ ...extracted, vat_number: null }, suppliers)).toMatchObject({ id: "vat" });
    expect(matchSupplier({ ...extracted, name: "Island Detailing", vat_number: null, brn: null }, suppliers))
      .toMatchObject({ id: "name", method: "name" });
  });
});

describe("product matching", () => {
  const products = [
    { id: "shampoo", name: "Ceramic Shampoo", sku: "WASH-5L", barcode: "123456" },
    { id: "cloth", name: "Microfibre Cloth Blue", sku: "MF-BLU", barcode: null },
  ];
  const line = {
    description: "Ceramic shampoo 5L",
    supplier_sku: "CS-5L",
    qty: 2,
    unit: "bottle",
    unit_price: 500,
    line_total: 1000,
    confidence: 1,
  };

  it("uses a confirmed supplier alias before fuzzy name matching", () => {
    expect(
      matchProduct(line, "supplier", products, [{
        supplier_id: "supplier",
        product_id: "shampoo",
        normalized_alias: "ceramic shampoo 5l",
        supplier_sku: "CS-5L",
      }]),
    ).toMatchObject({ id: "shampoo", method: "alias" });
  });

  it("falls through SKU, barcode, and bounded name similarity", () => {
    expect(matchProduct({ ...line, supplier_sku: "WASH-5L" }, null, products, []))
      .toMatchObject({ id: "shampoo", method: "supplier_sku" });
    expect(matchProduct({ ...line, supplier_sku: "123456" }, null, products, []))
      .toMatchObject({ id: "shampoo", method: "barcode" });
    expect(matchProduct({ ...line, supplier_sku: null }, null, products, []))
      .toMatchObject({ id: "shampoo", method: "name" });
  });

  it("normalises punctuation and accented text deterministically", () => {
    expect(nameSimilarity("Mïcro-Fibre Cloth", "Micro fibre cloth")).toBeGreaterThan(0.75);
  });
});
