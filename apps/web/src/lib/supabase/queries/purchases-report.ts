import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/paginate";
import { rupeesToCents } from "@/lib/money";
import { muToday } from "@/lib/mu-date";
import { isMonth, clampMonth, monthRange } from "@/lib/pnl/period";
import { purchasesReport, type Company, type PurchaseExpense, type PurchaseLine, type PurchasesReport } from "@/lib/purchasing/purchases-report";

/* eslint-disable @typescript-eslint/no-explicit-any */

export interface PurchasesMonth {
  month: string;
  currentMonth: string;
  from: string;
  to: string;
  report: PurchasesReport;
  /** False until migration 20261211000040 has run: bills cannot be tagged to a company yet. */
  companyTagReady: boolean;
  companies: Company[];
}

export async function getPurchasesMonth(requested: string | undefined): Promise<PurchasesMonth> {
  const sb = await createClient();
  const currentMonth = muToday().slice(0, 7);
  const month = isMonth(requested) ? clampMonth(requested, currentMonth) : currentMonth;
  const { from, to } = monthRange(month);

  const [entities, supplierCols] = await Promise.all([
    // inactive companies too: a bill tagged to a company that was switched off must still land under its name
    sb.from("legal_entities").select("id, legal_name, trading_name, vat_registered, is_active"),
    // the company column only exists after migration 20261211000040: fall back to untagged without it
    fetchAllRows<any>(() => sb.from("expenses").select("id, expense_date, supplier_id, amount, vat_amount, legal_entity_id, suppliers(name)").gte("expense_date", from).lte("expense_date", to)).then(
      (rows) => ({ rows, ready: true }),
      async () => ({
        rows: await fetchAllRows<any>(() => sb.from("expenses").select("id, expense_date, supplier_id, amount, vat_amount, suppliers(name)").gte("expense_date", from).lte("expense_date", to)),
        ready: false,
      }),
    ),
  ]);
  if (entities.error) throw new Error(entities.error.message);
  const companies: Company[] = (entities.data ?? []).map((c: any) => ({ id: c.id, name: c.trading_name || c.legal_name, vatRegistered: c.vat_registered === true }));

  const expenses: PurchaseExpense[] = supplierCols.rows.map((e) => ({
    id: e.id,
    date: e.expense_date,
    supplierId: e.supplier_id ?? null,
    supplierName: e.suppliers?.name ?? "Unnamed supplier",
    companyId: e.legal_entity_id ?? null,
    netCents: rupeesToCents(Number(e.amount)),
    vatCents: rupeesToCents(Number(e.vat_amount)),
  }));

  // product categories of confirmed bill lines in the month (credit notes count negative)
  const bills = await fetchAllRows<any>(() =>
    sb.from("supplier_invoices").select("id, document_type, lines:supplier_invoice_lines(line_total, products(category))").eq("status", "confirmed").gte("invoice_date", from).lte("invoice_date", to),
  );
  const lines: PurchaseLine[] = bills.flatMap((b) =>
    (b.lines ?? []).map((l: any) => ({
      category: l.products?.category?.trim() || "Uncategorised",
      netCents: (b.document_type === "credit_note" ? -1 : 1) * rupeesToCents(Number(l.line_total)),
    })),
  );

  return { month, currentMonth, from, to, report: purchasesReport(from, to, expenses, lines, companies), companyTagReady: supplierCols.ready, companies };
}
