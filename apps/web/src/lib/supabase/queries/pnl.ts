import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/paginate";
import { rupeesToCents } from "@/lib/money";
import { muToday } from "@/lib/mu-date";
import {
  computePnl,
  delta,
  type PnlDoc,
  type PnlExpense,
  type PnlInput,
  type PnlMovement,
  type PnlProduct,
  type PnlResult,
} from "@/lib/pnl/model";
import { clampMonth, financialYearStart, isMonth, monthRange, shiftMonth } from "@/lib/pnl/period";

/* Everything here reads through the signed-in person's own session, so row-level security decides what
   they may see (owner, manager and accountant only). The arithmetic is lib/pnl/model.ts. */

type Sb = Awaited<ReturnType<typeof createClient>>;

const CHUNK = 100;
const chunks = <T,>(items: T[], size = CHUNK): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
};

/* eslint-disable @typescript-eslint/no-explicit-any */

async function inChunks<T>(ids: string[], read: (chunk: string[]) => Promise<T[]>): Promise<T[]> {
  const parts = await Promise.all(chunks([...new Set(ids)]).map(read));
  return parts.flat();
}

async function lookup(sb: Sb, table: string, column: string, ids: string[]): Promise<Record<string, string>> {
  const rows = await inChunks<any>(ids, async (chunk) => {
    const { data, error } = await sb.from(table).select(`id, ${column}`).in("id", chunk);
    if (error) throw new Error(error.message);
    return data ?? [];
  });
  return Object.fromEntries(rows.map((r) => [r.id as string, String(r[column] ?? "")]));
}

export async function loadPnlInput(sb: Sb, from: string, to: string): Promise<PnlInput> {
  const docRows = await fetchAllRows<any>(() =>
    sb
      .from("documents")
      .select("id, number, doc_type, issue_date, subtotal_excl, customer_id, job_id, legal_entity_id, issued_by")
      .in("doc_type", ["invoice", "credit_note"])
      .in("status", ["issued", "partly_paid", "paid"])
      .gte("issue_date", from)
      .lte("issue_date", to),
  );
  const docIds = docRows.map((d) => d.id as string);
  const jobIds = docRows.map((d) => d.job_id as string | null).filter((id): id is string => !!id);

  const [lineRows, saleMoves, jobMoves, expenseRows, entities, target] = await Promise.all([
    inChunks<any>(docIds, (chunk) =>
      fetchAllRows(() => sb.from("document_lines").select("id, document_id, product_id, title, qty, line_total_excl").in("document_id", chunk)),
    ),
    inChunks<any>(docIds, (chunk) =>
      fetchAllRows(() =>
        sb.from("stock_movements").select("id, product_id, qty, unit_cost, ref_type, ref_id, ref_line_id").in("ref_type", ["invoice", "credit_note"]).in("ref_id", chunk),
      ),
    ),
    inChunks<any>(jobIds, (chunk) =>
      fetchAllRows(() => sb.from("stock_movements").select("id, product_id, qty, unit_cost, ref_type, ref_id, ref_line_id").eq("ref_type", "job_card").in("ref_id", chunk)),
    ),
    fetchAllRows<any>(() => sb.from("expenses").select("id, category, supplier_id, amount, status, expense_date").gte("expense_date", from).lte("expense_date", to)),
    sb.from("legal_entities").select("id, legal_name, trading_name, is_active").eq("is_active", true),
    sb.from("business_settings").select("supplier_invoice_target_margin_pct").maybeSingle(),
  ]);
  if (entities.error) throw new Error(entities.error.message);

  // Stock bought on confirmed supplier bills: the stocked-product part of each bill's lines.
  const expenseIds = expenseRows.map((e) => e.id as string);
  const bills = await inChunks<any>(expenseIds, async (chunk) => {
    const { data, error } = await sb
      .from("supplier_invoices")
      .select("expense_id, document_type, lines:supplier_invoice_lines(line_total, product_id)")
      .in("expense_id", chunk);
    if (error) throw new Error(error.message);
    return data ?? [];
  });
  const billProductIds = bills.flatMap((b) => (b.lines ?? []).map((l: any) => l.product_id as string | null)).filter((id: string | null): id is string => !!id);

  const productIds = [
    ...lineRows.map((l) => l.product_id as string | null),
    ...saleMoves.map((m) => m.product_id as string | null),
    ...jobMoves.map((m) => m.product_id as string | null),
    ...billProductIds,
  ].filter((id): id is string => !!id);
  const productRows = await inChunks<any>(productIds, async (chunk) => {
    const { data, error } = await sb.from("products").select("id, name, sku, kind, is_stocked, category, brand").in("id", chunk);
    if (error) throw new Error(error.message);
    return data ?? [];
  });
  const stocked = new Set(productRows.filter((p) => p.is_stocked).map((p) => p.id as string));

  const stockByExpense = new Map<string, number>();
  for (const bill of bills) {
    if (!bill.expense_id) continue;
    const portion = (bill.lines ?? [])
      .filter((l: any) => l.product_id && stocked.has(l.product_id))
      .reduce((sum: number, l: any) => sum + rupeesToCents(Number(l.line_total)), 0);
    // a credit note's expense is negative, so its stock part is too
    stockByExpense.set(bill.expense_id, bill.document_type === "credit_note" ? -portion : portion);
  }

  const supplierIds = expenseRows.map((e) => e.supplier_id as string | null).filter((id): id is string => !!id);
  const customerIds = docRows.map((d) => d.customer_id as string | null).filter((id): id is string => !!id);
  const staffIds = docRows.map((d) => d.issued_by as string | null).filter((id): id is string => !!id);
  const [suppliers, customers, staff] = await Promise.all([
    lookup(sb, "suppliers", "name", supplierIds),
    lookup(sb, "customers", "name", customerIds),
    lookup(sb, "app_users", "display_name", staffIds),
  ]);

  const linesByDoc = new Map<string, PnlDoc["lines"]>();
  for (const l of lineRows) {
    const list = linesByDoc.get(l.document_id) ?? [];
    list.push({ id: l.id, productId: l.product_id ?? null, title: l.title ?? "", qty: Number(l.qty), netCents: rupeesToCents(Number(l.line_total_excl)) });
    linesByDoc.set(l.document_id, list);
  }

  const docs: PnlDoc[] = docRows.map((d) => ({
    id: d.id,
    number: d.number ?? null,
    kind: d.doc_type === "credit_note" ? "credit_note" : "invoice",
    issueDate: d.issue_date,
    subtotalCents: rupeesToCents(Number(d.subtotal_excl)),
    customerId: d.customer_id ?? null,
    jobId: d.job_id ?? null,
    companyId: d.legal_entity_id ?? null,
    staffId: d.issued_by ?? null,
    lines: linesByDoc.get(d.id) ?? [],
  }));

  const movements: PnlMovement[] = [...saleMoves, ...jobMoves].map((m) => ({
    productId: m.product_id,
    qty: Number(m.qty),
    unitCost: Number(m.unit_cost ?? 0),
    refType: m.ref_type,
    refId: m.ref_id,
    refLineId: m.ref_line_id ?? null,
  }));

  const products: PnlProduct[] = productRows.map((p) => ({
    id: p.id,
    name: p.name,
    sku: p.sku ?? null,
    kind: p.kind,
    isStocked: p.is_stocked === true,
    category: p.category ?? null,
    brand: p.brand ?? null,
  }));

  const expenses: PnlExpense[] = expenseRows.map((e) => ({
    id: e.id,
    category: e.category ?? "Other",
    supplierId: e.supplier_id ?? null,
    amountCents: rupeesToCents(Number(e.amount)),
    status: e.status === "paid" ? "paid" : "due",
    date: e.expense_date,
    stockPortionCents: stockByExpense.get(e.id) ?? 0,
  }));

  return {
    from,
    to,
    docs,
    movements,
    products,
    expenses,
    targetMarginPct: Number(target.data?.supplier_invoice_target_margin_pct ?? 30),
    names: {
      customers,
      staff,
      suppliers,
      companies: Object.fromEntries((entities.data ?? []).map((c: any) => [c.id, c.trading_name || c.legal_name])),
    },
  };
}

export interface PnlLeaks {
  /** Products whose supplier cost rose this month, with about how much extra the units sold this month cost. */
  supplierIncreases: { count: number; extraCostCents: number; top: { name: string; fromCost: number; toCost: number; unitsSold: number }[] };
  belowTarget: { count: number; shortfallCents: number };
  noCostRevenueCents: number;
}

export interface PnlPageData {
  month: string;
  currentMonth: string;
  from: string;
  to: string;
  result: PnlResult;
  previousMonth: { month: string; netCents: number; revenueCents: number; cogsCents: number; grossCents: number; expensesCents: number } | null;
  previousYear: { month: string; netCents: number; revenueCents: number; cogsCents: number; grossCents: number; expensesCents: number } | null;
  deltaVsLastMonth: ReturnType<typeof delta>;
  deltaVsLastYear: ReturnType<typeof delta>;
  /** Last month's day-by-day cumulative profit, for the overlay. */
  previousDaily: { day: number; cumulativeCents: number }[];
  /** The six months up to and including this one (oldest first): the little trend lines on the cards. */
  trend: { month: string; revenueCents: number; grossCents: number; expensesCents: number; netCents: number }[];
  leaks: PnlLeaks;
  targetMarginPct: number;
}

const totals = (r: PnlResult) => ({ revenueCents: r.revenueCents, cogsCents: r.cogsCents, grossCents: r.grossCents, expensesCents: r.expensesCents, netCents: r.netCents });

export function resolveMonth(raw: string | undefined): { month: string; currentMonth: string } {
  const currentMonth = muToday().slice(0, 7);
  return { month: isMonth(raw) ? clampMonth(raw, currentMonth) : currentMonth, currentMonth };
}

export async function getPnlPageData(requestedMonth: string | undefined): Promise<PnlPageData> {
  const sb = await createClient();
  const { month, currentMonth } = resolveMonth(requestedMonth);
  const range = monthRange(month);
  const prevMonth = shiftMonth(month, -1);
  const prevYear = shiftMonth(month, -12);
  // the four months before last month: one read, cut into months below (computePnl filters by date)
  const olderFrom = monthRange(shiftMonth(month, -5)).from;
  const olderTo = monthRange(shiftMonth(month, -2)).to;
  const [currentInput, prevInput, yearInput, olderInput] = await Promise.all([
    loadPnlInput(sb, range.from, range.to),
    loadPnlInput(sb, monthRange(prevMonth).from, monthRange(prevMonth).to),
    loadPnlInput(sb, monthRange(prevYear).from, monthRange(prevYear).to),
    loadPnlInput(sb, olderFrom, olderTo),
  ]);
  const result = computePnl(currentInput);
  const prev = computePnl(prevInput);
  const year = computePnl(yearInput);

  // supplier cost increases recorded this month (product_cost_history is insert-only)
  const history = await fetchAllRows<any>(() =>
    sb.from("product_cost_history").select("id, product_id, old_cost, new_cost, changed_at, products(name)").gte("changed_at", `${range.from}T00:00:00+04:00`).lte("changed_at", `${range.to}T23:59:59.999+04:00`),
  );
  const lastChange = new Map<string, any>();
  for (const h of [...history].sort((a, b) => String(a.changed_at).localeCompare(String(b.changed_at)))) {
    const first = lastChange.get(h.product_id);
    // keep the FIRST old cost and the LAST new cost of the month for each product
    lastChange.set(h.product_id, first ? { ...h, old_cost: first.old_cost } : h);
  }
  const unitsSold = new Map(result.products.filter((p) => p.productId).map((p) => [p.productId as string, p.units]));
  const increases = [...lastChange.values()]
    .filter((h) => Number(h.new_cost) > Number(h.old_cost))
    .map((h) => ({
      name: h.products?.name ?? "Product",
      fromCost: Number(h.old_cost),
      toCost: Number(h.new_cost),
      unitsSold: Math.max(0, unitsSold.get(h.product_id) ?? 0),
    }))
    .map((h) => ({ ...h, extraCostCents: Math.round((h.toCost - h.fromCost) * h.unitsSold * 100) }));

  const trend = [-5, -4, -3, -2].map((back) => {
    const m = shiftMonth(month, back);
    const r = computePnl({ ...olderInput, from: monthRange(m).from, to: monthRange(m).to });
    return { month: m, revenueCents: r.revenueCents, grossCents: r.grossCents, expensesCents: r.expensesCents, netCents: r.netCents };
  });
  for (const [m, r] of [[prevMonth, prev], [month, result]] as const) {
    trend.push({ month: m, revenueCents: r.revenueCents, grossCents: r.grossCents, expensesCents: r.expensesCents, netCents: r.netCents });
  }

  const previousDaily = prev.daily.map((d) => ({ day: Number(d.date.slice(8, 10)), cumulativeCents: d.cumulativeCents }));

  return {
    month,
    currentMonth,
    from: range.from,
    to: range.to,
    result,
    previousMonth: { month: prevMonth, ...totals(prev) },
    previousYear: { month: prevYear, ...totals(year) },
    deltaVsLastMonth: delta(result.netCents, prev.netCents),
    deltaVsLastYear: year.revenueCents === 0 && year.netCents === 0 && year.expensesCents === 0 ? null : delta(result.netCents, year.netCents),
    previousDaily,
    trend,
    leaks: {
      supplierIncreases: {
        count: increases.length,
        extraCostCents: increases.reduce((s, h) => s + h.extraCostCents, 0),
        top: increases.sort((a, b) => b.extraCostCents - a.extraCostCents).slice(0, 3).map(({ name, fromCost, toCost, unitsSold }) => ({ name, fromCost, toCost, unitsSold })),
      },
      belowTarget: result.lowMargin,
      noCostRevenueCents: result.unknownCostRevenueCents,
    },
    targetMarginPct: currentInput.targetMarginPct,
  };
}

/** Drill-down for one product: the invoices it sold on this month, and its supplier cost history. */
export interface ProductDrill {
  invoices: { id: string; number: string | null; date: string; qty: number; netCents: number; kind: "invoice" | "credit_note" }[];
  costHistory: { id: string; changedAt: string; oldCost: number; newCost: number; supplierName: string | null; billId: string | null; billNumber: string | null }[];
}

export async function getProductDrill(productId: string, from: string, to: string): Promise<ProductDrill> {
  const sb = await createClient();
  const lines = await fetchAllRows<any>(() =>
    sb
      .from("document_lines")
      .select("id, qty, line_total_excl, documents!inner(id, number, doc_type, status, issue_date)")
      .eq("product_id", productId)
      .in("documents.doc_type", ["invoice", "credit_note"])
      .in("documents.status", ["issued", "partly_paid", "paid"])
      .gte("documents.issue_date", from)
      .lte("documents.issue_date", to),
  );
  const { data: history, error } = await sb
    .from("product_cost_history")
    .select("id, old_cost, new_cost, changed_at, source_type, source_id, suppliers(name)")
    .eq("product_id", productId)
    .order("changed_at", { ascending: false })
    .limit(12);
  if (error) throw new Error(error.message);
  const billIds = (history ?? []).filter((h: any) => h.source_type === "supplier_invoice" && h.source_id).map((h: any) => h.source_id as string);
  const bills = billIds.length ? (await sb.from("supplier_invoices").select("id, invoice_number").in("id", billIds)).data ?? [] : [];
  const billNumber = new Map(bills.map((b: any) => [b.id, b.invoice_number as string | null]));
  return {
    invoices: lines
      .map((l) => ({
        id: l.documents.id as string,
        number: (l.documents.number as string | null) ?? null,
        date: l.documents.issue_date as string,
        qty: (l.documents.doc_type === "credit_note" ? -1 : 1) * Number(l.qty),
        netCents: (l.documents.doc_type === "credit_note" ? -1 : 1) * rupeesToCents(Number(l.line_total_excl)),
        kind: l.documents.doc_type === "credit_note" ? ("credit_note" as const) : ("invoice" as const),
      }))
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 40),
    costHistory: (history ?? []).map((h: any) => ({
      id: h.id,
      changedAt: h.changed_at,
      oldCost: Number(h.old_cost),
      newCost: Number(h.new_cost),
      supplierName: h.suppliers?.name ?? null,
      billId: h.source_type === "supplier_invoice" ? h.source_id ?? null : null,
      billNumber: h.source_type === "supplier_invoice" ? billNumber.get(h.source_id) ?? null : null,
    })),
  };
}

export function financialYearOfMonth(month: string): number {
  return financialYearStart(month);
}

/** Just one month's result (CSV and print), without the comparison months. */
export async function getPnlMonth(requestedMonth: string | undefined): Promise<{ month: string; from: string; to: string; result: PnlResult; targetMarginPct: number }> {
  const sb = await createClient();
  const { month } = resolveMonth(requestedMonth);
  const range = monthRange(month);
  const input = await loadPnlInput(sb, range.from, range.to);
  return { month, ...range, result: computePnl(input), targetMarginPct: input.targetMarginPct };
}
