"use client";

import { Tag } from "lucide-react";
import { formatMUR } from "@/lib/money";
import { ROUNDING_STEPS, type PriceOverride, type PriceRow, type RoundingStep } from "@/lib/pricing/suggest";
import { cn } from "@/lib/utils";
import { inputCls } from "@/components/ui/form";

const rs = (n: number) => formatMUR(Math.round(n * 100));

/**
 * After the cost step: the products that would sell under the target margin at their new cost, with a rounded
 * price that brings each back. Ticked prices are written when the bill is confirmed (and a price tag is queued).
 * Selling prices are VAT-exclusive here, like everywhere in the catalogue.
 */
export function PricingStep({
  rows,
  target,
  overrides,
  onChange,
  canEdit,
}: {
  rows: PriceRow[];
  target: number;
  overrides: Record<string, PriceOverride>;
  onChange: (productId: string, patch: PriceOverride) => void;
  canEdit: boolean;
}) {
  if (rows.length === 0) return null;
  return (
    <section className="overflow-hidden rounded-3xl border border-line bg-card" aria-labelledby="pricing-heading">
      <div className="p-5 pb-4 sm:p-6 sm:pb-4">
        <p className="text-[11px] font-extrabold uppercase tracking-[0.14em] text-link">The prices</p>
        <h2 id="pricing-heading" className="mt-1.5 flex items-center gap-2 font-display text-[21px] font-bold text-ink">
          <Tag size={19} aria-hidden /> {rows.length} {rows.length === 1 ? "product falls" : "products fall"} under your {target.toFixed(0)}% margin
        </h2>
        <p className="mt-1.5 max-w-[560px] text-[13.5px] leading-6 text-muted">
          At the new cost these would sell for less profit than you want. The price in each row brings it back, rounded up. Ticked prices change when you confirm, and a price tag is queued to print.
        </p>
      </div>
      <ul>
        {rows.map((r) => (
          <li key={r.productId} className="flex flex-wrap items-center gap-x-5 gap-y-3 border-t border-line px-5 py-4 sm:px-6">
            <input
              type="checkbox"
              className="size-5 accent-[var(--color-link)]"
              checked={r.on}
              disabled={!canEdit}
              aria-label={`Change the selling price of ${r.name}`}
              onChange={(e) => onChange(r.productId, { on: e.target.checked })}
            />
            <div className="min-w-0 flex-1 basis-[220px]">
              <p className="truncate text-[14px] font-extrabold text-ink">{r.name}</p>
              <p className="num mt-0.5 text-[12px] text-muted">
                Cost {rs(r.newCost)} · price {rs(r.currentPriceExVat)} (no VAT) is a <b className="text-warn-ink">{r.currentMarginPct?.toFixed(1)}%</b> margin
              </p>
            </div>
            <label className="flex items-center gap-2 text-[12px] font-bold text-muted">
              Round up to
              <select
                className={cn(inputCls, "!h-10 !w-[84px]")}
                value={overrides[r.productId]?.step ?? r.step}
                disabled={!canEdit}
                onChange={(e) => onChange(r.productId, { step: Number(e.target.value) as RoundingStep, priceText: undefined })}
              >
                {ROUNDING_STEPS.map((s) => <option key={s} value={s}>Rs {s}</option>)}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-[12px] font-bold text-muted">
              {r.inclusiveVatPct != null ? "New shelf price (with VAT)" : "New price (no VAT)"}
              <input
                className={cn(inputCls, "num !h-10 !w-[130px] text-right", r.typedInvalid && "border-rose")}
                inputMode="decimal"
                disabled={!canEdit}
                aria-invalid={r.typedInvalid}
                aria-describedby={r.typedInvalid ? `price-err-${r.productId}` : undefined}
                value={overrides[r.productId]?.priceText || (r.inclusiveVatPct != null ? (r.suggestedStoredGross ?? r.suggestedPriceExVat) : r.suggestedPriceExVat).toFixed(2)}
                onChange={(e) => onChange(r.productId, { priceText: e.target.value })}
              />
              {r.typedInvalid && <span id={`price-err-${r.productId}`} role="alert" className="text-[11.5px] font-bold text-bad-ink">Not a number</span>}
            </label>
            <p className={cn("num min-w-[96px] text-right text-[12.5px] font-bold", r.chosenMarginPct >= target ? "text-good-ink" : "text-warn-ink")}>
              {r.chosenMarginPct.toFixed(1)}% margin
              <span className="block text-[11.5px] font-medium text-muted">+{rs(r.chosenPriceExVat - r.currentPriceExVat)}</span>
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}
