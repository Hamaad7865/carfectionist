import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { AlertTriangle, ChevronLeft, FileText } from "lucide-react";
import { requireSession } from "@/lib/auth/session";
import { getSupplierProfile } from "@/lib/supabase/queries/supplier-profile";
import { BarSeries } from "@/components/easyui-style/bar-series";
import { Sparkline } from "@/components/easyui-style/sparkline";
import { StatusPill } from "@/components/easyui-style/status-pill";
import { TONE_SOFT } from "@/components/easyui-style/tone";
import { btn } from "@/components/ui/button";
import { formatMUR, formatMURRupees } from "@/lib/money";
import { monthLabel } from "@/lib/pnl/period";
import { cn } from "@/lib/utils";

export const metadata = { title: "Supplier" };

const cost = (n: number) => formatMURRupees(n, Math.abs(n * 100 - Math.round(n * 100)) < 0.005 ? 2 : 4);

export default async function SupplierProfilePage({ params }: { params: Promise<{ supplierId: string }> }) {
  await requireSession(); // the purchases layout already limits this to owner, manager and accountant
  const { supplierId } = await params;
  if (!z.string().uuid().safeParse(supplierId).success) notFound();
  const p = await getSupplierProfile(supplierId);
  if (!p) notFound();
  const { onTime } = p;
  return (
    <div className="p-4 sm:p-6">
      <div className="mx-auto flex w-full max-w-[1000px] flex-col gap-6">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <Link href="/purchases/bills" className="inline-flex min-h-9 items-center gap-1.5 text-[13px] font-bold text-muted hover:text-ink">
              <ChevronLeft size={15} aria-hidden /> Bills to pay
            </Link>
            <h1 className="mt-1 font-display text-[28px] font-extrabold tracking-[-0.02em] text-ink">{p.supplier.name}</h1>
            <p className="mt-1 text-[13px] text-muted">{[p.supplier.phone, p.supplier.email, p.supplier.vatNumber && `VAT ${p.supplier.vatNumber}`].filter(Boolean).join(" · ") || "Supplier profile"}</p>
          </div>
          <Link href={`/purchases/bills/${p.supplier.id}`} className={btn("ghost", "lg", "!h-11")}><FileText size={14} aria-hidden /> Statement</Link>
        </header>

        <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[
            ["Spent in 12 months", formatMUR(p.spend12MonthsCents), `${p.billCount} bills in all`],
            ["Still to pay", formatMUR(p.owedCents), p.owedCents > 0 ? "see Bills to pay" : "nothing owed"],
            ["Delivered on time", onTime.onTimePct == null ? "No data" : `${onTime.onTimePct.toFixed(0)}%`, onTime.measured ? `${onTime.onTime} of ${onTime.measured} orders${onTime.avgDaysLate ? `, late ones ${onTime.avgDaysLate.toFixed(1)} days` : ""}` : "orders need a promised date"],
            ["Open orders", String(p.openOrders), "ordered or part-received"],
          ].map(([label, value, note]) => (
            <div key={label} className="rounded-2xl border border-line bg-card p-4">
              <dt className="text-[12px] font-bold text-muted">{label}</dt>
              <dd className="num mt-1.5 text-[20px] font-extrabold text-ink">{value}</dd>
              <dd className="mt-0.5 text-[11.5px] text-muted">{note}</dd>
            </div>
          ))}
        </dl>

        {p.alerts.length > 0 && (
          <section aria-label="Price increases" className={cn("rounded-2xl p-4", TONE_SOFT.warn)}>
            <h2 className="flex items-center gap-2 text-[13px] font-extrabold"><AlertTriangle size={15} aria-hidden /> {p.alerts.length} {p.alerts.length === 1 ? "price went up" : "prices went up"} in the last 90 days</h2>
            <ul className="mt-2 space-y-1 text-[13px]">
              {p.alerts.slice(0, 6).map((a) => (
                <li key={a.productId + a.at}><b>{a.productName}</b>: {cost(a.oldCost)} to {cost(a.newCost)} (+{a.pct.toFixed(1)}%){a.isSpike ? " · a big jump" : ""}</li>
              ))}
            </ul>
          </section>
        )}

        <section className="rounded-3xl border border-line bg-card p-5 sm:p-6" aria-labelledby="spend-heading">
          <h2 id="spend-heading" className="font-display text-[18px] font-bold text-ink">What you spent, month by month</h2>
          <BarSeries className="mt-4" bars={p.spend.map((m) => ({ label: m.month, cents: m.cents }))} />
          <details className="mt-3 text-[13px]">
            <summary className="min-h-10 cursor-pointer font-bold text-link">Show the figures</summary>
            <ul className="mt-2 grid gap-x-6 sm:grid-cols-2">
              {p.spend.map((m) => <li key={m.month} className="flex justify-between border-b border-line py-1.5"><span className="text-muted">{monthLabel(m.month)}</span><span className="num font-semibold">{formatMUR(m.cents)}</span></li>)}
            </ul>
          </details>
        </section>

        <section className="overflow-hidden rounded-3xl border border-line bg-card" aria-labelledby="drift-heading">
          <h2 id="drift-heading" className="px-5 pt-5 font-display text-[18px] font-bold text-ink sm:px-6">How their prices have moved</h2>
          {p.drift.length === 0 ? (
            <p className="px-5 pb-5 pt-2 text-[13px] text-muted sm:px-6">No cost has been recorded from this supplier&apos;s bills yet. Tick &ldquo;apply new cost&rdquo; when you confirm a bill and it shows up here.</p>
          ) : (
            <ul className="mt-2">
              {p.drift.map((d) => (
                <li key={d.productId} className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line px-5 py-3 sm:px-6">
                  <span className="min-w-0 flex-1 basis-[200px] truncate text-[13.5px] font-bold text-ink">{d.productName}</span>
                  <Sparkline values={d.series} />
                  <span className="num text-[12.5px] text-muted">{cost(d.firstCost)} → <b className="text-ink">{cost(d.latestCost)}</b></span>
                  <StatusPill tone={d.driftPct == null || d.driftPct === 0 ? "neutral" : d.driftPct > 0 ? "warn" : "good"} dot={false}>{d.driftPct == null ? "new" : `${d.driftPct > 0 ? "+" : ""}${d.driftPct.toFixed(1)}%`}</StatusPill>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-3xl border border-line bg-card p-5 sm:p-6" aria-labelledby="cheap-heading">
          <h2 id="cheap-heading" className="font-display text-[18px] font-bold text-ink">Cheaper somewhere else?</h2>
          {p.cheaper.length === 0 ? (
            <p className="mt-2 text-[13px] text-muted">No other supplier has a lower recent cost for the products you buy here, as far as your supplier bills show.</p>
          ) : (
            <ul className="mt-3 divide-y divide-line text-[13px]">
              {p.cheaper.map((c) => (
                <li key={c.productId} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <span className="font-bold text-ink">{c.productName}</span>
                  <span className="num text-muted">{cost(c.thisCost)} here, {cost(c.otherCost)} at <Link href={`/purchases/suppliers/${c.otherSupplierId}`} className="font-bold text-link hover:underline">{c.otherSupplierName}</Link></span>
                  <StatusPill tone="good" dot={false}>{c.savingPct.toFixed(1)}% less</StatusPill>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
