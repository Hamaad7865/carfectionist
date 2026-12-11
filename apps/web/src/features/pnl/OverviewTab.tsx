import Link from "next/link";
import { AlertTriangle, ArrowDownRight, ArrowUpRight, Boxes, Minus, TrendingDown } from "lucide-react";
import { ProfitChart } from "@/components/easyui-style/profit-chart";
import { Waterfall } from "@/components/easyui-style/waterfall";
import { TONE_SOFT } from "@/components/easyui-style/tone";
import { formatMUR } from "@/lib/money";
import { daysInMonth, monthLabel } from "@/lib/pnl/period";
import type { PnlPageData } from "@/lib/supabase/queries/pnl";
import { cn } from "@/lib/utils";
import { pctLabel, signedMUR, signedPct } from "./format";

function Delta({ label, d, hasBase }: { label: string; d: PnlPageData["deltaVsLastMonth"]; hasBase: boolean }) {
  if (!d || !hasBase) {
    return (
      <p className="text-[12.5px] text-muted">
        <span className="font-semibold text-body">{label}:</span> nothing to compare with
      </p>
    );
  }
  const up = d.cents > 0;
  const flat = d.cents === 0;
  return (
    <p className="flex flex-wrap items-center gap-1.5 text-[12.5px] text-muted">
      <span className={cn("inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-bold", flat ? TONE_SOFT.neutral : up ? TONE_SOFT.good : TONE_SOFT.bad)}>
        {flat ? <Minus size={12} aria-hidden /> : up ? <ArrowUpRight size={12} aria-hidden /> : <ArrowDownRight size={12} aria-hidden />}
        <span className="num">{signedMUR(d.cents)}</span>
        {d.pct != null && <span className="num">({signedPct(d.pct)})</span>}
      </span>
      <span>{label}</span>
    </p>
  );
}

export function OverviewTab({ data }: { data: PnlPageData }) {
  const r = data.result;
  const days = daysInMonth(data.month);
  const monthName = monthLabel(data.month);
  const prevName = data.previousMonth ? monthLabel(data.previousMonth.month) : "last month";
  const noSales = r.revenueCents === 0 && r.expensesCents === 0 && r.invoiceCount === 0;
  const l = data.leaks;

  return (
    <div className="flex flex-col gap-6">
      {/* headline */}
      <section className="rounded-3xl border border-line bg-card p-5 sm:p-7" aria-labelledby="net-heading">
        <div className="flex flex-wrap items-start justify-between gap-6">
          <div>
            <h2 id="net-heading" className="text-[12px] font-extrabold uppercase tracking-[0.12em] text-muted">Net profit · {monthName}</h2>
            <p className={cn("num mt-2 font-display text-[38px] font-extrabold leading-none tracking-[-0.03em] sm:text-[46px]", r.netCents < 0 ? "text-bad-ink" : "text-ink")}>
              {formatMUR(r.netCents)}
            </p>
            <p className="mt-2 text-[13.5px] text-body">
              {r.netMarginPct == null ? "No sales this month, so there is no margin to show." : (
                <>That is <b className="num">{pctLabel(r.netMarginPct)}</b> of the {formatMUR(r.revenueCents)} sold.</>
              )}
            </p>
            <div className="mt-3 flex flex-col gap-1.5">
              <Delta label={`against ${prevName}`} d={data.deltaVsLastMonth} hasBase />
              <Delta label={`against ${monthLabel(data.previousYear?.month ?? data.month)}`} d={data.deltaVsLastYear} hasBase={data.deltaVsLastYear != null} />
            </div>
          </div>
          <dl className="grid min-w-[260px] flex-1 grid-cols-3 gap-3 sm:max-w-[520px]">
            {[
              ["Sales (no VAT)", formatMUR(r.revenueCents), `${r.invoiceCount} invoices${r.creditNoteCount ? `, ${r.creditNoteCount} credit notes` : ""}`],
              ["Gross profit", formatMUR(r.grossCents), `${pctLabel(r.grossMarginPct)} margin`],
              ["Bills of the month", formatMUR(r.expensesCents), r.stockBoughtCents ? `${formatMUR(r.stockBoughtCents)} stock left out` : "all counted"],
            ].map(([label, value, note]) => (
              <div key={label} className="rounded-2xl bg-sub p-3.5">
                <dt className="text-[11.5px] font-bold text-muted">{label}</dt>
                <dd className="num mt-1 text-[16px] font-extrabold text-ink">{value}</dd>
                <dd className="mt-0.5 text-[11.5px] text-muted">{note}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {r.revenueCents > 0 && r.unknownCostRevenueCents * 5 > r.revenueCents && (
        <div role="note" className={cn("flex items-start gap-3 rounded-2xl px-4 py-3.5 text-[13.5px] leading-6", TONE_SOFT.warn)}>
          <AlertTriangle size={18} aria-hidden className="mt-1 shrink-0" />
          <p>
            <b>The profit figures are too high.</b> {formatMUR(r.unknownCostRevenueCents)} of the sales ({pctLabel(Math.round((r.unknownCostRevenueCents / r.revenueCents) * 1000) / 10)}) have no cost on record, so they count as pure profit.
            Enter a cost price for those products (or scan the supplier bill) and the next sales will show their real margin.
          </p>
        </div>
      )}

      {/* leaks */}
      <section aria-label="Where profit is leaking" className="grid gap-3 md:grid-cols-3">
        <div className={cn("rounded-2xl p-4", l.supplierIncreases.count ? TONE_SOFT.warn : TONE_SOFT.neutral)}>
          <p className="flex items-center gap-2 text-[12px] font-extrabold uppercase tracking-[0.08em]"><TrendingDown size={14} aria-hidden /> Supplier increases</p>
          <p className="num mt-1.5 text-[18px] font-extrabold">
            {l.supplierIncreases.count === 0 ? "None this month" : `Costs about ${formatMUR(l.supplierIncreases.extraCostCents)} more`}
          </p>
          <p className="mt-1 text-[12.5px] leading-5">
            {l.supplierIncreases.count === 0
              ? "No product cost went up on a confirmed supplier bill."
              : `${l.supplierIncreases.count} ${l.supplierIncreases.count === 1 ? "product costs" : "products cost"} more to buy. ${l.supplierIncreases.top[0] ? `Biggest: ${l.supplierIncreases.top[0].name} (${formatMUR(Math.round(l.supplierIncreases.top[0].fromCost * 100))} to ${formatMUR(Math.round(l.supplierIncreases.top[0].toCost * 100))}).` : ""}`}
          </p>
          <Link href="/purchases/invoices" className="mt-2 inline-flex min-h-9 items-center text-[12.5px] font-bold underline-offset-2 hover:underline">See the supplier bills</Link>
        </div>
        <div className={cn("rounded-2xl p-4", l.belowTarget.count ? TONE_SOFT.bad : TONE_SOFT.neutral)}>
          <p className="flex items-center gap-2 text-[12px] font-extrabold uppercase tracking-[0.08em]"><AlertTriangle size={14} aria-hidden /> Sold under target</p>
          <p className="num mt-1.5 text-[18px] font-extrabold">{l.belowTarget.count === 0 ? "None this month" : `${l.belowTarget.count} ${l.belowTarget.count === 1 ? "sale line" : "sale lines"}`}</p>
          <p className="mt-1 text-[12.5px] leading-5">
            {l.belowTarget.count === 0
              ? `Every line with a known cost kept the ${data.targetMarginPct.toFixed(0)}% target margin.`
              : `Under the ${data.targetMarginPct.toFixed(0)}% target margin: about ${formatMUR(l.belowTarget.shortfallCents)} less profit than the target.`}
          </p>
          <Link href={`/reports/profit-and-loss?m=${data.month}&tab=products`} className="mt-2 inline-flex min-h-9 items-center text-[12.5px] font-bold underline-offset-2 hover:underline">See which products</Link>
        </div>
        <div className={cn("rounded-2xl p-4", l.noCostRevenueCents ? TONE_SOFT.info : TONE_SOFT.neutral)}>
          <p className="flex items-center gap-2 text-[12px] font-extrabold uppercase tracking-[0.08em]"><Boxes size={14} aria-hidden /> No cost on record</p>
          <p className="num mt-1.5 text-[18px] font-extrabold">{formatMUR(l.noCostRevenueCents)}</p>
          <p className="mt-1 text-[12.5px] leading-5">
            {l.noCostRevenueCents === 0
              ? "Every sale has a cost behind it."
              : `Sold on ${r.unknownCostLines} ${r.unknownCostLines === 1 ? "line" : "lines"} with no cost to compare (typed-in lines, or products that are not stocked). Counted as sales, not guessed as profit.`}
          </p>
        </div>
      </section>

      {noSales ? (
        <div className="rounded-3xl border border-dashed border-line-2 bg-card px-6 py-14 text-center">
          <p className="text-[15px] font-bold text-ink">Nothing was invoiced or billed in {monthName}.</p>
          <p className="mx-auto mt-1 max-w-md text-[13px] text-muted">Pick another month above. Invoices count on the day they were issued, bills on the bill date.</p>
        </div>
      ) : (
        <>
          <section className="rounded-3xl border border-line bg-card p-5 sm:p-6" aria-labelledby="wf-heading">
            <h2 id="wf-heading" className="font-display text-[19px] font-bold text-ink">From sales to profit</h2>
            <p className="mt-1 text-[13px] text-muted">Each bar adds or takes away from the one before it.</p>
            <Waterfall
              className="mt-3"
              steps={[
                { label: "Sales", cents: r.revenueCents, kind: "total" },
                { label: "Cost of goods", cents: -r.cogsCents, kind: "delta" },
                { label: "Gross profit", cents: r.grossCents, kind: "total", note: `${pctLabel(r.grossMarginPct)} margin` },
                { label: "Bills", cents: -r.expensesCents, kind: "delta" },
                { label: "Net profit", cents: r.netCents, kind: "total", note: `${pctLabel(r.netMarginPct)} margin` },
              ]}
            />
          </section>

          <section className="rounded-3xl border border-line bg-card p-5 sm:p-6" aria-labelledby="day-heading">
            <h2 id="day-heading" className="font-display text-[19px] font-bold text-ink">Profit building up through the month</h2>
            <p className="mt-1 text-[13px] text-muted">Each day&apos;s gross profit minus that day&apos;s bills, added up. Dashed is {prevName}.</p>
            <ProfitChart
              className="mt-3"
              days={days}
              current={r.daily.map((d) => ({ day: Number(d.date.slice(8, 10)), profitCents: d.profitCents, cumulativeCents: d.cumulativeCents }))}
              previous={data.previousDaily}
            />
            <details className="mt-3 text-[13px]">
              <summary className="min-h-10 cursor-pointer font-bold text-link">Show the daily figures as a table</summary>
              <div className="mt-2 max-h-72 overflow-auto rounded-xl border border-line">
                <table className="w-full text-left">
                  <thead>
                    <tr className="bg-sub text-[11px] font-extrabold uppercase tracking-[0.08em] text-th">
                      <th scope="col" className="px-3 py-2">Day</th>
                      <th scope="col" className="px-3 py-2 text-right">Sales</th>
                      <th scope="col" className="px-3 py-2 text-right">Cost of goods</th>
                      <th scope="col" className="px-3 py-2 text-right">Bills</th>
                      <th scope="col" className="px-3 py-2 text-right">Profit</th>
                      <th scope="col" className="px-3 py-2 text-right">Running total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.daily.map((d) => (
                      <tr key={d.date} className="border-t border-line">
                        <th scope="row" className="num px-3 py-2 font-semibold text-body">{d.date.slice(8)}</th>
                        <td className="num px-3 py-2 text-right">{formatMUR(d.revenueCents)}</td>
                        <td className="num px-3 py-2 text-right">{formatMUR(d.cogsCents)}</td>
                        <td className="num px-3 py-2 text-right">{formatMUR(d.expensesCents)}</td>
                        <td className="num px-3 py-2 text-right font-bold">{formatMUR(d.profitCents)}</td>
                        <td className="num px-3 py-2 text-right">{formatMUR(d.cumulativeCents)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          </section>
        </>
      )}

      {/* how to read it */}
      <section className="rounded-3xl border border-line bg-sub p-5 text-[13px] leading-6 text-body" aria-label="How these figures are worked out">
        <h2 className="font-display text-[15px] font-bold text-ink">How these figures are worked out</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>Sales are invoices on the day they were issued, minus credit notes, without VAT. VAT is left out of every figure.</li>
          <li>Cost of goods is what the stock record says each item cost on the day it was sold, not today&apos;s cost.</li>
          <li>Bills count on the bill date. A supplier bill for <b>stock</b> is left out here ({formatMUR(r.stockBoughtCents)} this month) because that stock reaches the profit when it is sold. Freight, non-stock items and bills you typed in yourself stay in.</li>
          {r.discountAdjustmentCents !== 0 && <li>Discounts given on whole invoices took {formatMUR(Math.abs(r.discountAdjustmentCents))} {r.discountAdjustmentCents < 0 ? "off" : "on"} the product lines (shown as its own row in Profit per product).</li>}
          {r.unbilledJobMaterialsCents !== 0 && <li>{formatMUR(r.unbilledJobMaterialsCents)} of materials went into jobs that have no invoice yet. They are not counted until the job is invoiced.</li>}
        </ul>
      </section>
    </div>
  );
}
