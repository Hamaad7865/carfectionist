import { z } from "zod";
import type { InvoiceExtraction } from "./types";

const confidence = z.number().finite().min(0).max(1);
const nullableText = z.string().trim().nullable();
const amount = z.number().finite().nonnegative().nullable();

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  }, "Invalid calendar date")
  .nullable();

export const invoiceExtractionSchema = z
  .object({
    document_type: z.enum([
      "supplier_invoice",
      "credit_note",
      "receipt",
      "delivery_note",
      "quote",
      "statement",
      "other",
    ]),
    supplier: z
      .object({
        name: nullableText,
        brn: nullableText,
        vat_number: nullableText,
        address: nullableText,
        confidence: z
          .object({
            name: confidence,
            brn: confidence,
            vat_number: confidence,
            address: confidence,
          })
          .strict(),
      })
      .strict(),
    invoice_number: nullableText,
    invoice_date: isoDate,
    currency: z.string().trim().length(3).transform((value) => value.toUpperCase()),
    prices_include_vat: z.boolean(),
    lines: z
      .array(
        z
          .object({
            description: z.string().trim().min(1),
            supplier_sku: nullableText,
            qty: z.number().finite().positive(),
            unit: nullableText,
            unit_price: z.number().finite().nonnegative(),
            line_total: z.number().finite().nonnegative(),
            confidence: confidence,
          })
          .strict(),
      )
      .max(500),
    subtotal: amount,
    vat_amount: amount,
    total: amount,
    confidence: z
      .object({
        document_type: confidence,
        invoice_number: confidence,
        invoice_date: confidence,
        currency: confidence,
        prices_include_vat: confidence,
        lines: confidence,
        subtotal: confidence,
        vat_amount: confidence,
        total: confidence,
      })
      .strict(),
  })
  .strict() satisfies z.ZodType<InvoiceExtraction>;

export const geminiInvoiceResponseSchema = {
  type: "OBJECT",
  required: [
    "document_type",
    "supplier",
    "invoice_number",
    "invoice_date",
    "currency",
    "prices_include_vat",
    "lines",
    "subtotal",
    "vat_amount",
    "total",
    "confidence",
  ],
  properties: {
    document_type: {
      type: "STRING",
      enum: ["supplier_invoice", "credit_note", "receipt", "delivery_note", "quote", "statement", "other"],
    },
    supplier: {
      type: "OBJECT",
      required: ["name", "brn", "vat_number", "address", "confidence"],
      properties: {
        name: { type: "STRING", nullable: true },
        brn: { type: "STRING", nullable: true },
        vat_number: { type: "STRING", nullable: true },
        address: { type: "STRING", nullable: true },
        confidence: confidenceSchema([
          "name",
          "brn",
          "vat_number",
          "address",
        ]),
      },
    },
    invoice_number: { type: "STRING", nullable: true },
    invoice_date: {
      type: "STRING",
      description: "ISO date YYYY-MM-DD, or null when it is not visible.",
      nullable: true,
    },
    currency: { type: "STRING", description: "ISO 4217 currency code." },
    prices_include_vat: { type: "BOOLEAN" },
    lines: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        required: [
          "description",
          "supplier_sku",
          "qty",
          "unit",
          "unit_price",
          "line_total",
          "confidence",
        ],
        properties: {
          description: { type: "STRING" },
          supplier_sku: { type: "STRING", nullable: true },
          qty: { type: "NUMBER" },
          unit: { type: "STRING", nullable: true },
          unit_price: { type: "NUMBER" },
          line_total: { type: "NUMBER" },
          confidence: { type: "NUMBER" },
        },
      },
    },
    subtotal: { type: "NUMBER", nullable: true },
    vat_amount: { type: "NUMBER", nullable: true },
    total: { type: "NUMBER", nullable: true },
    confidence: confidenceSchema([
      "document_type",
      "invoice_number",
      "invoice_date",
      "currency",
      "prices_include_vat",
      "lines",
      "subtotal",
      "vat_amount",
      "total",
    ]),
  },
} as const;

function confidenceSchema(keys: string[]) {
  return {
    type: "OBJECT",
    required: keys,
    properties: Object.fromEntries(keys.map((key) => [key, { type: "NUMBER" }])),
  };
}
