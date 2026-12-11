import Link from "next/link";
import { ArrowDownRight, ArrowUpRight, CircleAlert, Minus, Target, TrendingUp } from "lucide-react";
import { ProfitChart } from "@/components/easyui-style/profit-chart";
import { SplitBar } from "@/components/easyui-style/rupee-bar";
import { TONE_SOFT, TONE_TEXT } from "@/components/easyui-style/tone";
import { formatMUR } from "@/lib/money";
import { sparkPaths } from "@/lib/pnl/chart-math";
import { delta } from "@/lib/pnl/model";
import { daysInMonth, monthLabel } from "@/lib/pnl/period";
import type { PnlPageData } from "@/lib/supabase/queries/pnl";
import { cn } from "@/lib/utils";
import { CountUp } from "./CountUp";
import { pctLabel, signedMUR, signedPct } from "./format";

const CARD = "rounded-2xl border border-line bg-card shadow-[0_1px_2px_rgba(16,24,40,0.04)]";
const H2 = "text-[17px] font-semibold text-ink";

/** The change against last month: a small coloured chip. A rise in a cost is not good news, so it can be turned round. */
function Chip({ d, upIsGood }: { d: ReturnType<typeof delta>; upIsGood: boolean }) {
  if (!d || d.cents === 0) return <span className="inline-flex items-center gap-1 rounded-full bg-sub px-2.5 py-1 text-[12.5px] font-semibold text-muted"><Minus size={12} aria-hidden />{d ? "No change" : "No figures last month"}</span>;
  const up = d.cents > 0;
  const good = up === upIsGood;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[12.5px] font-semibold", TONE_SOFT[good ? "good" : "bad"])}>
      <Icon size={13} aria-hidden />
      <span className="num">{d.pct != null ? signedPct(d.pct) : signedMUR(d.cents)}</span>
    </span>
  );
}

function Spark({ values, delay }: { values: number[]; delay: number }) {
  const { line, area } = sparkPaths(values);
  return (
    <svg viewBox="0 0 200 44" preserveAspectRatio="none" aria-hidden className="mt-1 h-11 w-full">
      <path className="pnl-fade" style={{ ["--d" as string]: `${0.9 + delay}s` }} d={area} fill="var(--color-brand)" fillOpacity={0.09} />
      <path className="pnl-draw" style={{ ["--d" as string]: `${0.4 + delay}s` }} pathLength={1} d={line} fill="none" stroke="var(--color-brand)" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function Kpi({ label, cents, previous, trend, upIsGood, emph, index }: { label: string; cents: number; previous: number | null; trend: number[]; upIsGood: boolean; emph?: boolean; index: number }) {
  return (
    <div
      className={cn("pnl-rise pnl-lift flex min-w-0 flex-col gap-2.5 rounded-2xl border px-5 pb-3.5 pt-5 shadow-[0_1px_2px_rgba(16,24,40,0.04)]", emph ? "border-brand/30 bg-[color-mix(in_oklab,var(--color-brand)_7%,var(--color-card))]" : "border-line bg-card")}
      style={{ ["--d" as string]: `${0.08 + index * 0.08}s` }}
    >
      <span className="text-[14px] font-medium text-muted">{label}</span>
      <CountUp cents={cents} className="num text-[28px] font-bold leading-none tracking-[-0.02em] text-ink" />
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted">
        <Chip d={delta(cents, previous)} upIsGood={upIsGood} /> on last month
      </span>
      <Spark values={trend} delay={index * 0.1} />
    </div>
  );
}

export function OverviewTab({ data }: { data: PnlPageData }) {
  const r = data.result;
  const prev = data.previousMonth;
  const monthName = monthLabel(data.month);
  const prevName = monthLabel(prev?.month ?? data.month);
  const shortName = monthName.slice(0, 3);
  const prevShort = prevName.slice(0, 3);
  const noSales = r.revenueCents === 0 && r.expensesCents === 0 && r.invoiceCount === 0;
  const l = data.leaks;
  const tooHigh = r.revenueCents > 0 && r.unknownCostRevenueCents * 5 > r.revenueCents;
  const trend = (pick: (t: PnlPageData["trend"][number]) => number) => data.trend.map(pick);

  if (noSales) {
    return (
      <p className="rounded-2xl border border-dashed border-line-2 px-6 py-16 text-center text-[14px] text-muted">
        Nothing was invoiced or billed in {monthName}. Pick another month above. Invoices count on the day they were issued, bills on the bill date.
      </p>
    );
  }

  const lines: { label: string; strong?: boolean; good: boolean; cur: number; was: number | null }[] = [
    { label: "Sales, without VAT", good: true, cur: r.revenueCents, was: prev?.revenueCents ?? null },
    { label: "Goods cost", good: false, cur: r.cogsCents, was: prev?.cogsCents ?? null },
    { label: "Gross profit", good: true, strong: true, cur: r.grossCents, was: prev?.grossCents ?? null },
    { label: "Bills of the month", good: false, cur: r.expensesCents, was: prev?.expensesCents ?? null },
    { label: "Net profit", good: true, strong: true, cur: r.netCents, was: prev?.netCents ?? null },
  ];

  const attention: { key: string; Icon: typeof TrendingUp; tone: "warn" | "info"; title: string; text: string; href?: string; cta?: string }[] = [];
  if (l.supplierIncreases.count > 0) {
    const top = l.supplierIncreases.top[0];
    attention.push({
      key: "suppliers",
      Icon: TrendingUp,
      tone: "warn",
      title: `${l.supplierIncreases.count} ${l.supplierIncreases.count === 1 ? "product costs" : "products cost"} more to buy`,
      text: `About ${formatMUR(l.supplierIncreases.extraCostCents)} more on what was sold.${top ? ` Biggest: ${top.name}, ${formatMUR(Math.round(top.fromCost * 100))} to ${formatMUR(Math.round(top.toCost * 100))}.` : ""}`,
      href: "/purchases/invoices",
      cta: "View supplier bills",
    });
  }
  if (l.belowTarget.count > 0) {
    attention.push({
      key: "target",
      Icon: Target,
      tone: "warn",
      title: `${l.belowTarget.count} sale ${l.belowTarget.count === 1 ? "line" : "lines"} under your ${data.targetMarginPct.toFixed(0)}% margin`,
      text: `About ${formatMUR(l.belowTarget.shortfallCents)} less profit than you wanted.`,
      href: `/reports/profit-and-loss?m=${data.month}&tab=products`,
      cta: "See which products",
    });
  }
  if (l.noCostRevenueCents > 0 && !tooHigh) {
    attention.push({
      key: "nocost",
      Icon: CircleAlert,
      tone: "info",
      title: `${formatMUR(l.noCostRevenueCents)} sold with no cost on record`,
      text: `${r.unknownCostLines} ${r.unknownCostLines === 1 ? "line counts" : "lines count"} as profit until a cost is entered.`,
      href: `/reports/profit-and-loss?m=${data.month}&tab=products`,
      cta: "Enter the costs",
    });
  }

  const top = r.products
    .filter((p) => p.profitCents != null && p.profitCents > 0)
    .sort((a, b) => (b.profitCents ?? 0) - (a.profitCents ?? 0))
    .slice(0, 5);
  const topMax = Math.max(1, ...top.map((p) => p.profitCents ?? 0));

  return (
    <div className="flex flex-col gap-4">
      {tooHigh && (
        <aside role="note" className={cn("pnl-rise flex gap-3 rounded-2xl px-5 py-4 text-[14px] leading-6", TONE_SOFT.warn)}>
          <CircleAlert size={18} className="mt-1 shrink-0" aria-hidden />
          <p>
            <b>Treat this profit as too high.</b> {formatMUR(r.unknownCostRevenueCents)} of the sales ({pctLabel(Math.round((r.unknownCostRevenueCents / r.revenueCents) * 1000) / 10)}) have no cost on record, so every rupee of them is counted as kept. Enter a cost price for those products, or scan the supplier bill, and the next sales show their real margin.
          </p>
        </aside>
      )}

      <section aria-label="Headline figures" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi index={0} emph label="Net profit" cents={r.netCents} previous={prev?.netCents ?? null} trend={trend((t) => t.netCents)} upIsGood />
        <Kpi index={1} label="Sales, without VAT" cents={r.revenueCents} previous={prev?.revenueCents ?? null} trend={trend((t) => t.revenueCents)} upIsGood />
        <Kpi index={2} label="Gross profit" cents={r.grossCents} previous={prev?.grossCents ?? null} trend={trend((t) => t.grossCents)} upIsGood />
        <Kpi index={3} label="Bills of the month" cents={r.expensesCents} previous={prev?.expensesCents ?? null} trend={trend((t) => t.expensesCents)} upIsGood={false} />
      </section>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <section aria-labelledby="built" className={cn(CARD, "pnl-rise flex min-w-0 flex-col gap-3 px-6 pb-4 pt-5")} style={{ ["--d" as string]: "0.3s" }}>
          <div>
            <h2 id="built" className={H2}>How the profit built up</h2>
            <p className="mt-1 text-[14px] text-muted">Each day&apos;s gross profit minus that day&apos;s bills, added up.</p>
          </div>
          <ProfitChart
            days={daysInMonth(data.month)}
            current={r.daily.map((d) => ({ day: Number(d.date.slice(8, 10)), profitCents: d.profitCents, cumulativeCents: d.cumulativeCents }))}
            previous={data.previousDaily}
            monthName={shortName}
            previousName={prevShort}
          />
          <details className="text-[13px]">
            <summary className="min-h-10 cursor-pointer font-semibold text-link">Show the daily figures as a table</summary>
            <div className="mt-2 max-h-72 overflow-auto rounded-xl border border-line">
              <table className="w-full text-left">
                <thead>
                  <tr className="bg-sub text-[11px] font-bold uppercase tracking-[0.08em] text-th">
                    <th scope="col" className="px-3 py-2">Day</th>
                    <th scope="col" className="px-3 py-2 text-right">Sales</th>
                    <th scope="col" className="px-3 py-2 text-right">Goods cost</th>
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

        <section aria-labelledby="split" className={cn(CARD, "pnl-rise flex min-w-0 flex-col gap-4 px-6 pb-5 pt-5")} style={{ ["--d" as string]: "0.4s" }}>
          <div>
            <h2 id="split" className={H2}>Where each Rs 100 of sales went</h2>
            <p className="mt-1 text-[14px] text-muted">Out of {formatMUR(r.revenueCents)} sold.</p>
          </div>
          <SplitBar revenueCents={r.revenueCents} cogsCents={r.cogsCents} expensesCents={r.expensesCents} />
          <div className="mt-auto grid grid-cols-2 gap-3">
            <div className="rounded-[10px] bg-sub px-3.5 py-3"><span className="block text-[12.5px] font-medium text-muted">Gross margin</span><span className="num mt-1.5 block text-[20px] font-bold leading-none text-ink">{pctLabel(r.grossMarginPct)}</span></div>
            <div className="rounded-[10px] bg-sub px-3.5 py-3"><span className="block text-[12.5px] font-medium text-muted">Net margin</span><span className="num mt-1.5 block text-[20px] font-bold leading-none text-ink">{pctLabel(r.netMarginPct)}</span></div>
          </div>
        </section>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <section aria-labelledby="stmt" className={cn(CARD, "pnl-rise min-w-0 px-6 pb-3 pt-5")} style={{ ["--d" as string]: "0.5s" }}>
          <h2 id="stmt" className={H2}>The month, line by line</h2>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full min-w-[480px] text-left">
              <thead>
                <tr className="text-[13px] font-medium text-muted">
                  <th scope="col" className="py-3"><span className="sr-only">Line</span></th>
                  <th scope="col" className="px-2.5 py-3 text-right font-semibold text-ink">{shortName}</th>
                  <th scope="col" className="px-2.5 py-3 text-right font-medium">{prev ? prevShort : "Last month"}</th>
                  <th scope="col" className="px-2.5 py-3 text-right font-medium">Change</th>
                  <th scope="col" className="py-3 pl-2.5 text-right font-medium">%</th>
                </tr>
              </thead>
              <tbody>
                {lines.map((row) => {
                  const d = delta(row.cur, row.was);
                  const tone = !d || d.cents === 0 ? "text-muted" : (d.cents > 0) === row.good ? TONE_TEXT.good : TONE_TEXT.bad;
                  return (
                    <tr key={row.label} className={cn("border-t border-line transition-colors hover:bg-sub", row.strong && "bg-sub/60")}>
                      <th scope="row" className={cn("py-3.5 pl-2.5 pr-2 text-[14.5px] text-ink", row.strong ? "font-bold" : "font-medium")}>{row.label}</th>
                      <td className={cn("num px-2.5 py-3.5 text-right text-[14.5px] text-ink", row.strong ? "font-bold" : "font-medium")}>{formatMUR(row.cur)}</td>
                      <td className="num px-2.5 py-3.5 text-right text-[14px] text-muted">{row.was == null ? "-" : formatMUR(row.was)}</td>
                      <td className={cn("num px-2.5 py-3.5 text-right text-[14px] font-medium", tone)}>{d ? signedMUR(d.cents) : "-"}</td>
                      <td className={cn("num py-3.5 pl-2.5 pr-2.5 text-right text-[14px] font-medium", tone)}>{d?.pct != null ? signedPct(d.pct) : "-"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="mb-2 mt-1 text-[12.5px] text-muted">Without VAT. A rise in goods cost or bills is shown in red.</p>
        </section>

        <section aria-labelledby="look" className={cn(CARD, "pnl-rise min-w-0 px-6 pb-2 pt-5")} style={{ ["--d" as string]: "0.6s" }}>
          <h2 id="look" className={H2}>Worth a look</h2>
          {attention.length === 0 ? (
            <p className="py-5 text-[14px] text-muted">Nothing is leaking this month: no supplier price rises, and every sale with a known cost kept your {data.targetMarginPct.toFixed(0)}% margin.</p>
          ) : (
            <ul className="mt-2">
              {attention.map(({ key, Icon, tone, title, text, href, cta }) => (
                <li key={key} className="flex gap-3.5 border-t border-line py-3.5 first:border-t-0">
                  <span aria-hidden className={cn("grid size-9 shrink-0 place-items-center rounded-[10px]", TONE_SOFT[tone])}><Icon size={18} /></span>
                  <div className="flex min-w-0 flex-col gap-1">
                    <span className="text-[14.5px] font-semibold leading-snug text-ink">{title}</span>
                    <span className="text-[13.5px] leading-relaxed text-muted">{text}</span>
                    {href && <Link href={href} className="inline-flex min-h-9 items-center text-[13.5px] font-semibold text-link hover:underline">{cta} →</Link>}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {top.length > 0 && (
        <section aria-labelledby="top" className={cn(CARD, "pnl-rise px-6 pb-2 pt-5")} style={{ ["--d" as string]: "0.7s" }}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="top" className={H2}>Top earners this month</h2>
            <Link href={`/reports/profit-and-loss?m=${data.month}&tab=products`} className="inline-flex min-h-11 items-center text-[14px] font-semibold text-link hover:underline">View all {r.products.length} →</Link>
          </div>
          <ol className="mt-1">
            {top.map((p, i) => (
              <li key={p.key} className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-line py-3.5 transition-colors hover:bg-sub">
                <span className="min-w-0 flex-[1_1_220px] pl-1 text-[14.5px] font-medium leading-snug text-ink">
                  {p.name}
                  <span className="block text-[12.5px] font-normal text-muted">{[p.kind === "service" ? "Service" : "Product", p.category].filter(Boolean).join(" · ")}</span>
                </span>
                <span className="h-2 min-w-0 flex-[2_1_220px] rounded bg-band" aria-hidden>
                  <span className="pnl-grow block h-2 rounded bg-brand" style={{ width: `${((p.profitCents ?? 0) / topMax) * 100}%`, ["--d" as string]: `${0.9 + i * 0.1}s` }} />
                </span>
                <span className="num w-28 text-right text-[14.5px] font-semibold text-ink">{formatMUR(p.profitCents ?? 0)}</span>
                <span className="num w-14 pr-1 text-right text-[13.5px] text-muted">{pctLabel(p.marginPct)}</span>
              </li>
            ))}
          </ol>
        </section>
      )}

      <details className="mt-2 text-[13.5px] leading-6 text-body">
        <summary className="min-h-10 cursor-pointer font-semibold text-ink">How these figures are worked out</summary>
        <ul className="mt-2 list-disc space-y-1.5 pl-5 text-muted">
          <li>Sales are invoices on the day they were issued, minus credit notes, without VAT. VAT is left out of every figure.</li>
          <li>Goods cost is what the stock record says each item cost on the day it was sold, not today&apos;s cost.</li>
          <li>Bills count on the bill date. A supplier bill for <b className="text-body">stock</b> ({formatMUR(r.stockBoughtCents)} this month) is left out, because that stock reaches the profit when it is sold. Freight, non-stock items and bills you typed in yourself stay in.</li>
          {r.discountAdjustmentCents !== 0 && <li>Discounts on whole invoices took {formatMUR(Math.abs(r.discountAdjustmentCents))} {r.discountAdjustmentCents < 0 ? "off" : "on"} the product lines; they show as their own row under Every product.</li>}
          {r.unbilledJobMaterialsCents !== 0 && <li>{formatMUR(r.unbilledJobMaterialsCents)} of materials went into jobs with no invoice yet. They are not counted until the job is invoiced.</li>}
          <li>{r.invoiceCount} {r.invoiceCount === 1 ? "invoice" : "invoices"}{r.creditNoteCount ? ` and ${r.creditNoteCount} credit ${r.creditNoteCount === 1 ? "note" : "notes"}` : ""} are in this month.</li>
        </ul>
      </details>
    </div>
  );
}
