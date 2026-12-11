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
  billKindOf,
  duplicateMessage,
  figuresAddUp,
  findDuplicateBills,
  type BillKey,
  type FiguresState,
} from "@/lib/invoice-reader/review-math";
import { rupeesToCents } from "@/lib/money";
import { logAudit } from "@/lib/supabase/audit";
import { applyPriceChanges } from "@/lib/pricing/apply";
import { ExpenseAlreadyExists, confirmCreditNote, type CreditNotePorts } from "@/lib/supplier-bills/credit-note-confirm";
import { receiveBillStock, returnBillStock } from "./stock";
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

interface PeerBillRow {
  id: string;
  status: string;
  document_type: string | null;
  supplier_id: string | null;
  invoice_number: string | null;
  invoice_date: string | null;
  total: string | number | null;
}

/** Other bills from one supplier that could be the same bill (confirmed, or still being reviewed). */
async function loadPeerBills(
  sb: Awaited<ReturnType<typeof createClient>>,
  tenantId: string,
  supplierId: string,
): Promise<BillKey[]> {
  const { data, error } = await sb
    .from("supplier_invoices")
    .select("id, status, document_type, supplier_id, invoice_number, invoice_date, total")
    .eq("tenant_id", tenantId)
    .eq("supplier_id", supplierId)
    .in("status", ["confirmed", "needs_review"]);
  if (error) throw new Error(error.message);
  return ((data ?? []) as PeerBillRow[]).map((row) => ({
    id: row.id,
    kind: billKindOf(row.document_type),
    status: row.status,
    supplierId: row.supplier_id,
    invoiceNumber: row.invoice_number,
    invoiceDate: row.invoice_date,
    totalCents: row.total == null ? null : rupeesToCents(Number(row.total)),
  }));
}

export interface ScanSummary {
  status: string;
  kind: "invoice" | "credit_note";
  supplierName: string | null;
  supplierConfidence: number | null;
  invoiceNumber: string | null;
  lineCount: number;
  matchedLines: number;
  figures: FiguresState;
  totalCents: number | null;
  subtotalCents: number | null;
  vatCents: number | null;
  duplicate: boolean;
  proofCount: number;
}

export async function processSupplierInvoiceAction(
  invoiceId: string,
): Promise<ActionResult<ScanSummary>> {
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

    const [suppliersResult, products, aliasesResult] = await Promise.all([
      sb.from("suppliers").select("id, name, brn, vat_number").order("name"),
      fetchAllRows<ProductMatchRow>(() =>
        sb
          .from("products")
          .select("id, name, sku, barcode, cost_price")
          .eq("is_active", true),
      ),
      sb.from("supplier_product_aliases").select("product_id, supplier_id, normalized_alias, supplier_sku"),
    ]);
    if (suppliersResult.error) throw new Error(suppliersResult.error.message);
    if (aliasesResult.error) throw new Error(aliasesResult.error.message);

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
    const kind = billKindOf(extraction.document_type);
    const subtotalCents = extraction.subtotal == null ? null : rupeesToCents(extraction.subtotal);
    const vatCents = extraction.vat_amount == null ? null : rupeesToCents(extraction.vat_amount);
    const totalCents = extraction.total == null ? null : rupeesToCents(extraction.total);
    let duplicate = false;
    if (isSupplierInvoice && supplierMatch.id) {
      const found = findDuplicateBills(
        {
          id: invoiceId,
          kind,
          status: "needs_review",
          supplierId: supplierMatch.id,
          invoiceNumber: extraction.invoice_number,
          invoiceDate: extraction.invoice_date,
          totalCents,
        },
        await loadPeerBills(sb, ctx.tenantId, supplierMatch.id),
      );
      const supplierName = (suppliersResult.data ?? []).find((s) => s.id === supplierMatch.id)?.name ?? "this supplier";
      if (found.confirmed[0]) {
        duplicate = true;
        warnings.unshift({
          code: "duplicate_invoice",
          message: `${duplicateMessage(found.confirmed[0], supplierName, extraction.invoice_number)} Discard this scan, or fix the number if it is a different bill.`,
          severity: "error",
        });
      } else if (found.pending[0]) {
        warnings.unshift({
          code: "duplicate_pending",
          message: duplicateMessage(found.pending[0], supplierName, extraction.invoice_number),
          severity: "warning",
        });
      }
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
    const supplierName = (suppliersResult.data ?? []).find((s) => s.id === supplierMatch.id)?.name ?? null;
    return {
      ok: true,
      data: {
        status: isSupplierInvoice ? "needs_review" : "rejected",
        kind,
        supplierName: supplierName ?? extraction.supplier.name,
        supplierConfidence: supplierMatch.id ? supplierMatch.confidence ?? null : null,
        invoiceNumber: extraction.invoice_number,
        lineCount: matchedLines.length,
        matchedLines: matchedLines.filter((line) => line.product_id).length,
        figures: figuresAddUp({ subtotalCents, vatCents, totalCents }).state,
        totalCents,
        subtotalCents,
        vatCents,
        duplicate,
        proofCount: paths.length,
      },
    };
  } catch (error) {
    const raw = error instanceof Error ? error.message : "";
    const message =
      error instanceof InvoiceReaderConfigurationError
        ? error.message
        : /document_type_check/.test(raw)
          ? "Credit notes need the latest database update, which has not been applied yet. Ask the owner to run the pending database update, then read this scan again."
          : raw || "The invoice could not be read.";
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
    .select("id, status, document_type")
    .eq("id", input.invoiceId)
    .eq("tenant_id", tenantId)
    .maybeSingle();
  if (invoiceError) throw new Error(invoiceError.message);
  if (!invoice || invoice.status !== "needs_review") throw new Error("This invoice is no longer editable.");
  const isCreditNote = billKindOf(invoice.document_type) === "credit_note";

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
        // a credit note never changes a catalogue cost
        apply_cost: isCreditNote ? false : line.applyCost,
      })
      .eq("id", line.id)
      .eq("invoice_id", input.invoiceId)
      .eq("tenant_id", tenantId)
      .select("id")
      .single();
    if (error) throw new Error(error.message);
  }

  if (input.purchaseOrderId !== undefined) {
    // kept in its own update: the column arrives with migration 20261211000020, and a bill that is not
    // matched to an order (the usual case) must keep saving even before that migration has run.
    if (input.purchaseOrderId) {
      // the order must be this supplier's, and still open: a leftover id from a corrected supplier, a
      // cancelled order or a draft one is refused rather than silently saved.
      const { data: po, error: lookupError } = await sb
        .from("purchase_orders")
        .select("id")
        .eq("id", input.purchaseOrderId)
        .eq("tenant_id", tenantId)
        .eq("supplier_id", input.supplierId)
        .in("status", ["ordered", "partially_received", "received"])
        .maybeSingle();
      if (lookupError) throw new Error(lookupError.message);
      if (!po) throw new Error("The purchase order does not belong to this supplier or is no longer open. Pick the order again, or choose no order.");
    }
    const { error: poError } = await sb
      .from("supplier_invoices")
      .update({ purchase_order_id: input.purchaseOrderId })
      .eq("id", input.invoiceId)
      .eq("tenant_id", tenantId);
    if (poError) throw new Error(poError.message);
  }

  if (input.legalEntityId !== undefined) {
    // its own update, like the purchase order: the column arrives with migration 20261211000040
    const { error: companyError } = await sb
      .from("supplier_invoices")
      .update({ legal_entity_id: input.legalEntityId })
      .eq("id", input.invoiceId)
      .eq("tenant_id", tenantId);
    if (companyError) throw new Error(companyError.message);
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

/** The database side of the credit-note flow: each port is one small read or write. */
function creditNotePorts(sb: Awaited<ReturnType<typeof createClient>>, ctx: { tenantId: string }, actorId: string | null): CreditNotePorts {
  return {
    async billStatus(billId) {
      const { data, error } = await sb.from("supplier_invoices").select("status").eq("id", billId).eq("tenant_id", ctx.tenantId).maybeSingle();
      if (error) throw new Error(error.message);
      return (data?.status as string | undefined) ?? null;
    },
    async findExpense(billId) {
      const { data, error } = await sb.from("expenses").select("id").eq("supplier_invoice_id", billId).eq("tenant_id", ctx.tenantId).maybeSingle();
      if (error) throw new Error(error.message);
      return (data?.id as string | undefined) ?? null;
    },
    async insertExpense(expense) {
      const { data, error } = await sb
        .from("expenses")
        .insert({
          tenant_id: ctx.tenantId,
          category: "Supplies",
          description: expense.description,
          amount: expense.amountCents / 100,
          vat_amount: expense.vatCents / 100,
          status: "due",
          expense_date: expense.date,
          supplier_id: expense.supplierId,
          receipt_path: expense.receiptPath,
          created_by: actorId,
          supplier_invoice_id: expense.billId,
        })
        .select("id")
        .single();
      if (error?.code === "23505") throw new ExpenseAlreadyExists(); // the database allows one expense per bill
      if (error || !data) throw new Error(error?.message ?? "The expense was not saved.");
      return data.id as string;
    },
    async markConfirmed(billId, expenseId) {
      const { data, error } = await sb
        .from("supplier_invoices")
        .update({ status: "confirmed", expense_id: expenseId, confirmed_by: actorId, confirmed_at: new Date().toISOString() })
        .eq("id", billId)
        .eq("tenant_id", ctx.tenantId)
        .eq("status", "needs_review")
        .select("id");
      if (error) throw new Error(error.message);
      return (data ?? []).length > 0;
    },
  };
}

/** Confirm a credit note (after its draft was saved) and return the same shape the confirm function returns. */
async function confirmCreditNoteInDb(
  sb: Awaited<ReturnType<typeof createClient>>,
  ctx: { tenantId: string; userId: string },
  invoiceId: string,
): Promise<{ id: string; expense_id: string; document_type: string }> {
  const { data: actor } = await sb.from("app_users").select("id").eq("auth_user_id", ctx.userId).maybeSingle();
  const actorId = (actor?.id as string | undefined) ?? null;
  const { data: bill, error } = await sb
    .from("supplier_invoices")
    .select("supplier_id, invoice_number, invoice_date, subtotal, vat_amount, file_paths")
    .eq("id", invoiceId)
    .eq("tenant_id", ctx.tenantId)
    .maybeSingle();
  if (error || !bill) throw new Error(error?.message ?? "Supplier invoice not found.");
  if (!bill.supplier_id || !bill.invoice_number || !bill.invoice_date || bill.subtotal == null || bill.vat_amount == null) {
    throw new Error("Fill in the supplier, number, date, subtotal and VAT before confirming.");
  }
  const ports = creditNotePorts(sb, ctx, actorId);
  const outcome = await confirmCreditNote(ports, {
    id: invoiceId,
    supplierId: bill.supplier_id as string,
    invoiceNumber: bill.invoice_number as string,
    invoiceDate: bill.invoice_date as string,
    subtotalCents: rupeesToCents(Number(bill.subtotal)),
    vatCents: rupeesToCents(Number(bill.vat_amount)),
    receiptPath: Array.isArray(bill.file_paths) ? ((bill.file_paths as string[])[0] ?? null) : null,
  });
  if (outcome.kind === "failed") throw new Error(outcome.message);
  const expenseId = outcome.kind === "confirmed" ? outcome.expenseId : await ports.findExpense(invoiceId);
  if (!expenseId) throw new Error("The credit note is confirmed but its expense could not be found.");
  if (outcome.kind === "confirmed") {
    await logAudit(sb, {
      tenantId: ctx.tenantId,
      actorId,
      eventType: "supplier_invoice.confirmed",
      refType: "supplier_invoice",
      refId: invoiceId,
      payload: { kind: "credit_note", expense_id: expenseId, total_cents: -(rupeesToCents(Number(bill.subtotal)) + rupeesToCents(Number(bill.vat_amount))), resumed: outcome.resumed },
      deviceId: "back-office",
    });
  }
  return { id: invoiceId, expense_id: expenseId, document_type: "credit_note" };
}

export async function confirmSupplierInvoiceAction(
  input: z.input<typeof supplierInvoiceDraftSchema>,
): Promise<ActionResult<{ id: string; notes: { ok: boolean; message: string }[] }>> {
  const parsed = supplierInvoiceDraftSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid invoice review." };
  const ctx = await requireRole(...CONFIRM_ROLES);
  try {
    // Same supplier + invoice number, or same supplier + total + date, already recorded: stop here.
    // (The database's unique index on confirmed supplier + number is the backstop.)
    const check = await createClient();
    const { data: current } = await check
      .from("supplier_invoices")
      .select("document_type, suppliers(name)")
      .eq("id", parsed.data.invoiceId)
      .eq("tenant_id", ctx.tenantId)
      .maybeSingle();
    const found = findDuplicateBills(
      {
        id: parsed.data.invoiceId,
        kind: billKindOf(current?.document_type),
        status: "needs_review",
        supplierId: parsed.data.supplierId,
        invoiceNumber: parsed.data.invoiceNumber,
        invoiceDate: parsed.data.invoiceDate,
        totalCents: parsed.data.totalCents,
      },
      await loadPeerBills(check, ctx.tenantId, parsed.data.supplierId),
    );
    if (found.confirmed[0]) {
      const { data: supplier } = await check
        .from("suppliers")
        .select("name")
        .eq("id", parsed.data.supplierId)
        .eq("tenant_id", ctx.tenantId)
        .maybeSingle();
      return {
        ok: false,
        error: `${duplicateMessage(found.confirmed[0], supplier?.name ?? "this supplier", parsed.data.invoiceNumber)} Nothing was recorded twice. Discard this scan, or correct the number if it is a different bill.`,
      };
    }
    const sb = await saveDraft(parsed.data, ctx.tenantId);
    // An ordinary invoice goes through the existing, trusted confirm function (unchanged). A credit note is
    // confirmed by the TypeScript flow in lib/supplier-bills/credit-note-confirm.ts.
    const row =
      billKindOf(current?.document_type) === "credit_note"
        ? await confirmCreditNoteInDb(sb, ctx, parsed.data.invoiceId)
        : await confirmSupplierInvoice(
            sb,
            parsed.data.invoiceId,
            parsed.data.supplierId,
            parsed.data.lines.map((line) => ({
              line_id: line.id,
              product_id: line.productId,
              apply_cost: line.applyCost,
            })),
          );
    // The bill is recorded. What follows (new selling prices, stock in/out) is reported one by one and can
    // never undo or block the bill.
    const notes: { ok: boolean; message: string }[] = [];
    const { data: actor } = await sb.from("app_users").select("id").eq("auth_user_id", ctx.userId).maybeSingle();
    const actorId = (actor?.id as string | undefined) ?? null;
    if (parsed.data.legalEntityId) {
      // the expense this bill just created carries the same company, so input VAT can be reported per company
      const { error: tagError } = await sb.from("expenses").update({ legal_entity_id: parsed.data.legalEntityId }).eq("id", row.expense_id).eq("tenant_id", ctx.tenantId);
      if (tagError) notes.push({ ok: false, message: `The bill is recorded, but its company tag was not saved on the expense: ${tagError.message}` });
    }
    if (parsed.data.priceChanges?.length) {
      try {
        const res = await applyPriceChanges(sb, {
          tenantId: ctx.tenantId,
          actorId,
          sourceId: row.id,
          changes: parsed.data.priceChanges.map((c) => ({ productId: c.productId, newPriceExVat: c.newPriceCents / 100 })),
        });
        notes.push({ ok: res.skipped.length === 0, message: `${res.applied} selling ${res.applied === 1 ? "price" : "prices"} updated, ${res.queued} price ${res.queued === 1 ? "tag" : "tags"} waiting to print.${res.skipped.length ? ` ${res.skipped.length} could not be changed: ${res.skipped.map((s) => s.reason).join("; ")}` : ""}` });
      } catch (priceError) {
        notes.push({ ok: false, message: `The bill is recorded, but the selling prices were not changed: ${priceError instanceof Error ? priceError.message : "unknown error"}.` });
      }
    }
    if (parsed.data.stock) {
      const stockArgs = { tenantId: ctx.tenantId, actorId, invoiceId: row.id, locationId: parsed.data.stock.locationId };
      const outcome = row.document_type === "credit_note" ? await returnBillStock(sb, stockArgs) : await receiveBillStock(sb, stockArgs);
      notes.push(outcome);
    }
    revalidatePath("/purchases/invoices");
    revalidatePath(`/purchases/invoices/${row.id}`);
    revalidatePath("/products");
    revalidatePath("/products/price-tags");
    revalidatePath("/purchases");
    return { ok: true, data: { id: row.id, notes } };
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

export interface OpenPurchaseOrder {
  id: string;
  reference: string | null;
  status: string;
  date: string | null;
  /** Confirmed bills already matched to this order. */
  billedCount: number;
  lines: { id: string; productId: string; name: string; qtyOrdered: number; qtyReceived: number; unitCost: number; qtyBilledBefore: number }[];
}

/** The supplier's purchase orders that a bill could belong to: ordered, part-received or received. */
export async function loadSupplierPurchaseOrdersAction(supplierId: string): Promise<ActionResult<OpenPurchaseOrder[]>> {
  const ctx = await requireRole(...SCAN_ROLES);
  if (!idSchema.safeParse(supplierId).success) return { ok: false, error: "Unknown supplier." };
  const sb = await createClient();
  const poQuery = (withoutReceipts: boolean) => {
    let q = sb
      .from("purchase_orders")
      .select("id, reference, status, order_date, lines:purchase_order_lines(id, product_id, qty_ordered, qty_received, unit_cost, products(name))")
      .eq("tenant_id", ctx.tenantId)
      .eq("supplier_id", supplierId)
      .in("status", ["ordered", "partially_received", "received"]);
    // receipt orders made by "also receive this stock" belong to a bill: they are not orders to match one against
    if (withoutReceipts) q = q.is("supplier_invoice_id", null);
    return q.order("created_at", { ascending: false }).limit(60);
  };
  let { data, error } = await poQuery(true);
  if (error) ({ data, error } = await poQuery(false)); // before the database update the column does not exist
  if (error) return { ok: false, error: error.message };
  const ids = (data ?? []).map((po) => po.id as string);
  // Earlier CONFIRMED bills on each order: how many, and how much of each product they billed. Before the
  // migration the column does not exist: then nothing is counted rather than the whole check failing.
  const billed = new Map<string, number>();
  const billedQty = new Map<string, number>(); // `${poId}:${productId}` -> quantity
  if (ids.length) {
    const { data: bills, error: billError } = await sb
      .from("supplier_invoices")
      .select("purchase_order_id, lines:supplier_invoice_lines(product_id, qty)")
      .eq("tenant_id", ctx.tenantId)
      .eq("status", "confirmed")
      .in("purchase_order_id", ids);
    if (!billError) {
      for (const b of (bills ?? []) as { purchase_order_id: string; lines: { product_id: string | null; qty: number | string }[] }[]) {
        billed.set(b.purchase_order_id, (billed.get(b.purchase_order_id) ?? 0) + 1);
        for (const l of b.lines ?? []) {
          if (!l.product_id) continue;
          const key = `${b.purchase_order_id}:${l.product_id}`;
          billedQty.set(key, (billedQty.get(key) ?? 0) + Number(l.qty));
        }
      }
    }
  }
  /* eslint-disable @typescript-eslint/no-explicit-any */
  return {
    ok: true,
    data: ((data ?? []) as any[]).map((po) => ({
      id: po.id,
      reference: po.reference ?? null,
      status: po.status,
      date: po.order_date ?? null,
      billedCount: billed.get(po.id) ?? 0,
      lines: (po.lines ?? []).map((l: any) => ({
        id: l.id,
        productId: l.product_id,
        name: l.products?.name ?? "Product",
        qtyOrdered: Number(l.qty_ordered),
        qtyReceived: Number(l.qty_received ?? 0),
        unitCost: Number(l.unit_cost),
        qtyBilledBefore: billedQty.get(`${po.id}:${l.product_id}`) ?? 0,
      })),
    })),
  };
  /* eslint-enable @typescript-eslint/no-explicit-any */
}

const moveStockSchema = z.object({ invoiceId: z.string().uuid(), locationId: z.string().uuid() });

/**
 * Receive (invoice) or take out (credit note) a CONFIRMED bill's stock after the fact, for a bill confirmed
 * without the stock box ticked. Done once per bill; the stock helpers refuse a second time.
 */
export async function moveBillStockAction(input: z.input<typeof moveStockSchema>): Promise<ActionResult<{ message: string }>> {
  const ctx = await requireRole(...CONFIRM_ROLES);
  const parsed = moveStockSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Choose where the stock goes." };
  const sb = await createClient();
  const { data: bill } = await sb.from("supplier_invoices").select("document_type").eq("id", parsed.data.invoiceId).eq("tenant_id", ctx.tenantId).maybeSingle();
  if (!bill) return { ok: false, error: "Supplier invoice not found." };
  const { data: actor } = await sb.from("app_users").select("id").eq("auth_user_id", ctx.userId).maybeSingle();
  const args = { tenantId: ctx.tenantId, actorId: (actor?.id as string | undefined) ?? null, invoiceId: parsed.data.invoiceId, locationId: parsed.data.locationId };
  const outcome = bill.document_type === "credit_note" ? await returnBillStock(sb, args) : await receiveBillStock(sb, args);
  revalidatePath(`/purchases/invoices/${parsed.data.invoiceId}`);
  revalidatePath("/products");
  revalidatePath("/purchases");
  return outcome.ok ? { ok: true, data: { message: outcome.message } } : { ok: false, error: outcome.message };
}
