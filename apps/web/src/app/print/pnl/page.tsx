import { requireModule, requireRole } from "@/lib/auth/session";
import { formatMUR } from "@/lib/money";
import { monthLabel } from "@/lib/pnl/period";
import { getPnlMonth } from "@/lib/supabase/queries/pnl";
import { StatementToolbar } from "../statement/[customerId]/StatementToolbar";

// Print / save-as-PDF view of one month's profit & loss. Plain server-rendered paper, outside the
// app shell, like the statement and Z-report views. Owner, manager and accountant only.
export default async function PrintPnlPage({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  await requireRole("owner", "manager", "accountant");
  await requireModule("/reports"); // the owner can switch Reports off for one person
  const sp = await searchParams;
  const { month, result: r, targetMarginPct } = await getPnlMonth(sp.m);
  // top earners, plus EVERY loss-maker and every product with no cost on record (never cut those)
  const shownProducts = r.products.filter((p, i) => i < 30 || p.flags.includes("negative") || p.flags.includes("no_cost"));
  const pctText = (v: number | null) => (v == null ? "-" : `${v.toFixed(1)}%`);
  const cell: React.CSSProperties = { padding: "7px 8px", borderBottom: "1px solid #e3e8ee", fontSize: 12 };
  const num: React.CSSProperties = { ...cell, textAlign: "right", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" };
  const head: React.CSSProperties = { ...cell, fontWeight: 700, background: "#f3f6f9", fontSize: 11, textTransform: "uppercase", letterSpacing: ".06em" };

  return (
    <div className="print-screen paper" style={{ background: "#e9edf0", minHeight: "100vh", padding: 16 }}>
      <style>{`@media print { .print-screen { background:#fff !important; padding:0 !important; } .print-toolbar { display:none !important; } @page { size: A4; margin: 14mm; } }`}</style>
      <StatementToolbar />
      <div style={{ background: "#fff", maxWidth: "210mm", margin: "0 auto", padding: "14mm", color: "#172130", fontFamily: "system-ui, sans-serif" }}>
        <h1 style={{ fontSize: 22, margin: 0 }}>Profit &amp; loss · {monthLabel(month)}</h1>
        <p style={{ margin: "4px 0 16px", fontSize: 12, color: "#68737f" }}>
          Sales without VAT on the day invoiced, cost of goods as recorded when sold, bills on the bill date. Stock bought on supplier bills is not charged again as a bill.
        </p>

        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <tbody>
            {[
              ["Sales (no VAT, after credit notes)", formatMUR(r.revenueCents), `${r.invoiceCount} invoices, ${r.creditNoteCount} credit notes`],
              ["Cost of goods", formatMUR(-r.cogsCents), ""],
              ["Gross profit", formatMUR(r.grossCents), `${pctText(r.grossMarginPct)} margin`],
              ["Bills of the month", formatMUR(-r.expensesCents), r.stockBoughtCents ? `${formatMUR(r.stockBoughtCents)} of stock left out` : ""],
              ["Net profit", formatMUR(r.netCents), `${pctText(r.netMarginPct)} margin`],
            ].map(([a, b, c], i) => (
              <tr key={a} style={{ fontWeight: i === 2 || i === 4 ? 800 : 500 }}>
                <td style={cell}>{a}</td>
                <td style={num}>{b}</td>
                <td style={{ ...cell, color: "#68737f" }}>{c}</td>
              </tr>
            ))}
          </tbody>
        </table>

        {(r.unknownCostLines > 0 || r.unbilledJobMaterialsCents !== 0) && (
          <p style={{ fontSize: 12, marginTop: 10 }}>
            {r.unknownCostLines > 0 && <>Sales of {formatMUR(r.unknownCostRevenueCents)} on {r.unknownCostLines} lines have no cost on record. </>}
            {r.unbilledJobMaterialsCents !== 0 && <>{formatMUR(r.unbilledJobMaterialsCents)} of materials went into jobs with no invoice yet and is not counted.</>}
          </p>
        )}

        <h2 style={{ fontSize: 15, margin: "20px 0 6px" }}>Profit per product</h2>
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr><th style={{ ...head, textAlign: "left" }}>Product</th><th style={{ ...head, textAlign: "right" }}>Units</th><th style={{ ...head, textAlign: "right" }}>Sales</th><th style={{ ...head, textAlign: "right" }}>Cost</th><th style={{ ...head, textAlign: "right" }}>Profit</th><th style={{ ...head, textAlign: "right" }}>Margin</th></tr>
          </thead>
          <tbody>
            {shownProducts.map((p) => (
              <tr key={p.key}>
                <td style={cell}>{p.name}{p.flags.includes("no_cost") ? " (no cost on record)" : ""}{p.flags.includes("negative") ? " (loss)" : ""}</td>
                <td style={num}>{p.units}</td>
                <td style={num}>{formatMUR(p.revenueCents)}</td>
                <td style={num}>{p.costCents == null ? "-" : formatMUR(p.costCents)}</td>
                <td style={num}>{p.profitCents == null ? "-" : formatMUR(p.profitCents)}</td>
                <td style={{ ...num, color: p.marginPct != null && p.marginPct < targetMarginPct ? "#8a5a00" : undefined }}>{pctText(p.marginPct)}</td>
              </tr>
            ))}
            {r.discountAdjustmentCents !== 0 && (
              <tr><td style={cell}>Discounts on whole invoices, and rounding</td><td style={num} /><td style={num}>{formatMUR(r.discountAdjustmentCents)}</td><td style={num} /><td style={num} /><td style={num} /></tr>
            )}
          </tbody>
        </table>
        {r.products.length > shownProducts.length && <p style={{ fontSize: 11, color: "#68737f" }}>{r.products.length - shownProducts.length} small profitable products are left out. Every loss and every product with no cost on record is printed. The CSV export has them all.</p>}

        <h2 style={{ fontSize: 15, margin: "20px 0 6px" }}>Bills by category</h2>
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead><tr><th style={{ ...head, textAlign: "left" }}>Category</th><th style={{ ...head, textAlign: "right" }}>Paid</th><th style={{ ...head, textAlign: "right" }}>Still to pay</th><th style={{ ...head, textAlign: "right" }}>Total</th></tr></thead>
          <tbody>
            {r.cuts.expensesByCategory.map((g) => (
              <tr key={g.key}><td style={cell}>{g.label}</td><td style={num}>{formatMUR(g.paidCents)}</td><td style={num}>{formatMUR(g.dueCents)}</td><td style={num}>{formatMUR(g.totalCents)}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
