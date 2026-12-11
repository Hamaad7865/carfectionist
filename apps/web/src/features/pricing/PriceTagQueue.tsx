"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, Printer, Tag } from "lucide-react";
import { toast } from "sonner";
import { btn } from "@/components/ui/button";
import { formatMUR } from "@/lib/money";
import type { PriceTagRow } from "@/lib/supabase/queries/price-tags";
import { discardPriceTagsAction, markPriceTagsPrintedAction } from "./price-actions";

const cents = (rupees: number) => Math.round(rupees * 100);

export function PriceTagQueue({ tags, canManage }: { tags: PriceTagRow[]; canManage: boolean }) {
  const router = useRouter();
  const [picked, setPicked] = useState<Set<string>>(new Set(tags.map((t) => t.id)));
  const [busy, setBusy] = useState(false);
  const chosen = tags.filter((t) => picked.has(t.id));

  async function run(kind: "printed" | "discard") {
    setBusy(true);
    try {
      const res = kind === "printed" ? await markPriceTagsPrintedAction(chosen.map((t) => ({ id: t.id, queuedPrice: t.queuedPrice }))) : await discardPriceTagsAction(chosen.map((t) => t.id));
      if (!res.ok) return void toast.error(res.error);
      toast.success(kind === "printed" ? `${res.count} tags marked as printed.` : `${res.count} tags removed.`);
      if (res.skipped > 0) toast.message(`${res.skipped} ${res.skipped === 1 ? "tag" : "tags"} got a new price meanwhile and stay on the list. Print them again.`);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  if (tags.length === 0) {
    return (
      <div className="rounded-3xl border border-dashed border-line-2 bg-card px-6 py-14 text-center">
        <Tag size={26} aria-hidden className="mx-auto text-faint" />
        <p className="mt-2 text-[15px] font-bold text-ink">No price tags waiting</p>
        <p className="mx-auto mt-1 max-w-sm text-[13px] text-muted">When a supplier bill raises a selling price, its new tag shows up here.</p>
      </div>
    );
  }
  return (
    <section className="overflow-hidden rounded-3xl border border-line bg-card" aria-label="Price tags waiting">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3 sm:px-5">
        <label className="flex min-h-11 cursor-pointer items-center gap-3 text-[13px] font-bold text-body">
          <input type="checkbox" className="size-5 accent-[var(--color-link)]" checked={picked.size === tags.length} onChange={(e) => setPicked(e.target.checked ? new Set(tags.map((t) => t.id)) : new Set())} />
          {chosen.length} of {tags.length} selected
        </label>
        <div className="flex flex-wrap gap-2">
          {chosen.length === 0 ? (
            <button type="button" disabled className={btn("ghost", "lg", "!h-11")}>
              <Printer size={14} aria-hidden /> Print tags
            </button>
          ) : (
            <Link href={chosen.length === tags.length ? "/print/price-tags?all=1" : `/print/price-tags?ids=${chosen.map((t) => t.id).join(",")}`} target="_blank" className={btn("ghost", "lg", "!h-11")}>
              <Printer size={14} aria-hidden /> Print {chosen.length} {chosen.length === 1 ? "tag" : "tags"}
            </Link>
          )}
          {canManage && (
            <>
              <button type="button" disabled={busy || chosen.length === 0} onClick={() => run("printed")} className={btn("primary", "lg", "!h-11")}>
                <Check size={14} aria-hidden /> Mark as printed
              </button>
              <button type="button" disabled={busy || chosen.length === 0} onClick={() => run("discard")} className={btn("quiet", "lg", "!h-11")}>Remove</button>
            </>
          )}
        </div>
      </div>
      <ul>
        {tags.map((t) => (
          <li key={t.id} className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3 last:border-b-0 sm:px-5">
            <input type="checkbox" aria-label={`Select the tag for ${t.name}`} className="size-5 accent-[var(--color-link)]" checked={picked.has(t.id)} onChange={(e) => setPicked((cur) => { const n = new Set(cur); if (e.target.checked) n.add(t.id); else n.delete(t.id); return n; })} />
            <span className="min-w-0 flex-1 basis-[200px]">
              <span className="block truncate text-[14px] font-extrabold text-ink">{t.name}</span>
              <span className="num block text-[12px] text-muted">{[t.sku, t.barcode].filter(Boolean).join(" · ") || "No SKU"}</span>
            </span>
            <span className="num text-right text-[13px] text-muted">{t.oldPrice != null && <span className="mr-2 line-through">{formatMUR(cents(t.oldPrice))}</span>}<b className="text-[16px] font-extrabold text-ink">{formatMUR(cents(t.newPrice))}</b></span>
          </li>
        ))}
      </ul>
    </section>
  );
}
