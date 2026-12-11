import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/paginate";
import { muToday } from "@/lib/mu-date";
import { rupeesToCents } from "@/lib/money";
import { invoiceExtractionSchema } from "@/lib/invoice-reader/schema";
import type { InvoiceExtraction, InvoiceReaderWarning } from "@/lib/invoice-reader/types";
import {
  billKindOf,
  billedInMonth,
  marginAfter,
  priceChange,
  sellingPriceExVat,
  type BillKey,
  type BillKind,
} from "@/lib/invoice-reader/review-math";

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
  /** Lines whose cost rose by more than PRICE_SPIKE_PCT. */
  spikes: number;
  /** Matched lines whose margin would fall under the target after the new cost. */
  belowTarget: number;
  kind: BillKind;
  warningCount: number;
  createdAt: string;
  error: string | null;
  documentType: string | null;
}

export interface SupplierInvoiceStats {
  /** Confirmed bills dated this month, credit notes taken off. */
  billedThisMonthCents: number;
  billedThisMonthCount: number;
  /** Cost increases found on bills still waiting for review. */
  increases: number;
  averageIncreasePct: number | null;
  /** Lines on bills still waiting for review that would sit under the target margin. */
  marginAtRisk: number;
  awaitingReview: number;
  targetMarginPct: number;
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
      "id, supplier_id, invoice_number, invoice_date, status, total, created_at, warnings, error, document_type, suppliers(name), lines:supplier_invoice_lines(unit_cost, previous_cost, product_id, products(selling_price, price_includes_vat, vat_rate))",
    )
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) throw new Error(error.message);
  const { data: settings } = await sb
    .from("business_settings")
    .select("supplier_invoice_target_margin_pct, vat_rate")
    .maybeSingle();
  const targetMarginPct = Number(settings?.supplier_invoice_target_margin_pct ?? 30);
  const defaultVat = Number(settings?.vat_rate ?? 15);

  const rows = (data ?? []).map((row: any): SupplierInvoiceListRow => { // eslint-disable-line @typescript-eslint/no-explicit-any
    const lines = (row.lines ?? []) as Array<{
      unit_cost: string | number;
      previous_cost: string | number | null;
      product_id: string | null;
      products: { selling_price: string | number; price_includes_vat: boolean | null; vat_rate: string | number | null } | null;
    }>;
    const isCredit = billKindOf(row.document_type) === "credit_note";
    // A credit note's prices are what the returned goods cost, not a supplier price rise.
    const changes = (isCredit ? [] : lines).map((line) =>
      priceChange(line.previous_cost == null ? null : Number(line.previous_cost), Number(line.unit_cost)),
    );
    const increased = changes.filter((change) => change.direction === "increase" && change.pct != null);
    const belowTarget = (isCredit ? [] : lines).filter((line) => {
      if (!line.product_id || !line.products) return false;
      const vat = line.products.vat_rate == null ? defaultVat : Number(line.products.vat_rate);
      const selling = sellingPriceExVat(
        Number(line.products.selling_price),
        line.products.price_includes_vat === true,
        vat,
      );
      return marginAfter(selling, Number(line.unit_cost), targetMarginPct).belowTarget;
    }).length;
    return {
      id: String(row.id),
      supplierId: row.supplier_id ?? null,
      supplierName: row.suppliers?.name ?? null,
      invoiceNumber: row.invoice_number ?? null,
      invoiceDate: row.invoice_date ?? null,
      status: row.status as SupplierInvoiceStatus,
      totalCents: row.total == null ? null : rupeesToCents(Number(row.total)),
      lineCount: lines.length,
      increases: increased.length,
      averageIncreasePct: increased.length
        ? Math.round((increased.reduce((sum, change) => sum + (change.pct ?? 0), 0) / increased.length) * 100) / 100
        : null,
      spikes: increased.filter((change) => change.isSpike).length,
      belowTarget,
      kind: billKindOf(row.document_type),
      warningCount: parseInvoiceWarnings(row.warnings).length,
      createdAt: row.created_at,
      error: row.error ?? null,
      documentType: row.document_type ?? null,
    };
  });

  // Figures on the stat strip describe what is still to do (bills waiting for review),
  // plus what has been billed this month. They are real counts, never a 0.0% placeholder.
  const waiting = rows.filter((row) => row.status === "needs_review");
  const increases = waiting.reduce((sum, row) => sum + row.increases, 0);
  const weighted = waiting.reduce((sum, row) => sum + (row.averageIncreasePct ?? 0) * row.increases, 0);
  const billed = billedInMonth(
    rows.map((row) => ({
      kind: row.kind,
      status: row.status,
      invoiceDate: row.invoiceDate,
      createdAt: row.createdAt,
      totalCents: row.totalCents,
    })),
    muToday().slice(0, 7),
  );

  return {
    rows,
    stats: {
      billedThisMonthCents: billed.totalCents,
      billedThisMonthCount: billed.count,
      increases,
      averageIncreasePct: increases ? Math.round((weighted / increases) * 100) / 100 : null,
      marginAtRisk: waiting.reduce((sum, row) => sum + row.belowTarget, 0),
      awaitingReview: rows.filter((row) => row.status === "needs_review" || row.status === "failed").length,
      targetMarginPct,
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
  isStocked: boolean;
  /** The catalogue stores this product's SHELF (VAT-inclusive) price. */
  priceIncludesVat: boolean;
}

export interface StockLocationOption {
  id: string;
  name: string;
  isDefault: boolean;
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
  kind: BillKind;
  /** Other confirmed / in-review bills, for live duplicate detection while editing. */
  peers: BillKey[];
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
  /** The purchase order this bill is matched to (migration 20261211000020); null before it or when none. */
  purchaseOrderId: string | null;
  /** False until migration 20261211000020 has run: the purchase-order check is hidden then. */
  poColumnReady: boolean;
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
  locations: StockLocationOption[];
  /** Companies the bill can be billed to (only offered when the shop has more than one). */
  companies: { id: string; name: string; isDefault: boolean }[];
  /** The company this bill is tagged to; null before the tag column exists or when none. */
  legalEntityId: string | null;
  /** False until migration 20261211000040 has run: the company choice is hidden then. */
  companyColumnReady: boolean;
  /** Stock already moved for this bill: "in" received, "out" taken out (credit note). null = not yet. */
  stockMoved: "in" | "out" | null;
}

export async function getSupplierInvoiceDetail(id: string): Promise<SupplierInvoiceDetail | null> {
  const sb = await createClient();
  const [invoiceResult, suppliersResult, productsResult, settingsResult, peersResult] = await Promise.all([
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
            "id, name, sku, barcode, unit, cost_price, selling_price, vat_rate, price_includes_vat, is_stocked",
          )
          .eq("is_active", true),
      "id",
    ),
    sb
      .from("business_settings")
      .select("supplier_invoice_target_margin_pct, vat_rate")
      .maybeSingle(),
    sb
      .from("supplier_invoices")
      .select("id, status, document_type, supplier_id, invoice_number, invoice_date, total")
      .in("status", ["confirmed", "needs_review"])
      .neq("id", id)
      .order("created_at", { ascending: false })
      .limit(3000),
  ]);
  if (peersResult.error) throw new Error(peersResult.error.message);
  const [locationsResult, stockEvents] = await Promise.all([
    sb.from("stock_locations").select("id, name, is_default").order("name"),
    // Was this bill's stock moved? A received receipt order tied to it (in), or movements carrying its credit-note
    // note (out). Not the audit log: managers cannot read it.
    Promise.all([
      sb.from("purchase_orders").select("id").eq("supplier_invoice_id", id).eq("status", "received").limit(1),
      sb.from("stock_movements").select("id").like("note", `%[${id.slice(0, 8)}]`).limit(1),
    ]),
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
      isStocked: row.is_stocked === true,
      priceIncludesVat: row.price_includes_vat === true,
    };
  });

  const paths = Array.isArray(invoice.file_paths) ? (invoice.file_paths as string[]) : [];
  const signed = paths.length
    ? await sb.storage.from("supplier-invoices").createSignedUrls(paths, 3600)
    : { data: [], error: null };
  if (signed.error) throw new Error(signed.error.message);
  const byPath = new Map((signed.data ?? []).map((item) => [item.path, item.signedUrl]));

  // its own read: the column only exists once migration 20261211000020 has run
  const poRead = await sb.from("supplier_invoices").select("purchase_order_id").eq("id", id).maybeSingle();
  const companyRead = await sb.from("supplier_invoices").select("legal_entity_id").eq("id", id).maybeSingle();
  const companiesRead = await sb.from("legal_entities").select("id, legal_name, trading_name, is_default").eq("is_active", true).order("sort_order");
  const purchaseOrderId = poRead.error ? null : ((poRead.data as { purchase_order_id: string | null } | null)?.purchase_order_id ?? null);

  const parsedExtraction = invoiceExtractionSchema.safeParse(invoice.raw_extraction);
  return {
    id: invoice.id,
    status: invoice.status as SupplierInvoiceStatus,
    kind: billKindOf(invoice.document_type),
    peers: ((peersResult.data ?? []) as any[]).map((row: any): BillKey => ({ // eslint-disable-line @typescript-eslint/no-explicit-any
      id: row.id,
      kind: billKindOf(row.document_type),
      status: row.status,
      supplierId: row.supplier_id ?? null,
      invoiceNumber: row.invoice_number ?? null,
      invoiceDate: row.invoice_date ?? null,
      totalCents: row.total == null ? null : rupeesToCents(Number(row.total)),
    })),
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
    purchaseOrderId,
    poColumnReady: !poRead.error,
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
    companies: ((companiesRead.data ?? []) as any[]).map((c: any) => ({ id: c.id, name: c.trading_name || c.legal_name, isDefault: c.is_default === true })), // eslint-disable-line @typescript-eslint/no-explicit-any
    legalEntityId: companyRead.error ? null : ((companyRead.data as { legal_entity_id: string | null } | null)?.legal_entity_id ?? null),
    companyColumnReady: !companyRead.error,
    locations: ((locationsResult.data ?? []) as any[]).map((l: any): StockLocationOption => ({ id: l.id, name: l.name, isDefault: l.is_default === true })), // eslint-disable-line @typescript-eslint/no-explicit-any
    stockMoved: (stockEvents[0].data ?? []).length > 0 ? "in" : (stockEvents[1].data ?? []).length > 0 ? "out" : null,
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
