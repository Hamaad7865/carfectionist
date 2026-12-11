import { formatMUR } from "@/lib/money";
import type { ExpenseGroup, GroupRow, PnlResult } from "@/lib/pnl/model";
import { cn } from "@/lib/utils";
import { pctLabel } from "./format";

function Bars({ title, hint, rows, empty }: { title: string; hint?: string; rows: GroupRow[]; empty?: string }) {
  const max = Math.max(1, ...rows.map((r) => Math.abs(r.grossCents)));
  return (
    <section className="pnl-rise rounded-2xl border border-line bg-card shadow-[0_1px_2px_rgba(16,24,40,0.04)] px-6 pb-6 pt-5">
      <h3 className="text-[17px] font-semibold text-ink">{title}</h3>
      {hint && <p className="mt-1 text-[12.5px] text-muted">{hint}</p>}
      {rows.length === 0 ? (
        <p className="mt-4 text-[13px] text-muted">{empty ?? "Nothing to show this month."}</p>
      ) : (
        <ul className="mt-4 flex flex-col gap-3.5">
          {rows.map((row) => (
            <li key={row.key}>
              <div className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 truncate text-[13.5px] font-semibold text-body">{row.label}</span>
                <span className="num shrink-0 text-[13.5px] font-extrabold text-ink">{formatMUR(row.grossCents)}</span>
              </div>
              <div className="mt-1.5 h-[7px] overflow-hidden rounded bg-band" aria-hidden>
                <div className={cn("h-full rounded", row.grossCents < 0 ? "bg-rose" : "bg-brand")} style={{ width: `${Math.max(2, (Math.abs(row.grossCents) / max) * 100)}%` }} />
              </div>
              <p className="num mt-1 text-[11.5px] text-muted">
                Sales {formatMUR(row.revenueCents)} · cost {formatMUR(row.costCents)} · {pctLabel(row.marginPct)} margin
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function ExpenseTable({ title, rows }: { title: string; rows: ExpenseGroup[] }) {
  const total = rows.reduce((s, r) => s + r.totalCents, 0);
  return (
    <section className="pnl-rise rounded-2xl border border-line bg-card shadow-[0_1px_2px_rgba(16,24,40,0.04)] overflow-hidden pt-5">
      <h3 className="px-6 text-[17px] font-semibold text-ink">{title}</h3>
      {rows.length === 0 ? (
        <p className="px-6 pb-5 pt-3 text-[13px] text-muted">No bills this month.</p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[420px] text-left text-[13px]">
            <thead>
              <tr className="border-y border-line bg-sub text-[11px] font-extrabold uppercase tracking-[0.08em] text-th">
                <th scope="col" className="px-5 py-2.5 sm:px-6">Name</th>
                <th scope="col" className="px-3 py-2.5 text-right">Paid</th>
                <th scope="col" className="px-3 py-2.5 text-right">Still to pay</th>
                <th scope="col" className="px-5 py-2.5 text-right sm:px-6">Total</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.key} className="border-b border-line last:border-b-0">
                  <th scope="row" className="max-w-[220px] truncate px-5 py-3 font-semibold text-body sm:px-6">{row.label}</th>
                  <td className="num px-3 py-3 text-right text-body">{formatMUR(row.paidCents)}</td>
                  <td className="num px-3 py-3 text-right text-warn-ink">{formatMUR(row.dueCents)}</td>
                  <td className="num px-5 py-3 text-right font-extrabold text-ink sm:px-6">{formatMUR(row.totalCents)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-line-2 bg-sub">
                <th scope="row" className="px-5 py-3 text-left font-extrabold text-ink sm:px-6">All</th>
                <td className="num px-3 py-3 text-right font-bold">{formatMUR(rows.reduce((s, r) => s + r.paidCents, 0))}</td>
                <td className="num px-3 py-3 text-right font-bold">{formatMUR(rows.reduce((s, r) => s + r.dueCents, 0))}</td>
                <td className="num px-5 py-3 text-right font-extrabold text-ink sm:px-6">{formatMUR(total)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </section>
  );
}

export function BreakdownsTab({ result }: { result: PnlResult }) {
  const c = result.cuts;
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 lg:grid-cols-2">
        <Bars title="Products and services" hint="Gross profit: sales minus what the goods cost." rows={c.byKind} />
        {c.byCompany ? (
          <Bars
            title="By company"
            hint="Sales, cost of goods and gross profit only. Bills are not split by company yet, so net profit stays on the Overview."
            rows={c.byCompany}
          />
        ) : (
          <Bars title="By staff member" hint="Who issued the invoices." rows={c.byStaff} />
        )}
        <Bars title="By category" hint="Products with a known cost." rows={c.byCategory} />
        <Bars title="By brand" hint="Products with a known cost." rows={c.byBrand} />
        <Bars title="Top 10 customers" hint="Biggest gross profit first." rows={c.byCustomer} />
        {c.byCompany && <Bars title="By staff member" hint="Who issued the invoices." rows={c.byStaff} />}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <ExpenseTable title="Bills by category" rows={c.expensesByCategory} />
        <ExpenseTable title="Bills by supplier" rows={c.expensesBySupplier} />
      </div>
    </div>
  );
}
