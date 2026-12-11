"use client";

import { useEffect, useMemo, useState } from "react";
import { ClipboardCheck } from "lucide-react";
import { MatchDiffRow } from "@/components/easyui-style/match-diff-row";
import { StatusPill } from "@/components/easyui-style/status-pill";
import { TONE_SOFT } from "@/components/easyui-style/tone";
import { matchBillToPo, rankPurchaseOrders, type BillLine } from "@/lib/purchasing/po-match";
import { cn } from "@/lib/utils";
import { loadSupplierPurchaseOrdersAction, type OpenPurchaseOrder } from "./actions";

const STATUS_TEXT: Record<string, string> = { ordered: "Ordered", partially_received: "Part-received", received: "Received" };

/**
 * Finds the supplier's purchase orders, picks the one that fits this bill best, and shows line by line where
 * the bill and the order agree: quantity ordered, quantity received into stock, quantity and price billed.
 * Nothing here blocks the bill: it is a prompt to look before paying.
 */
export function PoMatchPanel({
  supplierId,
  lines,
  purchaseOrderId,
  onChange,
  productNames,
}: {
  supplierId: string;
  lines: BillLine[];
  purchaseOrderId: string | null;
  onChange: (id: string | null) => void;
  productNames: Map<string, string>;
}) {
  const [orders, setOrders] = useState<OpenPurchaseOrder[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  // the choice the person made (or cleared) themself: the automatic pick never overrides it
  const [touched, setTouched] = useState(purchaseOrderId != null);

  useEffect(() => {
    let live = true;
    // the supplier changed: forget the old supplier's orders until the new ones arrive
    queueMicrotask(() => {
      if (live) setOrders(null);
    });
    if (!supplierId) return () => { live = false; };
    loadSupplierPurchaseOrdersAction(supplierId)
      .then((res) => {
        if (!live) return;
        if (res.ok) {
          setOrders(res.data);
          setError(null);
        } else {
          setError(res.error);
          setOrders([]);
        }
      })
      .catch(() => {
        if (!live) return;
        setError("Could not look up purchase orders. Reload the page and try again.");
        setOrders([]);
      });
    return () => { live = false; };
  }, [supplierId]);

  const ranked = useMemo(
    () => (orders ? rankPurchaseOrders(lines, orders.map((o) => ({ id: o.id, reference: o.reference, status: o.status, date: o.date, lines: o.lines }))) : []),
    [orders, lines],
  );
  // A leftover id (the supplier was corrected, the order was cancelled or fell out of the list) must not stay
  // linked invisibly: once the orders are known, drop an id that is not one of them.
  useEffect(() => {
    if (orders && purchaseOrderId && !orders.some((o) => o.id === purchaseOrderId)) onChange(null);
  }, [orders, purchaseOrderId, onChange]);
  // Pick the best fit once the orders are known, unless the person already chose.
  useEffect(() => {
    if (!orders || touched || purchaseOrderId || !ranked[0]) return;
    onChange(ranked[0].po.id);
  }, [orders, ranked, touched, purchaseOrderId, onChange]);

  const selected = orders?.find((o) => o.id === purchaseOrderId) ?? null;
  const match = useMemo(
    () => (selected ? matchBillToPo(lines, { id: selected.id, reference: selected.reference, status: selected.status, date: selected.date, lines: selected.lines }) : null),
    [selected, lines],
  );

  if (!supplierId) return null;
  return (
    <section className="rounded-3xl border border-line bg-card p-5 sm:p-6" aria-labelledby="po-heading">
      <p className="text-[11px] font-extrabold uppercase tracking-[0.14em] text-link">The order</p>
      <h2 id="po-heading" className="mt-1.5 flex items-center gap-2 font-display text-[21px] font-bold text-ink">
        <ClipboardCheck size={20} aria-hidden /> Does the bill match what you ordered?
      </h2>

      {orders == null ? (
        <p role="status" className="mt-3 text-[13px] text-muted">Looking for this supplier&apos;s purchase orders…</p>
      ) : orders.length === 0 ? (
        <p role="status" className="mt-3 text-[13px] text-muted">
          {error ?? "This supplier has no open purchase order, so there is nothing to check the bill against."}
        </p>
      ) : (
        <>
          <label className="mt-3 block max-w-[460px]">
            <span className="mb-1.5 block text-[11px] font-bold uppercase tracking-wide text-faint">Purchase order</span>
            <select
              className="h-11 w-full rounded-[11px] border border-line-2 bg-sub px-3 text-[13.5px] text-ink outline-none focus:border-brand"
              value={purchaseOrderId ?? ""}
              onChange={(event) => {
                setTouched(true);
                onChange(event.target.value || null);
              }}
            >
              <option value="">No purchase order for this bill</option>
              {orders.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.reference || "Order"} · {o.date ?? "no date"} · {STATUS_TEXT[o.status] ?? o.status}
                  {o.billedCount ? ` · already billed ${o.billedCount}×` : ""}
                </option>
              ))}
            </select>
          </label>

          {selected && selected.billedCount > 0 && (
            <p className={cn("mt-3 rounded-xl px-3.5 py-2.5 text-[13px]", TONE_SOFT.warn)}>
              {selected.billedCount === 1 ? "Another confirmed bill is" : `${selected.billedCount} confirmed bills are`} already matched to this order. If this is a second delivery that is fine; if not, check it is not billed twice.
            </p>
          )}

          {match && (
            <>
              <p className="mt-4 flex flex-wrap items-center gap-2 text-[13px] text-body">
                {match.clean ? (
                  <StatusPill tone="good">Everything agrees with the order</StatusPill>
                ) : (
                  <>
                    <StatusPill tone={match.counts.error ? "bad" : "warn"}>
                      {match.counts.error + match.counts.warn + match.counts.info} {match.counts.error + match.counts.warn + match.counts.info === 1 ? "line differs" : "lines differ"}
                    </StatusPill>
                    <span>Differences are underlined. They do not stop you confirming.</span>
                  </>
                )}
              </p>
              <ul className="mt-3 overflow-hidden rounded-2xl border border-line">
                {match.lines.map((m) => {
                  const line = lines.find((l) => l.id === m.billLineId);
                  return <MatchDiffRow key={m.billLineId} match={m} name={(line?.productId && productNames.get(line.productId)) || line?.description || "Line"} />;
                })}
              </ul>
              {match.unbilled.length > 0 && (
                <div className="mt-3 rounded-2xl bg-sub px-4 py-3 text-[13px] text-body">
                  <p className="font-bold text-ink">Ordered but not on this bill</p>
                  <ul className="mt-1 list-disc pl-5">
                    {match.unbilled.map((l) => (
                      <li key={l.id}>{l.name}: {l.qtyOrdered} ordered, {l.qtyReceived} received</li>
                    ))}
                  </ul>
                </div>
              )}
              <p className="mt-3 text-[12px] text-muted">Confirming marks this order as invoiced.</p>
            </>
          )}
        </>
      )}
    </section>
  );
}
