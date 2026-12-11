import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ChevronLeft, Download } from "lucide-react";
import { requireSession } from "@/lib/auth/session";
import { getSupplierStatement } from "@/lib/supabase/queries/bills";
import { StatusPill } from "@/components/easyui-style/status-pill";
import { btn } from "@/components/ui/button";
import { formatMUR } from "@/lib/money";
import { cn } from "@/lib/utils";

export const metadata = { title: "Supplier statement" };

export default async function SupplierStatementPage({ params }: { params: Promise<{ supplierId: string }> }) {
  await requireSession();
  const { supplierId } = await params;
  if (!z.string().uuid().safeParse(supplierId).success) notFound();
  const data = await getSupplierStatement(supplierId);
  if (!data) notFound();
  const signed = (cents: number) => (cents < 0 ? `-${formatMUR(-cents)}` : formatMUR(cents));
  return (
    <div className="p-4 sm:p-6">
      <div className="mx-auto flex w-full max-w-[980px] flex-col gap-6">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <Link href="/purchases/bills" className="inline-flex min-h-9 items-center gap-1.5 text-[13px] font-bold text-muted hover:text-ink">
              <ChevronLeft size={15} aria-hidden /> Bills to pay
            </Link>
            <h1 className="mt-1 font-display text-[28px] font-extrabold tracking-[-0.02em] text-ink">{data.supplier.name}</h1>
            <p className="mt-1 text-[13px] text-muted">{[data.supplier.phone, data.supplier.email, data.supplier.vatNumber && `VAT ${data.supplier.vatNumber}`].filter(Boolean).join(" · ") || "Statement of bills and what is still owed"}</p>
          </div>
          <a href={`/api/reports/supplier-statement/csv?s=${data.supplier.id}`} className={btn("ghost", "lg", "!h-11")}>
            <Download size={14} aria-hidden /> CSV
          </a>
        </header>

        <dl className="grid grid-cols-3 gap-3">
          {[
            ["Billed in total", signed(data.billedCents)],
            ["Paid", signed(data.paidCents)],
            ["Still owed", signed(data.owedCents)],
          ].map(([label, value], i) => (
            <div key={label} className="rounded-2xl border border-line bg-card p-4">
              <dt className="text-[12px] font-bold text-muted">{label}</dt>
              <dd className={cn("num mt-1.5 text-[18px] font-extrabold", i === 2 && data.owedCents > 0 ? "text-warn-ink" : "text-ink")}>{value}</dd>
            </div>
          ))}
        </dl>

        <section className="overflow-hidden rounded-3xl border border-line bg-card" aria-label="Bills">
          {data.rows.length === 0 ? (
            <p className="px-6 py-14 text-center text-[13.5px] text-muted">No bills recorded for this supplier yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-[13px]">
                <thead>
                  <tr className="border-b border-line bg-sub text-[11px] font-extrabold uppercase tracking-[0.08em] text-th">
                    <th scope="col" className="px-5 py-2.5">Date</th>
                    <th scope="col" className="px-3 py-2.5">Bill</th>
                    <th scope="col" className="px-3 py-2.5">Status</th>
                    <th scope="col" className="px-3 py-2.5 text-right">Amount</th>
                    <th scope="col" className="px-5 py-2.5 text-right">Still owed after</th>
                  </tr>
                </thead>
                <tbody>
                  {data.rows.map((r) => (
                    <tr key={r.id} className="border-b border-line last:border-b-0">
                      <td className="num px-5 py-3 text-muted">{r.date}</td>
                      <td className="px-3 py-3 font-semibold text-body">
                        {r.supplierInvoiceId ? <Link href={`/purchases/invoices/${r.supplierInvoiceId}`} className="text-link hover:underline">{r.description}</Link> : r.description}
                      </td>
                      <td className="px-3 py-3">{r.paid ? <StatusPill tone="good">Paid {r.paidAt ?? ""}</StatusPill> : <StatusPill tone="warn">Not paid</StatusPill>}</td>
                      <td className={cn("num px-3 py-3 text-right font-bold", r.billedCents < 0 ? "text-good-ink" : "text-ink")}>{signed(r.billedCents)}</td>
                      <td className="num px-5 py-3 text-right text-body">{signed(r.balanceCents)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
