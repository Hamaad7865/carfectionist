"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, ChevronDown, FileText, Loader2, ReceiptText } from "lucide-react";
import { toast } from "sonner";
import { DrawCheckbox } from "@/components/easyui/draw-checkbox";
import { SettleModal } from "@/components/easyui/settle-modal";
import { AgingBuckets } from "@/components/easyui-style/aging-buckets";
import { StatusPill } from "@/components/easyui-style/status-pill";
import { btn } from "@/components/ui/button";
import { DateField } from "@/components/ui/DateField";
import { Field, FormError, inputCls } from "@/components/ui/form";
import { formatMUR } from "@/lib/money";
import { BUCKET_LABEL, type AgedPayables, type AgeBucket } from "@/lib/purchasing/aging";
import { cn } from "@/lib/utils";
import { payBillsAction } from "./bills-actions";

const BUCKET_TONE: Record<AgeBucket, "good" | "warn" | "bad"> = { current: "good", d30: "warn", d60: "warn", d90: "bad" };

export function BillsDesk({ aged, today }: { aged: AgedPayables; today: string }) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<string | null>(aged.suppliers[0] ? (aged.suppliers[0].supplierId ?? "none") : null);
  const [payOpen, setPayOpen] = useState(false);
  const [paidAt, setPaidAt] = useState(today);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const all = useMemo(() => aged.suppliers.flatMap((s) => s.bills), [aged.suppliers]);
  const byId = useMemo(() => new Map(all.map((b) => [b.id, b])), [all]);
  // ids another person has just paid are no longer in the list: do not count them
  const live = [...selected].filter((id) => byId.has(id));
  const selectedTotal = live.reduce((sum, id) => sum + (byId.get(id)?.totalCents ?? 0), 0);

  const toggle = (id: string, on: boolean) =>
    setSelected((cur) => {
      const next = new Set(cur);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const toggleMany = (ids: string[], on: boolean) =>
    setSelected((cur) => {
      const next = new Set(cur);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });

  async function pay() {
    setBusy(true);
    setError(null);
    try {
      const res = await payBillsAction({ ids: live, paidAt });
      if (!res.ok) return setError(res.error);
      toast.success(`${res.data.paid} ${res.data.paid === 1 ? "bill" : "bills"} marked paid${res.data.skipped ? ` (${res.data.skipped} already paid)` : ""}.`);
      setSelected(new Set());
      setPayOpen(false);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Nothing was changed. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-[1100px] flex-col gap-6 pb-24">
      <header>
        <p className="text-[11px] font-extrabold uppercase tracking-[0.16em] text-link">Purchases</p>
        <h1 className="mt-1.5 font-display text-[28px] font-extrabold tracking-[-0.02em] text-ink sm:text-[32px]">Bills to pay</h1>
        <p className="mt-1.5 max-w-[560px] text-[14px] leading-6 text-muted">Every supplier bill not yet paid, oldest first. Tick the ones you have just paid and mark them paid together.</p>
      </header>

      <AgingBuckets buckets={aged.buckets} total={aged.totalCents} />

      {aged.suppliers.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-line-2 bg-card px-6 py-14 text-center">
          <ReceiptText size={26} aria-hidden className="mx-auto text-faint" />
          <p className="mt-2 text-[15px] font-bold text-ink">Nothing to pay</p>
          <p className="mx-auto mt-1 max-w-sm text-[13px] text-muted">Bills from your scanned supplier invoices and typed-in expenses appear here until they are marked paid.</p>
          <Link href="/purchases/invoices/new" className={btn("primary", "lg", "mt-4")}>Scan a supplier bill</Link>
        </div>
      ) : (
        <ul className="flex flex-col gap-3">
          {aged.suppliers.map((s) => {
            const key = s.supplierId ?? "none";
            const isOpen = open === key;
            const ids = s.bills.map((b) => b.id);
            const allOn = ids.every((id) => selected.has(id));
            const worst = s.oldestDays >= 90 ? "d90" : s.oldestDays >= 60 ? "d60" : s.oldestDays >= 30 ? "d30" : "current";
            return (
              <li key={key} className="overflow-hidden rounded-3xl border border-line bg-card">
                <div className="flex flex-wrap items-center gap-3 px-4 py-3.5 sm:px-5">
                  <button type="button" aria-expanded={isOpen} aria-controls={isOpen ? `bills-${key}` : undefined} onClick={() => setOpen(isOpen ? null : key)} className="flex min-h-11 min-w-0 flex-1 items-center gap-3 text-left">
                    <ChevronDown size={16} aria-hidden className={cn("shrink-0 text-faint transition-transform motion-reduce:transition-none", isOpen && "rotate-180")} />
                    <span className="min-w-0">
                      <span className="block truncate text-[15px] font-extrabold text-ink">{s.supplierName}</span>
                      <span className="block text-[12px] text-muted">{s.bills.length} {s.bills.length === 1 ? "bill" : "bills"}{s.creditCents ? ` · ${formatMUR(s.creditCents)} credit` : ""}</span>
                    </span>
                  </button>
                  <StatusPill tone={BUCKET_TONE[worst]} dot={false}>Oldest {s.oldestDays} days</StatusPill>
                  <span className={cn("num min-w-[120px] text-right text-[16px] font-extrabold", s.totalCents < 0 ? "text-good-ink" : "text-ink")}>{formatMUR(s.totalCents)}</span>
                  {s.supplierId && (
                    <Link href={`/purchases/bills/${s.supplierId}`} className={btn("subtle", "md", "!h-10")}>
                      <FileText size={14} aria-hidden /> Statement
                    </Link>
                  )}
                  {s.supplierId && (
                    <Link href={`/purchases/suppliers/${s.supplierId}`} className={btn("quiet", "md", "!h-10")}>Profile</Link>
                  )}
                </div>
                {isOpen && (
                  <div id={`bills-${key}`} className="border-t border-line bg-sub">
                    {s.supplierId && (
                      <label className="flex min-h-11 cursor-pointer items-center gap-3 px-4 py-2 text-[12.5px] font-bold text-body sm:px-5">
                        <input type="checkbox" className="size-5 accent-[var(--color-link)]" checked={allOn} onChange={(e) => toggleMany(ids, e.target.checked)} />
                        Tick all of {s.supplierName}&apos;s bills
                      </label>
                    )}
                    <ul>
                      {s.bills.map((b) => (
                        <li key={b.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line px-4 py-2.5 sm:px-5">
                          <DrawCheckbox checked={selected.has(b.id)} onChange={(e) => toggle(b.id, e.target.checked)} aria-label={`Select ${b.description}, ${formatMUR(b.totalCents)}`} />
                          <span className="min-w-0 flex-1 basis-[200px]">
                            <span className="block truncate text-[13.5px] font-bold text-ink">{b.description}</span>
                            <span className="num text-[12px] text-muted">{b.date} · {b.days} days · {BUCKET_LABEL[b.bucket]}</span>
                          </span>
                          {b.supplierInvoiceId && <Link href={`/purchases/invoices/${b.supplierInvoiceId}`} className="min-h-9 text-[12.5px] font-bold text-link hover:underline">See the bill</Link>}
                          <span className={cn("num min-w-[110px] text-right text-[14px] font-extrabold", b.totalCents < 0 ? "text-good-ink" : "text-ink")}>{b.totalCents < 0 ? `-${formatMUR(-b.totalCents)}` : formatMUR(b.totalCents)}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {live.length > 0 && (
        <div className="sticky bottom-0 z-20 -mx-4 border-t border-line bg-card/95 shadow-[0_-10px_30px_-12px_rgba(15,23,32,0.18)] backdrop-blur sm:-mx-6">
          <div className="mx-auto flex max-w-[1100px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
            <p className="font-display text-[16px] font-bold text-ink">
              {live.length} {live.length === 1 ? "bill" : "bills"} · <span className="num">{formatMUR(selectedTotal)}</span>
            </p>
            <div className="flex gap-2">
              <button type="button" onClick={() => setSelected(new Set())} className={btn("ghost", "lg", "!h-11")}>Clear</button>
              <button type="button" onClick={() => { setError(null); setPaidAt(today); setPayOpen(true); }} className={btn("primary", "lg", "!h-11 !px-5")}>
                <Check size={15} aria-hidden /> Mark as paid
              </button>
            </div>
          </div>
        </div>
      )}

      <SettleModal
        open={payOpen}
        onClose={() => !busy && setPayOpen(false)}
        title={`Mark ${live.length} ${live.length === 1 ? "bill" : "bills"} as paid?`}
        description={`${formatMUR(selectedTotal)} in total. This only records that you paid; it does not move any money.`}
        className="easyui-surface"
        footer={
          <>
            <button type="button" onClick={() => setPayOpen(false)} disabled={busy} className={btn("quiet", "lg")}>Cancel</button>
            <button type="button" onClick={pay} disabled={busy} className={btn("primary", "lg")}>
              {busy ? <Loader2 size={15} className="animate-spin motion-reduce:animate-none" aria-hidden /> : <Check size={15} aria-hidden />}
              {busy ? "Saving…" : "Mark as paid"}
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <Field label="Date paid">
            <DateField className={cn(inputCls, "!h-11")} value={paidAt} onChange={setPaidAt} required />
          </Field>
          <FormError error={error} />
        </div>
      </SettleModal>
    </div>
  );
}
