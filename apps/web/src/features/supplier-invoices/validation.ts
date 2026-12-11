import { z } from "zod";

export const supplierInvoiceLineDraftSchema = z
  .object({
    id: z.string().uuid(),
    description: z.string().trim().min(1),
    supplierSku: z.string().trim().nullable(),
    qtyMilli: z.number().int().positive().max(1_000_000_000),
    unit: z.string().trim().nullable(),
    unitCostUnits: z.number().int().nonnegative().max(99_999_999_999_999),
    lineTotalCents: z.number().int().nonnegative().max(99_999_999_999),
    productId: z.string().uuid().nullable(),
    applyCost: z.boolean(),
  })
  .refine((line) => !line.applyCost || line.productId != null, {
    message: "A selected cost update must have a product.",
    path: ["productId"],
  });

const invoiceDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const date = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }, "Enter a valid invoice date.");

export const supplierInvoiceDraftSchema = z
  .object({
    invoiceId: z.string().uuid(),
    supplierId: z.string().uuid(),
    invoiceNumber: z.string().trim().min(1),
    invoiceDate,
    currency: z.literal("MUR"),
    /** The purchase order this bill was matched to. undefined = leave as is; null = clear it. */
    purchaseOrderId: z.string().uuid().nullable().optional(),
    /** The company billed (a shop with several companies). undefined = leave as is; null = clear it. */
    legalEntityId: z.string().uuid().nullable().optional(),
    pricesIncludeVat: z.boolean(),
    subtotalCents: z.number().int().nonnegative().max(99_999_999_999),
    vatCents: z.number().int().nonnegative().max(99_999_999_999),
    totalCents: z.number().int().nonnegative().max(99_999_999_999),
    lines: z.array(supplierInvoiceLineDraftSchema).min(1).max(500),
    /** Pricing step: new VAT-exclusive selling prices (cents) to apply once the bill is recorded. */
    priceChanges: z.array(z.object({ productId: z.string().uuid(), newPriceCents: z.number().int().positive().max(99_999_999_99), newStoredCents: z.number().int().positive().max(99_999_999_99).optional() })).max(200).optional(),
    /** Stock step: move the bill's stocked lines in (invoice) or out (credit note) at this location. Off by default. */
    stock: z.object({ locationId: z.string().uuid() }).optional(),
  })
  .superRefine((input, context) => {
    const lineIds = input.lines.map((line) => line.id);
    if (new Set(lineIds).size !== lineIds.length) {
      context.addIssue({
        code: "custom",
        message: "Each invoice line must be reviewed exactly once.",
        path: ["lines"],
      });
    }
    const products = input.lines
      .filter((line) => line.applyCost && line.productId)
      .map((line) => line.productId);
    if (new Set(products).size !== products.length) {
      context.addIssue({
        code: "custom",
        message: "Select only one price update per product.",
        path: ["lines"],
      });
    }
  });

export type SupplierInvoiceDraftInput = z.infer<typeof supplierInvoiceDraftSchema>;
