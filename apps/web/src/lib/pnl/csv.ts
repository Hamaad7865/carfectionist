import type { PnlResult } from "./model";

const rs = (cents: number) => (cents / 100).toFixed(2);
const pct = (v: number | null) => (v == null ? "" : v.toFixed(2));

/** Summary rows for the CSV export: the same figures as the Overview, plus the notes that explain them. */
export function pnlSummaryRows(month: string, r: PnlResult): (string | number)[][] {
  return [
    ["Profit and loss", month],
    ["Line", "Amount (Rs)", "Note"],
    ["Sales (ex-VAT, after credit notes)", rs(r.revenueCents), `${r.invoiceCount} invoices, ${r.creditNoteCount} credit notes`],
    ["Cost of goods (cost frozen at the sale)", rs(r.cogsCents), ""],
    ["Gross profit", rs(r.grossCents), `${pct(r.grossMarginPct)}% margin`],
    ["Bills of the month", rs(r.expensesCents), "supplier bills for stock are left out"],
    ["Net profit", rs(r.netCents), `${pct(r.netMarginPct)}% margin`],
    [],
    ["Stock bought on supplier bills (not in bills above)", rs(r.stockBoughtCents), ""],
    ["Sales with no cost on record", rs(r.unknownCostRevenueCents), `${r.unknownCostLines} lines`],
    ["Job materials on jobs with no invoice (not counted)", rs(r.unbilledJobMaterialsCents), ""],
    ["Discounts on whole invoices and rounding", rs(r.discountAdjustmentCents), ""],
    [],
    ["Bills by category", "Paid (Rs)", "Still to pay (Rs)", "Total (Rs)"],
    ...r.cuts.expensesByCategory.map((g) => [g.label, rs(g.paidCents), rs(g.dueCents), rs(g.totalCents)]),
    [],
    ["Day", "Sales (Rs)", "Cost of goods (Rs)", "Bills (Rs)", "Profit (Rs)", "Running profit (Rs)"],
    ...r.daily.map((d) => [d.date, rs(d.revenueCents), rs(d.cogsCents), rs(d.expensesCents), rs(d.profitCents), rs(d.cumulativeCents)]),
  ];
}

export function pnlProductRows(r: PnlResult): (string | number)[][] {
  return [
    ["Product", "SKU", "Brand", "Category", "Units", "Sales (Rs)", "Cost (Rs)", "Profit (Rs)", "Margin %", "Share of profit %", "Flags"],
    ...r.products.map((p) => [
      p.name,
      p.sku ?? "",
      p.brand ?? "",
      p.category ?? "",
      p.units,
      rs(p.revenueCents),
      p.costCents == null ? "" : rs(p.costCents),
      p.profitCents == null ? "" : rs(p.profitCents),
      pct(p.marginPct),
      pct(p.profitShare),
      p.flags.join(" "),
    ]),
    ["Discounts on whole invoices and rounding", "", "", "", "", rs(r.discountAdjustmentCents), "", "", "", "", ""],
  ];
}
