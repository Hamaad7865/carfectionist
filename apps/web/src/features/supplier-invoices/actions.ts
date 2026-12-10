"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getSessionContext, requireRole } from "@/lib/auth/session";
import { confirmSupplierInvoice } from "@/lib/supabase/rpc";
import { fetchAllRows } from "@/lib/supabase/paginate";
import {
  GeminiInvoiceReader,
  InvoiceReaderConfigurationError,
  arrayBufferToBase64,
} from "@/lib/invoice-reader/gemini";
import { isSupplierInvoiceExtraction, normaliseInvoice } from "@/lib/invoice-reader/checks";
import {
  matchProduct,
  matchSupplier,
  type SupplierMatchCandidate,
  type SupplierProductAlias,
} from "@/lib/invoice-reader/matching";
import type { ProductCostHistoryRow } from "@/lib/supabase/queries/supplier-invoices";
import {
  supplierInvoiceDraftSchema,
  type SupplierInvoiceDraftInput,
} from "./validation";

const SCAN_ROLES = ["owner", "manager", "accountant"] as const;
const CONFIRM_ROLES = ["owner", "manager"] as const;
const ACCEPTED_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
  "application/pdf",
] as const;

type ActionResult<T = undefined> =
  | { ok: true; data: T }
  | { ok: false; error: string };

const fileSchema = z.object({
  path: z.string().min(1).max(500),
  mimeType: z.enum(ACCEPTED_MIME_TYPES),
  size: z.number().int().nonnegative().max(15 * 1024 * 1024),
});

const createSchema = z.object({
  files: z.array(fileSchema).min(1).max(10),
});

export async function createSupplierInvoiceScanAction(
  input: z.input<typeof createSchema>,
): Promise<ActionResult<{ id: string }>> {
  const ctx = await requireRole(...SCAN_ROLES);
  const parsed = createSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Choose up to 10 invoice pages, each under 15 MB." };
  if (parsed.data.files.some((file) => !file.path.startsWith(`${ctx.tenantId}/`) || file.path.includes(".."))) {
    return { ok: false, error: "Invoice files must be stored in this shop’s private folder." };
  }

  const sb = await createClient();
  const { data: actor } = await sb
    .from("app_users")
    .select("id")
    .eq("auth_user_id", ctx.userId)
    .maybeSingle();
  const { data, error } = await sb
    .from("supplier_invoices")
    .insert({
      tenant_id: ctx.tenantId,
      status: "processing",
      file_paths: parsed.data.files.map((file) => file.path),
      created_by: actor?.id ?? null,
    })
    .select("id")
    .single();
  if (error) return { ok: false, error: error.message };
  revalidatePath("/purchases/invoices");
  return { ok: true, data: { id: String((data as { id: string }).id) } };
}

const idSchema = z.string().uuid();

interface SupplierRow {
  id: string;
  name: string;
  brn: string | null;
  vat_number: string | null;
}

interface ProductMatchRow {
  id: string;
  name: string;
  sku: string | null;
  barcode: string | null;
  cost_price: string | number;
}

interface DuplicateInvoiceRow {
  supplier_id: string | null;
  invoice_number: string | null;
}

export async function processSupplierInvoiceAction(
  invoiceId: string,
): Promise<ActionResult<{ status: string }>> {
  const ctx = await requireRole(...SCAN_ROLES);
  if (!idSchema.safeParse(invoiceId).success) return { ok: false, error: "Unknown invoice." };
  const sb = await createClient();
  const { data: invoice, error: invoiceError } = await sb
    .from("supplier_invoices")
    .select("id, tenant_id, status, file_paths")
    .eq("id", invoiceId)
    .maybeSingle();
  if (invoiceError) return { ok: false, error: invoiceError.message };
  if (!invoice || invoice.tenant_id !== ctx.tenantId) return { ok: false, error: "Supplier invoice not found." };
  if (invoice.status !== "processing" && invoice.status !== "failed") {
    return { ok: false, error: "This invoice has already been read. Refresh the page to continue." };
  }

  try {
    const reader = new GeminiInvoiceReader();
    const paths = Array.isArray(invoice.file_paths) ? (invoice.file_paths as string[]) : [];
    if (!paths.length) throw new Error("This scan has no proof files.");

    const pages = [];
    for (const path of paths) {
      const { data, error } = await sb.storage.from("supplier-invoices").download(path);
      if (error || !data) throw new Error(error?.message ?? `Could not open ${path.split("/").pop()}.`);
      const extension = path.split(".").pop()?.toLowerCase();
      const mimeType =
        extension === "pdf"
          ? "application/pdf"
          : extension === "png"
            ? "image/png"
            : extension === "webp"
              ? "image/webp"
              : extension === "heic"
                ? "image/heic"
                : extension === "heif"
                  ? "image/heif"
                  : "image/jpeg";
      pages.push({ mimeType, base64: arrayBufferToBase64(await data.arrayBuffer()) });
    }

    const extraction = await reader.read({ pages });
    const normalised = normaliseInvoice(extraction);
    const warnings = [...normalised.warnings];
    const isSupplierInvoice = isSupplierInvoiceExtraction(extraction);
    if (!isSupplierInvoice) {
      warnings.unshift({
        code: "not_supplier_invoice",
        message: `This document was identified as ${extraction.document_type.replaceAll("_", " ")} and cannot be confirmed as a supplier invoice.`,
        severity: "error",
      });
    }

    const [suppliersResult, products, aliasesResult, duplicateResult] = await Promise.all([
      sb.from("suppliers").select("id, name, brn, vat_number").order("name"),
      fetchAllRows<ProductMatchRow>(() =>
        sb
          .from("products")
          .select("id, name, sku, barcode, cost_price")
          .eq("is_active", true),
      ),
      sb.from("supplier_product_aliases").select("product_id, supplier_id, normalized_alias, supplier_sku"),
      isSupplierInvoice && extraction.invoice_number
        ? sb
            .from("supplier_invoices")
            .select("id, supplier_id, invoice_number, status")
            .eq("status", "confirmed")
            .neq("id", invoiceId)
        : Promise.resolve({ data: [], error: null }),
    ]);
    if (suppliersResult.error) throw new Error(suppliersResult.error.message);
    if (aliasesResult.error) throw new Error(aliasesResult.error.message);
    if (duplicateResult.error) throw new Error(duplicateResult.error.message);

    const supplierMatch = matchSupplier(
      extraction.supplier,
      (suppliersResult.data ?? []) as SupplierRow[] satisfies SupplierMatchCandidate[],
    );
    const aliases = (aliasesResult.data ?? []) as SupplierProductAlias[];
    const productCandidates = products.map((product) => ({
      id: product.id,
      name: product.name,
      sku: product.sku,
      barcode: product.barcode,
      costPrice: Number(product.cost_price),
    }));
    const duplicate = (duplicateResult.data ?? []).some(
      (row: DuplicateInvoiceRow) =>
        row.supplier_id === supplierMatch.id &&
        String(row.invoice_number ?? "").trim().toLowerCase() ===
          String(extraction.invoice_number ?? "").trim().toLowerCase(),
    );
    if (duplicate) {
      warnings.unshift({
        code: "duplicate_invoice",
        message: "A confirmed supplier bill already uses this supplier and invoice number.",
        severity: "error",
      });
    }

    const matchedLines = normalised.lines.map((line, index) => {
      const match = matchProduct(line, supplierMatch.id, productCandidates, aliases);
      const previous = productCandidates.find((product) => product.id === match.id)?.costPrice ?? null;
      return {
        tenant_id: ctx.tenantId,
        invoice_id: invoiceId,
        line_no: index + 1,
        raw_description: line.description,
        supplier_sku: line.supplier_sku,
        qty: line.qty,
        unit: line.unit,
        unit_cost: line.unit_price,
        line_total: line.line_total,
        product_id: match.id,
        match_method: match.method,
        match_confidence: match.confidence,
        previous_cost: previous,
        apply_cost: false,
      };
    });

    const deleteResult = await sb.from("supplier_invoice_lines").delete().eq("invoice_id", invoiceId);
    if (deleteResult.error) throw new Error(deleteResult.error.message);
    if (matchedLines.length) {
      const insertResult = await sb.from("supplier_invoice_lines").insert(matchedLines);
      if (insertResult.error) throw new Error(insertResult.error.message);
    }
    if (!matchedLines.length) {
      warnings.push({
        code: "missing_lines",
        message: "No product lines were found. Add them to the review before confirming.",
        severity: "error",
      });
    }

    const { error: updateError } = await sb
      .from("supplier_invoices")
      .update({
        status: isSupplierInvoice ? "needs_review" : "rejected",
        document_type: extraction.document_type,
        supplier_id: supplierMatch.id,
        invoice_number: extraction.invoice_number,
        invoice_date: extraction.invoice_date,
        currency: extraction.currency,
        prices_include_vat: extraction.prices_include_vat,
        subtotal: extraction.subtotal,
        vat_amount: extraction.vat_amount,
        total: extraction.total,
        raw_extraction: normalised.extraction,
        warnings,
        engine: reader.engine,
        model: reader.model,
        error: isSupplierInvoice ? null : "The reading engine did not identify this as a supplier invoice.",
      })
      .eq("id", invoiceId)
      .eq("tenant_id", ctx.tenantId);
    if (updateError) throw new Error(updateError.message);

    revalidatePath("/purchases/invoices");
    revalidatePath(`/purchases/invoices/${invoiceId}`);
    return { ok: true, data: { status: isSupplierInvoice ? "needs_review" : "rejected" } };
  } catch (error) {
    const message =
      error instanceof InvoiceReaderConfigurationError
        ? error.message
        : error instanceof Error
          ? error.message
          : "The invoice could not be read.";
    await sb
      .from("supplier_invoices")
      .update({ status: "failed", error: message })
      .eq("id", invoiceId)
      .eq("tenant_id", ctx.tenantId);
    revalidatePath("/purchases/invoices");
    revalidatePath(`/purchases/invoices/${invoiceId}`);
    return { ok: false, error: message };
  }
}

export type { SupplierInvoiceDraftInput } from "./validation";

async function saveDraft(input: SupplierInvoiceDraftInput, tenantId: string) {
  const sb = await createClient();
  const { data: invoice, error: invoiceError } = await sb
    .from("supplier_invoices")
    .select("id, status")
    .eq("id", input.invoiceId)
    .eq("tenant_id", tenantId)
    .maybeSingle();
  if (invoiceError) throw new Error(invoiceError.message);
  if (!invoice || invoice.status !== "needs_review") throw new Error("This invoice is no longer editable.");

  const [supplierResult, linesResult, productsResult] = await Promise.all([
    sb.from("suppliers").select("id").eq("id", input.supplierId).eq("tenant_id", tenantId).maybeSingle(),
    sb.from("supplier_invoice_lines").select("id").eq("invoice_id", input.invoiceId).eq("tenant_id", tenantId),
    input.lines.some((line) => line.productId)
      ? sb.from("products").select("id, cost_price").eq("tenant_id", tenantId).in(
          "id",
          input.lines.flatMap((line) => (line.productId ? [line.productId] : [])),
        )
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (supplierResult.error) throw new Error(supplierResult.error.message);
  if (linesResult.error) throw new Error(linesResult.error.message);
  if (productsResult.error) throw new Error(productsResult.error.message);
  const supplier = supplierResult.data;
  const existingLines = linesResult.data ?? [];
  const products = productsResult.data ?? [];
  if (!supplier) throw new Error("Select a supplier from this shop.");
  const existing = new Set((existingLines ?? []).map((line) => line.id));
  if (existing.size !== input.lines.length || input.lines.some((line) => !existing.has(line.id))) {
    throw new Error("The invoice lines changed. Refresh the page and review them again.");
  }
  const productMap = new Map((products ?? []).map((product) => [product.id, Number(product.cost_price)]));
  if (input.lines.some((line) => line.productId && !productMap.has(line.productId))) {
    throw new Error("A matched product does not belong to this shop.");
  }

  for (const line of input.lines) {
    const { error } = await sb
      .from("supplier_invoice_lines")
      .update({
        raw_description: line.description,
        supplier_sku: line.supplierSku,
        qty: line.qtyMilli / 1000,
        unit: line.unit,
        unit_cost: line.unitCostUnits / 10_000,
        line_total: line.lineTotalCents / 100,
        product_id: line.productId,
        previous_cost: line.productId ? productMap.get(line.productId) ?? null : null,
        match_method: line.productId ? "manual" : "none",
        match_confidence: line.productId ? 1 : null,
        apply_cost: line.applyCost,
      })
      .eq("id", line.id)
      .eq("invoice_id", input.invoiceId)
      .eq("tenant_id", tenantId)
      .select("id")
      .single();
    if (error) throw new Error(error.message);
  }

  const { error } = await sb
    .from("supplier_invoices")
    .update({
      supplier_id: input.supplierId,
      invoice_number: input.invoiceNumber,
      invoice_date: input.invoiceDate,
      currency: input.currency,
      prices_include_vat: input.pricesIncludeVat,
      subtotal: input.subtotalCents / 100,
      vat_amount: input.vatCents / 100,
      total: input.totalCents / 100,
    })
    .eq("id", input.invoiceId)
    .eq("tenant_id", tenantId);
  if (error) throw new Error(error.message);
  return sb;
}

export async function saveSupplierInvoiceDraftAction(
  input: z.input<typeof supplierInvoiceDraftSchema>,
): Promise<ActionResult> {
  const ctx = await requireRole(...SCAN_ROLES);
  const parsed = supplierInvoiceDraftSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid invoice review." };
  try {
    await saveDraft(parsed.data, ctx.tenantId);
    revalidatePath(`/purchases/invoices/${parsed.data.invoiceId}`);
    return { ok: true, data: undefined };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Could not save the review." };
  }
}

export async function confirmSupplierInvoiceAction(
  input: z.input<typeof supplierInvoiceDraftSchema>,
): Promise<ActionResult<{ id: string }>> {
  const parsed = supplierInvoiceDraftSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid invoice review." };
  const ctx = await requireRole(...CONFIRM_ROLES);
  try {
    const sb = await saveDraft(parsed.data, ctx.tenantId);
    const row = await confirmSupplierInvoice(
      sb,
      parsed.data.invoiceId,
      parsed.data.supplierId,
      parsed.data.lines.map((line) => ({
        line_id: line.id,
        product_id: line.productId,
        apply_cost: line.applyCost,
      })),
    );
    revalidatePath("/purchases/invoices");
    revalidatePath(`/purchases/invoices/${row.id}`);
    revalidatePath("/products");
    revalidatePath("/purchases");
    return { ok: true, data: { id: row.id } };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Could not confirm the invoice." };
  }
}

export async function discardSupplierInvoiceAction(invoiceId: string): Promise<ActionResult> {
  const ctx = await requireRole(...CONFIRM_ROLES);
  if (!idSchema.safeParse(invoiceId).success) return { ok: false, error: "Unknown invoice." };
  const sb = await createClient();
  const { data, error } = await sb
    .from("supplier_invoices")
    .update({ status: "discarded" })
    .eq("id", invoiceId)
    .eq("tenant_id", ctx.tenantId)
    .neq("status", "confirmed")
    .select("id")
    .maybeSingle();
  if (error) return { ok: false, error: error.message };
  if (!data) return { ok: false, error: "That supplier invoice has already been confirmed." };
  revalidatePath("/purchases/invoices");
  revalidatePath(`/purchases/invoices/${invoiceId}`);
  return { ok: true, data: undefined };
}

const newSupplierSchema = z.object({
  invoiceId: z.string().uuid(),
  name: z.string().trim().min(1),
  brn: z.string().trim().nullable(),
  vatNumber: z.string().trim().nullable(),
  address: z.string().trim().nullable(),
});

export async function createInvoiceSupplierAction(
  input: z.input<typeof newSupplierSchema>,
): Promise<ActionResult<{ id: string }>> {
  const ctx = await requireRole(...CONFIRM_ROLES);
  const parsed = newSupplierSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Enter the supplier details." };
  const sb = await createClient();
  const { data: invoice } = await sb
    .from("supplier_invoices")
    .select("id")
    .eq("id", parsed.data.invoiceId)
    .eq("tenant_id", ctx.tenantId)
    .maybeSingle();
  if (!invoice) return { ok: false, error: "Supplier invoice not found." };
  const { data, error } = await sb
    .from("suppliers")
    .insert({
      tenant_id: ctx.tenantId,
      name: parsed.data.name,
      brn: parsed.data.brn || null,
      vat_number: parsed.data.vatNumber || null,
      address: parsed.data.address || null,
    })
    .select("id")
    .single();
  if (error) return { ok: false, error: error.message };
  revalidatePath(`/purchases/invoices/${parsed.data.invoiceId}`);
  revalidatePath("/contacts");
  return { ok: true, data: { id: String((data as { id: string }).id) } };
}

export async function getSupplierInvoiceCostHistoryAction(
  productId: string,
): Promise<ActionResult<ProductCostHistoryRow[]>> {
  const session = await getSessionContext();
  if (!session) return { ok: false, error: "Your session has expired — sign in again." };
  if (!idSchema.safeParse(productId).success) return { ok: false, error: "Unknown product." };
  const { getProductCostHistory } = await import("@/lib/supabase/queries/supplier-invoices");
  try {
    return { ok: true, data: await getProductCostHistory(productId) };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Could not load cost history." };
  }
}
