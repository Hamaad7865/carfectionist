import { readFile } from "node:fs/promises";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  arrayBufferToBase64,
  GeminiInvoiceReader,
} from "./gemini";
import { isSupplierInvoiceExtraction, normaliseInvoice } from "./checks";
import type { InvoiceExtraction } from "./types";

const pngPath = process.env.GEMINI_LIVE_INVOICE_PNG;
const pdfPath = process.env.GEMINI_LIVE_INVOICE_PDF;
const nonInvoicePath = process.env.GEMINI_LIVE_NON_INVOICE_PNG;
const enabled = Boolean(
  process.env.GEMINI_API_KEY &&
  pngPath &&
  pdfPath &&
  nonInvoicePath,
);

function bufferToArrayBuffer(buffer: Buffer): ArrayBuffer {
  return buffer.buffer.slice(
    buffer.byteOffset,
    buffer.byteOffset + buffer.byteLength,
  ) as ArrayBuffer;
}

async function readFixture(path: string, mimeType: string): Promise<InvoiceExtraction> {
  const bytes = await readFile(path);
  const reader = new GeminiInvoiceReader();
  return reader.read({
    pages: [{ mimeType, base64: arrayBufferToBase64(bufferToArrayBuffer(bytes)) }],
  });
}

function summary(
  label: string,
  extraction: InvoiceExtraction,
  warnings: string[],
) {
  return {
    fixture: label,
    documentType: extraction.document_type,
    supplier: extraction.supplier.name,
    brn: extraction.supplier.brn,
    vatNumber: extraction.supplier.vat_number,
    invoiceNumber: extraction.invoice_number,
    invoiceDate: extraction.invoice_date,
    currency: extraction.currency,
    pricesIncludeVat: extraction.prices_include_vat,
    lineCount: extraction.lines.length,
    lines: extraction.lines.map((line) => ({
      description: line.description,
      sku: line.supplier_sku,
      qty: line.qty,
      unit: line.unit,
      unitPrice: line.unit_price,
      lineTotal: line.line_total,
      confidence: line.confidence,
    })),
    subtotal: extraction.subtotal,
    vatAmount: extraction.vat_amount,
    total: extraction.total,
    warnings,
  };
}

function expectInvoice(extraction: InvoiceExtraction) {
  expect(isSupplierInvoiceExtraction(extraction)).toBe(true);
  expect(extraction.supplier.name?.toLowerCase()).toContain("ocean drive");
  expect(extraction.supplier.brn?.replace(/\D/g, "")).toBe("24178932");
  expect(extraction.supplier.vat_number?.replace(/\D/g, "")).toBe("27123456");
  expect(extraction.invoice_number).toMatch(/SI-2026-1287/i);
  expect(extraction.invoice_date).toBe("2026-12-09");
  expect(extraction.currency).toBe("MUR");
  expect(extraction.prices_include_vat).toBe(false);
  expect(extraction.lines).toHaveLength(5);
  expect(
    extraction.lines.map((line) => ({
      sku: line.supplier_sku,
      qty: line.qty,
      unitPrice: line.unit_price,
      lineTotal: line.line_total,
    })),
  ).toEqual([
    { sku: "CS-5L", qty: 6, unitPrice: 500, lineTotal: 3000 },
    { sku: "MT-1200", qty: 12, unitPrice: 275, lineTotal: 3300 },
    { sku: "SS-750", qty: 8, unitPrice: 650, lineTotal: 5200 },
    { sku: "PW-C5", qty: 5, unitPrice: 420, lineTotal: 2100 },
    { sku: "GC-1L", qty: 10, unitPrice: 180, lineTotal: 1800 },
  ]);
  expect(extraction.subtotal).toBe(15400);
  expect(extraction.vat_amount).toBe(2310);
  expect(extraction.total).toBe(17710);

  const normalised = normaliseInvoice(extraction);
  const arithmeticWarnings = normalised.warnings.filter((warning) =>
    [
      "line_subtotal_mismatch",
      "line_extension_1",
      "line_extension_2",
      "line_extension_3",
      "line_extension_4",
      "line_extension_5",
      "vat_rate_mismatch",
      "total_mismatch",
    ].includes(warning.code),
  );
  expect(arithmeticWarnings).toEqual([]);
  expect(normalised.lines.every((line) => line.unit_price >= 0 && line.line_total >= 0)).toBe(true);
  return normalised.warnings.map((warning) => warning.code);
}

describe.skipIf(!enabled)("GeminiInvoiceReader live fixtures", () => {
  it("reads a photo-like supplier invoice PNG", async () => {
    const extraction = await readFixture(pngPath!, "image/png");
    const warnings = expectInvoice(extraction);
    console.info(JSON.stringify(summary("supplier-invoice-png", extraction, warnings)));
  }, 120_000);

  it("reads the same supplier invoice as a PDF", async () => {
    const extraction = await readFixture(pdfPath!, "application/pdf");
    const warnings = expectInvoice(extraction);
    console.info(JSON.stringify(summary("supplier-invoice-pdf", extraction, warnings)));
  }, 120_000);

  it("rejects a non-invoice document in the document-type decision", async () => {
    const extraction = await readFixture(nonInvoicePath!, "image/png");
    expect(isSupplierInvoiceExtraction(extraction)).toBe(false);
    console.info(
      JSON.stringify(
        summary("non-invoice-png", extraction, normaliseInvoice(extraction).warnings.map((warning) => warning.code)),
      ),
    );
  }, 120_000);
});
