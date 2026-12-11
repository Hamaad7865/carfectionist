import Link from "next/link";
import { ChevronLeft, Download } from "lucide-react";
import { requireModule, requireRole } from "@/lib/auth/session";
import { getPurchasesMonth } from "@/lib/supabase/queries/purchases-report";
import { btn } from "@/components/ui/button";
import { formatMUR } from "@/lib/money";
import { monthLabel, shiftMonth } from "@/lib/pnl/period";
import { cn } from "@/lib/utils";

export const metadata = { title: "Purchases report" };

export default async function PurchasesReportPage({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  await requireRole("owner", "manager", "accountant");
  await requireModule("/purchases");
  const sp = await searchParams;
  const data = await getPurchasesMonth(sp.m);
  const r = data.report;
  const prev = shiftMonth(data.month, -1);
  const next = shiftMonth(data.month, 1);
  const max = Math.max(1, ...r.bySupplier.map((s) => Math.abs(s.netCents)));
  return (
    <div className="mx-auto flex w-full max-w-[1000px] flex-col gap-6 p-4 sm:p-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Link href="/reports" className="inline-flex min-h-9 items-center gap-1.5 text-[13px] font-bold text-muted hover:text-ink"><ChevronLeft size={15} aria-hidden /> Reports</Link>
          <h1 className="mt-1 font-display text-[28px] font-extrabold tracking-[-0.02em] text-ink">Purchases · {monthLabel(data.month)}</h1>
          <p className="mt-1 max-w-[560px] text-[13.5px] leading-6 text-muted">Every expense of the month (supplier bills and costs you typed in), and the VAT paid on it, company by company, for the VAT return.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href={`/reports/purchases?m=${prev}`} className={btn("ghost", "lg", "!h-11")}>← {monthLabel(prev)}</Link>
          {next <= data.currentMonth && <Link href={`/reports/purchases?m=${next}`} className={btn("ghost", "lg", "!h-11")}>{monthLabel(next)} →</Link>}
          <a href={`/api/reports/purchases/csv?m=${data.month}`} className={btn("ghost", "lg", "!h-11")}><Download size={14} aria-hidden /> Purchases CSV</a>
          <a href={`/api/reports/purchases-vat/csv?m=${data.month}`} className={btn("ghost", "lg", "!h-11")}><Download size={14} aria-hidden /> Input VAT CSV</a>
        </div>
      </header>

      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[["Spent (no VAT)", formatMUR(r.netCents)], ["VAT paid on it", formatMUR(r.vatCents)], ["Total", formatMUR(r.grossCents)], ["Bills", String(r.bills)]].map(([l, v]) => (
          <div key={l} className="rounded-2xl border border-line bg-card p-4"><dt className="text-[12px] font-bold text-muted">{l}</dt><dd className="num mt-1.5 text-[20px] font-extrabold text-ink">{v}</dd></div>
        ))}
      </dl>

      <section className="overflow-hidden rounded-3xl border border-line bg-card" aria-labelledby="vat-heading">
        <h2 id="vat-heading" className="px-5 pt-5 font-display text-[18px] font-bold text-ink sm:px-6">Input VAT by company</h2>
        {!data.companyTagReady && <p className="mx-5 mt-3 rounded-xl bg-warn-soft px-3.5 py-2.5 text-[13px] text-warn-ink sm:mx-6">Companies cannot be tagged on bills until the database update (20261211000040) has been applied, so every bill shows as untagged.</p>}
        {r.byCompany.length === 0 ? <p className="px-5 pb-5 pt-2 text-[13px] text-muted sm:px-6">No bills this month.</p> : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[560px] text-left text-[13px]">
              <thead><tr className="border-y border-line bg-sub text-[11px] font-extrabold uppercase tracking-[0.08em] text-th">
                <th scope="col" className="px-5 py-2.5 sm:px-6">Company</th><th scope="col" className="px-3 py-2.5 text-right">Bills</th><th scope="col" className="px-3 py-2.5 text-right">No VAT</th><th scope="col" className="px-3 py-2.5 text-right">VAT paid</th><th scope="col" className="px-5 py-2.5 text-right sm:px-6">Can claim</th></tr></thead>
              <tbody>{r.byCompany.map((c) => (
                <tr key={c.companyId ?? "none"} className="border-b border-line last:border-b-0">
                  <th scope="row" className="px-5 py-3 font-semibold text-body sm:px-6">{c.name}<span className="block text-[11.5px] font-medium text-muted">{c.companyNotSet ? "Company not set: allocate these bills before claiming any VAT" : c.vatRegistered ? "VAT registered" : "Not VAT registered: the VAT is a cost"}</span></th>
                  <td className="num px-3 py-3 text-right">{c.bills}</td><td className="num px-3 py-3 text-right">{formatMUR(c.netCents)}</td><td className="num px-3 py-3 text-right">{formatMUR(c.vatCents)}</td>
                  <td className={cn("num px-5 py-3 text-right font-extrabold sm:px-6", c.claimableCents == null ? "text-warn-ink" : c.claimableCents > 0 ? "text-good-ink" : "text-muted")}>{c.claimableCents == null ? "Not set" : formatMUR(c.claimableCents)}</td>
                </tr>))}</tbody>
            </table>
          </div>
        )}
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-3xl border border-line bg-card p-5 sm:p-6" aria-labelledby="sup-heading">
          <h2 id="sup-heading" className="font-display text-[18px] font-bold text-ink">By supplier</h2>
          {r.bySupplier.length === 0 ? <p className="mt-3 text-[13px] text-muted">No bills this month.</p> : (
            <ul className="mt-4 flex flex-col gap-3.5">{r.bySupplier.map((s) => (
              <li key={s.key}>
                <div className="flex items-baseline justify-between gap-3"><span className="min-w-0 truncate text-[13.5px] font-semibold text-body">{s.label}</span><span className="num shrink-0 text-[13.5px] font-extrabold text-ink">{formatMUR(s.netCents)}</span></div>
                <div className="mt-1.5 h-[7px] overflow-hidden rounded bg-band" aria-hidden><div className={cn("h-full rounded", s.netCents < 0 ? "bg-rose" : "bg-brand")} style={{ width: `${Math.max(2, (Math.abs(s.netCents) / max) * 100)}%` }} /></div>
                <p className="num mt-1 text-[11.5px] text-muted">{s.bills} {s.bills === 1 ? "bill" : "bills"} · VAT {formatMUR(s.vatCents)}</p>
              </li>))}</ul>
          )}
        </section>
        <section className="rounded-3xl border border-line bg-card p-5 sm:p-6" aria-labelledby="cat-heading">
          <h2 id="cat-heading" className="font-display text-[18px] font-bold text-ink">By product category</h2>
          <p className="mt-1 text-[12.5px] text-muted">From the lines of confirmed supplier bills.</p>
          {r.byCategory.length === 0 ? <p className="mt-3 text-[13px] text-muted">No scanned bill lines this month.</p> : (
            <ul className="mt-3 divide-y divide-line text-[13px]">{r.byCategory.map((c) => <li key={c.key} className="flex justify-between gap-3 py-2.5"><span className="text-body">{c.label}</span><span className="num font-bold text-ink">{formatMUR(c.netCents)}</span></li>)}</ul>
          )}
        </section>
      </div>
    </div>
  );
}
