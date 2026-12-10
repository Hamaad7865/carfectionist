import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/paginate";
import { muToday } from "@/lib/mu-date";
import { rupeesToCents } from "@/lib/money";
import { invoiceExtractionSchema } from "@/lib/invoice-reader/schema";
import type { InvoiceExtraction, InvoiceReaderWarning } from "@/lib/invoice-reader/types";

export type SupplierInvoiceStatus =
  | "processing"
  | "needs_review"
  | "confirmed"
  | "rejected"
  | "failed"
  | "discarded";

export interface SupplierInvoiceListRow {
  id: string;
  supplierId: string | null;
  supplierName: string | null;
  invoiceNumber: string | null;
  invoiceDate: string | null;
  status: SupplierInvoiceStatus;
  totalCents: number | null;
  lineCount: number;
  increases: number;
  averageIncreasePct: number | null;
  warningCount: number;
  createdAt: string;
  error: string | null;
  documentType: string | null;
}

export interface SupplierInvoiceStats {
  thisMonth: number;
  increases: number;
  averageIncreasePct: number | null;
  awaitingReview: number;
}

export interface SupplierInvoiceListData {
  rows: SupplierInvoiceListRow[];
  stats: SupplierInvoiceStats;
}

interface WarningRow {
  code?: string;
  message?: string;
  severity?: string;
}

export function parseInvoiceWarnings(value: unknown): InvoiceReaderWarning[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const row = item as WarningRow;
    if (!row || typeof row.message !== "string") return [];
    return [
      {
        code: typeof row.code === "string" ? row.code : "review_warning",
        message: row.message,
        severity: row.severity === "error" ? ("error" as const) : ("warning" as const),
      },
    ];
  });
}

export async function getSupplierInvoices(): Promise<SupplierInvoiceListData> {
  const sb = await createClient();
  const { data, error } = await sb
    .from("supplier_invoices")
    .select(
      "id, supplier_id, invoice_number, invoice_date, status, total, created_at, warnings, error, document_type, suppliers(name), lines:supplier_invoice_lines(unit_cost, previous_cost)",
    )
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) throw new Error(error.message);

  const rows = (data ?? []).map((row: any): SupplierInvoiceListRow => { // eslint-disable-line @typescript-eslint/no-explicit-any
    const lines = (row.lines ?? []) as Array<{ unit_cost: string | number; previous_cost: string | number | null }>;
    const deltas = lines
      .filter((line) => line.previous_cost != null && Number(line.previous_cost) > 0 && Number(line.unit_cost) > Number(line.previous_cost))
      .map((line) => ((Number(line.unit_cost) - Number(line.previous_cost)) / Number(line.previous_cost)) * 100);
    return {
      id: String(row.id),
      supplierId: row.supplier_id ?? null,
      supplierName: row.suppliers?.name ?? null,
      invoiceNumber: row.invoice_number ?? null,
      invoiceDate: row.invoice_date ?? null,
      status: row.status as SupplierInvoiceStatus,
      totalCents: row.total == null ? null : rupeesToCents(Number(row.total)),
      lineCount: lines.length,
      increases: deltas.length,
      averageIncreasePct: deltas.length
        ? Math.round((deltas.reduce((sum, value) => sum + value, 0) / deltas.length) * 100) / 100
        : null,
      warningCount: parseInvoiceWarnings(row.warnings).length,
      createdAt: row.created_at,
      error: row.error ?? null,
      documentType: row.document_type ?? null,
    };
  });

  const thisMonth = muToday().slice(0, 7);
  const increases = rows.reduce((sum, row) => sum + row.increases, 0);
  const changed = rows.flatMap((row) =>
    row.averageIncreasePct == null ? [] : [{ pct: row.averageIncreasePct, weight: row.increases }],
  );
  const totalChanged = changed.reduce((sum, row) => sum + row.weight, 0);
  const weightedChange = changed.reduce((sum, row) => sum + row.pct * row.weight, 0);

  return {
    rows,
    stats: {
      thisMonth: rows.filter((row) => (row.invoiceDate ?? row.createdAt.slice(0, 10)).startsWith(thisMonth)).length,
      increases,
      averageIncreasePct: totalChanged ? Math.round((weightedChange / totalChanged) * 100) / 100 : null,
      awaitingReview: rows.filter((row) => row.status === "needs_review" || row.status === "failed").length,
    },
  };
}

export interface SupplierInvoiceProof {
  path: string;
  url: string;
  isPdf: boolean;
}

export interface SupplierOption {
  id: string;
  name: string;
  brn: string | null;
  vatNumber: string | null;
  address: string | null;
}

export interface ProductMatchOption {
  id: string;
  name: string;
  sku: string | null;
  barcode: string | null;
  unit: string;
  costPrice: number;
  sellingPrice: number;
  vatRate: number;
}

export interface SupplierInvoiceLineRow {
  id: string;
  lineNo: number;
  description: string;
  supplierSku: string | null;
  qty: number;
  unit: string | null;
  unitCost: number;
  lineTotalCents: number;
  productId: string | null;
  matchMethod: string | null;
  matchConfidence: number | null;
  previousCost: number | null;
  applyCost: boolean;
}

export interface SupplierInvoiceDetail {
  id: string;
  status: SupplierInvoiceStatus;
  documentType: string | null;
  supplierId: string | null;
  invoiceNumber: string | null;
  invoiceDate: string | null;
  currency: string;
  pricesIncludeVat: boolean;
  subtotalCents: number | null;
  vatCents: number | null;
  totalCents: number | null;
  rawExtraction: InvoiceExtraction | null;
  warnings: InvoiceReaderWarning[];
  error: string | null;
  engine: string | null;
  model: string | null;
  expenseId: string | null;
  confirmedAt: string | null;
  createdAt: string;
  lines: SupplierInvoiceLineRow[];
  proofs: SupplierInvoiceProof[];
  suppliers: SupplierOption[];
  products: ProductMatchOption[];
  targetMarginPct: number;
}

export async function getSupplierInvoiceDetail(id: string): Promise<SupplierInvoiceDetail | null> {
  const sb = await createClient();
  const [invoiceResult, suppliersResult, productsResult, settingsResult] = await Promise.all([
    sb
      .from("supplier_invoices")
      .select(
        "id, supplier_id, status, document_type, invoice_number, invoice_date, currency, prices_include_vat, subtotal, vat_amount, total, file_paths, raw_extraction, warnings, engine, model, error, expense_id, confirmed_at, created_at, lines:supplier_invoice_lines(id, line_no, raw_description, supplier_sku, qty, unit, unit_cost, line_total, product_id, match_method, match_confidence, previous_cost, apply_cost)",
      )
      .eq("id", id)
      .order("line_no", { referencedTable: "lines", ascending: true })
      .maybeSingle(),
    sb.from("suppliers").select("id, name, brn, vat_number, address").order("name"),
    fetchAllRows(
      () =>
        sb
          .from("products")
          .select(
            "id, name, sku, barcode, unit, cost_price, selling_price, vat_rate, price_includes_vat",
          )
          .eq("is_active", true),
      "id",
    ),
    sb
      .from("business_settings")
      .select("supplier_invoice_target_margin_pct, vat_rate")
      .maybeSingle(),
  ]);

  if (invoiceResult.error) throw new Error(invoiceResult.error.message);
  if (!invoiceResult.data) return null;
  if (suppliersResult.error) throw new Error(suppliersResult.error.message);
  if (settingsResult.error) throw new Error(settingsResult.error.message);

  const invoice = invoiceResult.data as any; // eslint-disable-line @typescript-eslint/no-explicit-any
  const defaultVat = Number(settingsResult.data?.vat_rate ?? 15);
  const products = productsResult.map((row: any): ProductMatchOption => { // eslint-disable-line @typescript-eslint/no-explicit-any
    const vat = row.vat_rate == null ? defaultVat : Number(row.vat_rate);
    const storedSelling = Number(row.selling_price);
    return {
      id: row.id,
      name: row.name,
      sku: row.sku ?? null,
      barcode: row.barcode ?? null,
      unit: row.unit,
      costPrice: Number(row.cost_price),
      sellingPrice: row.price_includes_vat === true ? storedSelling / (1 + vat / 100) : storedSelling,
      vatRate: vat,
    };
  });

  const paths = Array.isArray(invoice.file_paths) ? (invoice.file_paths as string[]) : [];
  const signed = paths.length
    ? await sb.storage.from("supplier-invoices").createSignedUrls(paths, 3600)
    : { data: [], error: null };
  if (signed.error) throw new Error(signed.error.message);
  const byPath = new Map((signed.data ?? []).map((item) => [item.path, item.signedUrl]));

  const parsedExtraction = invoiceExtractionSchema.safeParse(invoice.raw_extraction);
  return {
    id: invoice.id,
    status: invoice.status as SupplierInvoiceStatus,
    documentType: invoice.document_type ?? null,
    supplierId: invoice.supplier_id ?? null,
    invoiceNumber: invoice.invoice_number ?? null,
    invoiceDate: invoice.invoice_date ?? null,
    currency: invoice.currency,
    pricesIncludeVat: invoice.prices_include_vat !== false,
    subtotalCents: invoice.subtotal == null ? null : rupeesToCents(Number(invoice.subtotal)),
    vatCents: invoice.vat_amount == null ? null : rupeesToCents(Number(invoice.vat_amount)),
    totalCents: invoice.total == null ? null : rupeesToCents(Number(invoice.total)),
    rawExtraction: parsedExtraction.success ? parsedExtraction.data : null,
    warnings: parseInvoiceWarnings(invoice.warnings),
    error: invoice.error ?? null,
    engine: invoice.engine ?? null,
    model: invoice.model ?? null,
    expenseId: invoice.expense_id ?? null,
    confirmedAt: invoice.confirmed_at ?? null,
    createdAt: invoice.created_at,
    lines: ((invoice.lines ?? []) as any[]).map((line: any): SupplierInvoiceLineRow => ({ // eslint-disable-line @typescript-eslint/no-explicit-any
      id: line.id,
      lineNo: line.line_no,
      description: line.raw_description,
      supplierSku: line.supplier_sku ?? null,
      qty: Number(line.qty),
      unit: line.unit ?? null,
      unitCost: Number(line.unit_cost),
      lineTotalCents: rupeesToCents(Number(line.line_total)),
      productId: line.product_id ?? null,
      matchMethod: line.match_method ?? null,
      matchConfidence: line.match_confidence == null ? null : Number(line.match_confidence),
      previousCost:
        line.previous_cost == null
          ? products.find((product) => product.id === line.product_id)?.costPrice ?? null
          : Number(line.previous_cost),
      applyCost: line.apply_cost === true,
    })),
    proofs: paths.map((path) => ({
      path,
      url: byPath.get(path) ?? "",
      isPdf: path.toLowerCase().endsWith(".pdf"),
    })).filter((proof) => proof.url),
    suppliers: ((suppliersResult.data ?? []) as any[]).map((supplier: any): SupplierOption => ({ // eslint-disable-line @typescript-eslint/no-explicit-any
      id: supplier.id,
      name: supplier.name,
      brn: supplier.brn ?? null,
      vatNumber: supplier.vat_number ?? null,
      address: supplier.address ?? null,
    })),
    products,
    targetMarginPct: Number(settingsResult.data?.supplier_invoice_target_margin_pct ?? 30),
  };
}

export interface ProductCostHistoryRow {
  id: string;
  oldCost: number;
  newCost: number;
  sourceType: "supplier_invoice" | "purchase_order" | "manual";
  sourceId: string | null;
  supplierId: string | null;
  supplierName: string | null;
  changedAt: string;
  changedBy: string | null;
  invoiceNumber: string | null;
  proofUrl: string | null;
}

export async function getProductCostHistory(productId: string): Promise<ProductCostHistoryRow[]> {
  const sb = await createClient();
  const { data, error } = await sb
    .from("product_cost_history")
    .select(
      "id, old_cost, new_cost, source_type, source_id, supplier_id, changed_at, suppliers(name), actor:app_users!product_cost_history_changed_by_fkey(display_name)",
    )
    .eq("product_id", productId)
    .order("changed_at", { ascending: false })
    .limit(30);
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as any[]; // eslint-disable-line @typescript-eslint/no-explicit-any
  const invoiceIds = [
    ...new Set(
      rows
        .filter((row) => row.source_type === "supplier_invoice")
        .map((row) => row.source_id)
        .filter(Boolean),
    ),
  ] as string[];
  const invoiceResult = invoiceIds.length
    ? await sb
        .from("supplier_invoices")
        .select("id, invoice_number, file_paths")
        .in("id", invoiceIds)
    : { data: [], error: null };
  if (invoiceResult.error) throw new Error(invoiceResult.error.message);
  const invoices = invoiceResult.data ?? [];
  const proofPaths = invoices.flatMap((invoice: any) => // eslint-disable-line @typescript-eslint/no-explicit-any
    Array.isArray(invoice.file_paths) && invoice.file_paths[0] ? [invoice.file_paths[0] as string] : [],
  );
  const signed = proofPaths.length
    ? await sb.storage.from("supplier-invoices").createSignedUrls(proofPaths, 3600)
    : { data: [], error: null };
  if (signed.error) throw new Error(signed.error.message);
  const signedByPath = new Map((signed.data ?? []).map((item) => [item.path, item.signedUrl]));
  const byInvoice = new Map(
    invoices.map((invoice: any) => [ // eslint-disable-line @typescript-eslint/no-explicit-any
      invoice.id,
      {
        number: invoice.invoice_number ?? null,
        proof: Array.isArray(invoice.file_paths) ? signedByPath.get(invoice.file_paths[0]) ?? null : null,
      },
    ]),
  );
  return rows.map((row): ProductCostHistoryRow => {
    const invoice = row.source_type === "supplier_invoice" ? byInvoice.get(row.source_id) : undefined;
    return {
      id: row.id,
      oldCost: Number(row.old_cost),
      newCost: Number(row.new_cost),
      sourceType: row.source_type,
      sourceId: row.source_id ?? null,
      supplierId: row.supplier_id ?? null,
      supplierName: row.suppliers?.name ?? null,
      changedAt: row.changed_at,
      changedBy: row.actor?.display_name ?? null,
      invoiceNumber: invoice?.number ?? null,
      proofUrl: invoice?.proof ?? null,
    };
  });
}
