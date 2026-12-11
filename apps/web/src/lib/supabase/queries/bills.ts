import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/paginate";
import { rupeesToCents } from "@/lib/money";
import { muToday } from "@/lib/mu-date";
import { agedPayables, supplierStatement, type AgedPayables, type DueBill, type StatementRow } from "@/lib/purchasing/aging";

/* eslint-disable @typescript-eslint/no-explicit-any */

const NO_SUPPLIER = "No supplier (typed in)";

async function billLinks(sb: Awaited<ReturnType<typeof createClient>>, expenseIds: string[]): Promise<Map<string, string>> {
  const links = new Map<string, string>();
  for (let i = 0; i < expenseIds.length; i += 100) {
    const { data, error } = await sb.from("supplier_invoices").select("id, expense_id").in("expense_id", expenseIds.slice(i, i + 100));
    if (error) throw new Error(error.message);
    for (const row of data ?? []) if (row.expense_id) links.set(row.expense_id as string, row.id as string);
  }
  return links;
}

/** Every unpaid expense (due bills and negative credit notes), as bills. */
export async function getDueBills(): Promise<DueBill[]> {
  const sb = await createClient();
  const rows = await fetchAllRows<any>(() =>
    sb.from("expenses").select("id, category, description, amount, vat_amount, expense_date, supplier_id, suppliers(name)").eq("status", "due"),
  );
  const links = await billLinks(sb, rows.map((r) => r.id as string));
  return rows.map((r) => ({
    id: r.id,
    supplierId: r.supplier_id ?? null,
    supplierName: r.suppliers?.name ?? NO_SUPPLIER,
    date: r.expense_date,
    description: r.description || r.category,
    totalCents: rupeesToCents(Number(r.amount)) + rupeesToCents(Number(r.vat_amount)),
    supplierInvoiceId: links.get(r.id) ?? null,
  }));
}

export async function getBillsDesk(): Promise<{ aged: AgedPayables; today: string }> {
  const today = muToday();
  return { aged: agedPayables(await getDueBills(), today), today };
}

export interface SupplierStatementData {
  supplier: { id: string; name: string; email: string | null; phone: string | null; vatNumber: string | null };
  rows: (StatementRow & { supplierInvoiceId: string | null })[];
  owedCents: number;
  paidCents: number;
  billedCents: number;
  today: string;
}

export async function getSupplierStatement(supplierId: string): Promise<SupplierStatementData | null> {
  const sb = await createClient();
  const { data: supplier, error } = await sb.from("suppliers").select("id, name, email, phone, vat_number").eq("id", supplierId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!supplier) return null;
  const rows = await fetchAllRows<any>(() =>
    sb.from("expenses").select("id, category, description, amount, vat_amount, status, expense_date, paid_at").eq("supplier_id", supplierId),
  );
  const links = await billLinks(sb, rows.map((r) => r.id as string));
  const statement = supplierStatement(
    rows.map((r) => ({
      id: r.id,
      date: r.expense_date,
      description: r.description || r.category,
      billedCents: rupeesToCents(Number(r.amount)) + rupeesToCents(Number(r.vat_amount)),
      paid: r.status === "paid",
      paidAt: r.paid_at ?? null,
    })),
  );
  return {
    supplier: { id: supplier.id, name: supplier.name, email: supplier.email ?? null, phone: supplier.phone ?? null, vatNumber: supplier.vat_number ?? null },
    rows: statement.rows.map((r) => ({ ...r, supplierInvoiceId: links.get(r.id) ?? null })),
    owedCents: statement.owedCents,
    paidCents: statement.paidCents,
    billedCents: statement.billedCents,
    today: muToday(),
  };
}
