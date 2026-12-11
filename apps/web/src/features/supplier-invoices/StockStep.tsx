"use client";

import { PackagePlus, PackageMinus } from "lucide-react";
import { cn } from "@/lib/utils";
import { inputCls } from "@/components/ui/form";
import type { StockLocationOption } from "@/lib/supabase/queries/supplier-invoices";

/**
 * Opt-in: also move this bill's stock. For an invoice the stocked lines are received into a location you choose
 * (it goes through the purchase-order receipt, which also sets those products' catalogue cost to the bill's cost,
 * so their cost update is ticked for you). For a credit note it takes the stock back out (owner only).
 * OFF by default: a bill with no goods behind it, or goods that came on another order, never moves stock.
 */
export function StockStep({
  isCredit,
  lines,
  locations,
  enabled,
  blockedByOrder,
  locationId,
  onEnabled,
  onLocation,
  canMove,
}: {
  isCredit: boolean;
  lines: { name: string; qty: number }[];
  locations: StockLocationOption[];
  enabled: boolean;
  /** The bill is matched to a purchase order: that order is received from Purchase orders. */
  blockedByOrder: boolean;
  locationId: string;
  onEnabled: (on: boolean) => void;
  onLocation: (id: string) => void;
  canMove: boolean;
}) {
  if (lines.length === 0) return null;
  if (blockedByOrder) {
    return (
      <section className="rounded-3xl border border-line bg-card p-5 sm:p-6" aria-labelledby="stock-heading">
        <p className="text-[11px] font-extrabold uppercase tracking-[0.14em] text-link">The stock</p>
        <h2 id="stock-heading" className="mt-1.5 font-display text-[21px] font-bold text-ink">Stock comes in on the purchase order</h2>
        <p className="mt-2 max-w-[560px] text-[13.5px] leading-6 text-muted">This bill is matched to a purchase order. Receive the goods from Purchase orders (Receive), so they are not counted twice. Choose &quot;No purchase order for this bill&quot; above if the goods did not come on that order.</p>
      </section>
    );
  }
  const Icon = isCredit ? PackageMinus : PackagePlus;
  return (
    <section className="rounded-3xl border border-line bg-card p-5 sm:p-6" aria-labelledby="stock-heading">
      <p className="text-[11px] font-extrabold uppercase tracking-[0.14em] text-link">The stock</p>
      <h2 id="stock-heading" className="mt-1.5 flex items-center gap-2 font-display text-[21px] font-bold text-ink">
        <Icon size={19} aria-hidden /> {isCredit ? "Take this stock back out?" : "Also receive this stock?"}
      </h2>
      <label className={cn("mt-3 flex min-h-11 items-start gap-3 text-[13.5px] text-body", canMove ? "cursor-pointer" : "opacity-60")}>
        <input type="checkbox" className="mt-0.5 size-5 accent-[var(--color-link)]" checked={enabled} disabled={!canMove} onChange={(e) => onEnabled(e.target.checked)} />
        <span>
          <b className="text-ink">{isCredit ? "Yes, these goods went back to the supplier." : "Yes, these goods are in the shop now."}</b>
          <span className="mt-0.5 block text-[12.5px] text-muted">
            {canMove
              ? isCredit
                ? "One stock movement out per product. Leave this off if the stock was already taken out another way."
                : "One stock movement in per product, through a purchase-order receipt. Leave this off if you already received it on a purchase order."
              : isCredit
                ? "Only the owner can take stock out."
                : "Only an owner or manager can receive stock."}
          </span>
        </span>
      </label>
      {enabled && canMove && (
        <div className="mt-3 flex flex-col gap-3">
          <label className="block max-w-[320px]">
            <span className="mb-1.5 block text-[11px] font-bold uppercase tracking-wide text-faint">{isCredit ? "Take it out of" : "Put it in"}</span>
            <select className={cn(inputCls, "!h-11")} value={locationId} onChange={(e) => onLocation(e.target.value)}>
              <option value="">Choose a location</option>
              {locations.map((l) => <option key={l.id} value={l.id}>{l.name}{l.isDefault ? " (shop)" : ""}</option>)}
            </select>
          </label>
          <ul className="max-w-[460px] divide-y divide-line rounded-2xl border border-line text-[13px]">
            {lines.map((l) => (
              <li key={l.name} className="flex items-center justify-between gap-3 px-3.5 py-2">
                <span className="truncate text-body">{l.name}</span>
                <span className="num font-bold text-ink">{isCredit ? "-" : "+"}{l.qty}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
