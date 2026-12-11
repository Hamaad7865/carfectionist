"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { ChevronDown, Loader2, Search } from "lucide-react";
import { StatusPill } from "@/components/easyui-style/status-pill";
import { formatMUR } from "@/lib/money";
import type { ProductFlag, ProductRow } from "@/lib/pnl/model";
import type { ProductDrill } from "@/lib/supabase/queries/pnl";
import { cn } from "@/lib/utils";
import { getProductDrillAction } from "./actions";
import { pctLabel } from "./format";

type SortKey = "profit" | "revenue" | "margin" | "units";
type View = "all" | "attention" | "pareto";

const FLAG_TEXT: Record<ProductFlag, { label: string; tone: "bad" | "warn" | "info" }> = {
  negative: { label: "Sold at a loss", tone: "bad" },
  below_target: { label: "Under target margin", tone: "warn" },
  no_cost: { label: "No cost on record", tone: "info" },
};

function SortBtn({ k, sort, onSort, children }: { k: SortKey; sort: SortKey; onSort: (k: SortKey) => void; children: string }) {
  return (
    <button type="button" onClick={() => onSort(k)} aria-pressed={sort === k} className={cn("min-h-9 rounded-lg px-2 text-[11px] font-extrabold uppercase tracking-[0.08em]", sort === k ? "text-link" : "text-th hover:text-ink")}>
      {children}{sort === k ? " ↓" : ""}
    </button>
  );
}

const sortValue = (row: ProductRow, key: SortKey): number => {
  switch (key) {
    case "profit": return row.profitCents ?? -Infinity;
    case "revenue": return row.revenueCents;
    case "margin": return row.marginPct ?? -Infinity;
    case "units": return row.units;
  }
};

export function ProductsTab({
  rows,
  from,
  to,
  targetPct,
  discountAdjustmentCents,
  revenueCents,
}: {
  rows: ProductRow[];
  from: string;
  to: string;
  targetPct: number;
  discountAdjustmentCents: number;
  revenueCents: number;
}) {
  const [view, setView] = useState<View>("all");
  const [sort, setSort] = useState<SortKey>("profit");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [drill, setDrill] = useState<Record<string, ProductDrill | "error">>({});
  const [pending, start] = useTransition();

  const attention = rows.filter((r) => r.flags.length > 0);
  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return rows
      .filter((r) => (view === "attention" ? r.flags.length > 0 : true))
      .filter((r) => !needle || `${r.name} ${r.sku ?? ""} ${r.brand ?? ""} ${r.category ?? ""}`.toLowerCase().includes(needle))
      .sort((a, b) => sortValue(b, sort) - sortValue(a, sort));
  }, [rows, view, sort, query]);

  // "80% of the profit comes from N products"
  const top = rows.filter((r) => r.cumulativeShare != null);
  const eighty = top.findIndex((r) => (r.cumulativeShare ?? 0) >= 80) + 1;
  const maxProfit = Math.max(1, ...rows.map((r) => Math.abs(r.profitCents ?? 0)));

  function toggle(row: ProductRow) {
    if (open === row.key) return setOpen(null);
    setOpen(row.key);
    if (!row.productId || (drill[row.key] && drill[row.key] !== "error")) return;
    const productId = row.productId;
    start(async () => {
      const res = await getProductDrillAction({ productId, from, to });
      setDrill((cur) => ({ ...cur, [row.key]: res.ok ? res.data : "error" }));
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="Which products" className="inline-flex gap-1 rounded-xl bg-sub p-1">
          {([
            ["all", `All (${rows.length})`],
            ["attention", `Need a look (${attention.length})`],
            ["pareto", "Biggest earners"],
          ] as const).map(([id, label]) => (
            <button key={id} type="button" aria-pressed={view === id} onClick={() => setView(id)} className={cn("min-h-10 rounded-[9px] px-3.5 text-[13px] font-bold", view === id ? "bg-card text-ink shadow-[0_1px_3px_rgba(15,23,32,0.12)]" : "text-muted hover:text-ink")}>
              {label}
            </button>
          ))}
        </div>
        <label className="flex h-11 min-w-[240px] items-center gap-2 rounded-xl border border-line-2 bg-sub px-3.5 focus-within:border-link">
          <Search size={15} aria-hidden className="text-muted" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search products" placeholder="Search product, brand or category" className="min-w-0 flex-1 bg-transparent text-[13px] font-medium text-ink outline-none placeholder:text-muted" />
        </label>
      </div>

      {view === "pareto" && top.length > 0 && (
        <p className="rounded-2xl bg-info-soft px-4 py-3 text-[13.5px] text-info-ink">
          <b>{eighty} {eighty === 1 ? "product makes" : "products make"}</b> 80% of this month&apos;s profit. The bar under each name is the running share.
        </p>
      )}

      <div className="@container pnl-rise rounded-2xl border border-line bg-card shadow-[0_1px_2px_rgba(16,24,40,0.04)] overflow-hidden">
        <div className="hidden grid-cols-[minmax(200px,2fr)_64px_112px_112px_116px_76px] items-center gap-3 border-b border-line bg-sub px-5 py-1 @[760px]:grid">
          <span className="text-[11px] font-extrabold uppercase tracking-[0.08em] text-th">Product</span>
          <span className="text-right"><SortBtn k="units" sort={sort} onSort={setSort}>Units</SortBtn></span>
          <span className="text-right"><SortBtn k="revenue" sort={sort} onSort={setSort}>Sales</SortBtn></span>
          <span className="text-right text-[11px] font-extrabold uppercase tracking-[0.08em] text-th">Cost</span>
          <span className="text-right"><SortBtn k="profit" sort={sort} onSort={setSort}>Profit</SortBtn></span>
          <span className="text-right"><SortBtn k="margin" sort={sort} onSort={setSort}>Margin</SortBtn></span>
        </div>
        {visible.length === 0 ? (
          <p className="px-6 py-14 text-center text-[13.5px] text-muted">
            {rows.length === 0 ? "No sales this month." : view === "attention" ? "Nothing needs a look. Every product with a known cost kept its margin." : "No product matches the search."}
          </p>
        ) : (
          <ul>
            {visible.map((row) => {
              const isOpen = open === row.key;
              const d = drill[row.key];
              return (
                <li key={row.key} className="border-b border-line last:border-b-0">
                  <button type="button" aria-expanded={isOpen} onClick={() => toggle(row)} className="grid w-full min-h-[64px] grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 px-4 py-3 text-left transition-colors hover:bg-sub focus-visible:bg-sub @[760px]:grid-cols-[minmax(200px,2fr)_64px_112px_112px_116px_76px] @[760px]:px-5">
                    <span className="min-w-0">
                      <span className="flex items-center gap-2">
                        <ChevronDown size={15} aria-hidden className={cn("shrink-0 text-faint transition-transform motion-reduce:transition-none", isOpen && "rotate-180")} />
                        <span className="truncate text-[14px] font-extrabold text-ink">{row.name}</span>
                      </span>
                      <span className="mt-0.5 block truncate pl-[23px] text-[12px] text-muted">{[row.sku, row.brand, row.category].filter(Boolean).join(" · ") || (row.kind === "service" ? "Service" : " ")}</span>
                      {row.flags.length > 0 && (
                        <span className="mt-1.5 flex flex-wrap gap-1.5 pl-[23px]">
                          {row.flags.map((f) => <StatusPill key={f} tone={FLAG_TEXT[f].tone} dot={false} className="!h-6 !text-[11px]">{FLAG_TEXT[f].label}</StatusPill>)}
                        </span>
                      )}
                      {view === "pareto" && row.cumulativeShare != null && (
                        <span className="mt-2 block pl-[23px]" aria-label={`Running share ${row.cumulativeShare.toFixed(0)} percent`}>
                          <span className="block h-1.5 overflow-hidden rounded bg-band"><span className="block h-full rounded bg-brand" style={{ width: `${row.cumulativeShare}%` }} /></span>
                          <span className="num mt-0.5 block text-[11px] text-muted">{row.profitShare?.toFixed(1)}% of profit · running {row.cumulativeShare.toFixed(0)}%</span>
                        </span>
                      )}
                    </span>
                    <span className="num hidden text-right text-[13px] text-body @[760px]:block">{row.units.toLocaleString("en-US", { maximumFractionDigits: 3 })}</span>
                    <span className="num hidden text-right text-[13px] text-body @[760px]:block">{formatMUR(row.revenueCents)}</span>
                    <span className="num hidden text-right text-[13px] text-body @[760px]:block">{row.costCents == null ? "-" : formatMUR(row.costCents)}</span>
                    <span className="text-right">
                      <span className={cn("num block text-[14px] font-extrabold", row.profitCents == null ? "text-muted" : row.profitCents < 0 ? "text-bad-ink" : "text-ink")}>{row.profitCents == null ? "Unknown" : formatMUR(row.profitCents)}</span>
                      <span className="num block text-[11.5px] text-muted @[760px]:hidden">Sales {formatMUR(row.revenueCents)} · {row.units}</span>
                      {row.profitCents != null && <span className="mt-1 hidden h-1 rounded bg-band @[760px]:block" aria-hidden><span className={cn("block h-full rounded", row.profitCents < 0 ? "bg-rose" : "bg-brand")} style={{ width: `${Math.max(3, (Math.abs(row.profitCents) / maxProfit) * 100)}%` }} /></span>}
                    </span>
                    <span className={cn("num hidden text-right text-[13px] font-semibold @[760px]:block", row.marginPct != null && row.marginPct < targetPct ? "text-warn-ink" : "text-body")}>{pctLabel(row.marginPct)}</span>
                  </button>
                  {isOpen && (
                    <div className="border-t border-line bg-sub px-5 py-4">
                      {!row.productId ? (
                        <p className="text-[13px] text-muted">{row.key === "job-materials" ? "Stock used on jobs is charged to the invoice of each job. There is no single product to open." : "These lines were typed by hand without a catalogue product, so there is no cost history to show. Add the product to the catalogue to see its profit."}</p>
                      ) : !d ? (
                        <p className="flex items-center gap-2 text-[13px] text-muted"><Loader2 size={14} className="animate-spin motion-reduce:animate-none" aria-hidden /> {pending ? "Loading…" : "Opening…"}</p>
                      ) : d === "error" ? (
                        <p role="alert" className="text-[13px] text-bad-ink">Could not load the detail. Close this row and open it again.</p>
                      ) : (
                        <div className="grid gap-5 lg:grid-cols-2">
                          <div>
                            <h4 className="text-[12px] font-extrabold uppercase tracking-[0.08em] text-th">Sold on these invoices</h4>
                            {d.invoices.length === 0 ? <p className="mt-2 text-[13px] text-muted">No invoice lines found.</p> : (
                              <ul className="mt-2 divide-y divide-line text-[13px]">
                                {d.invoices.map((inv) => (
                                  <li key={inv.id + inv.date + inv.qty} className="flex items-center justify-between gap-3 py-2">
                                    <Link href={`/sales/${inv.id}`} className="min-w-0 truncate font-bold text-link hover:underline">{inv.number ?? "Draft"}{inv.kind === "credit_note" ? " (credit)" : ""}</Link>
                                    <span className="num text-muted">{inv.date}</span>
                                    <span className="num text-body">×{inv.qty}</span>
                                    <span className="num font-bold text-ink">{formatMUR(inv.netCents)}</span>
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                          <div>
                            <h4 className="text-[12px] font-extrabold uppercase tracking-[0.08em] text-th">What the supplier charged</h4>
                            {d.costHistory.length === 0 ? <p className="mt-2 text-[13px] text-muted">No cost change has been recorded from a supplier bill yet.</p> : (
                              <ul className="mt-2 divide-y divide-line text-[13px]">
                                {d.costHistory.map((h) => (
                                  <li key={h.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 py-2">
                                    <span className="num text-muted">{h.changedAt.slice(0, 10)}</span>
                                    <span className="num font-semibold text-ink">{formatMUR(Math.round(h.oldCost * 100))} → {formatMUR(Math.round(h.newCost * 100))}</span>
                                    {h.billId ? <Link href={`/purchases/invoices/${h.billId}`} className="font-bold text-link hover:underline">{h.supplierName ?? "Supplier"} · {h.billNumber ?? "bill"}</Link> : <span className="text-muted">{h.supplierName ?? "Typed in"}</span>}
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
            {discountAdjustmentCents !== 0 && view !== "attention" && (
              <li className="flex items-center justify-between gap-3 border-t border-line bg-sub px-5 py-3.5 text-[13px]">
                <span className="text-body"><b>Discounts on whole invoices, and rounding</b><span className="block text-[12px] text-muted">So the product lines add up to the {formatMUR(revenueCents)} of sales.</span></span>
                <span className="num font-extrabold text-ink">{formatMUR(discountAdjustmentCents)}</span>
              </li>
            )}
          </ul>
        )}
      </div>
    </div>
  );
}
