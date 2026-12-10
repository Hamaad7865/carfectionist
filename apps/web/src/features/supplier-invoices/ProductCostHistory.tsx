"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ExternalLink, Eye, FileText, History } from "lucide-react";
import { InteractiveAreaChart } from "@/components/easyui/interactive-area-chart";
import {
  ExpandableDataRow,
  type DataRowItem,
} from "@/components/easyui/expandable-data-row";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { btn } from "@/components/ui/button";
import { formatMURRupees } from "@/lib/money";
import type { ProductCostHistoryRow } from "@/lib/supabase/queries/supplier-invoices";
import { getSupplierInvoiceCostHistoryAction } from "./actions";

export function ProductCostHistory({ productId, open }: { productId: string; open: boolean }) {
  const [rows, setRows] = useState<ProductCostHistoryRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [proof, setProof] = useState<ProductCostHistoryRow | null>(null);
  const asked = useRef(false);

  const load = useCallback(() => {
    setBusy(true);
    setError(null);
    getSupplierInvoiceCostHistoryAction(productId)
      .then((result) => (result.ok ? setRows(result.data ?? []) : setError(result.error)))
      .catch(() => setError("Could not load cost history."))
      .finally(() => setBusy(false));
  }, [productId]);

  useEffect(() => {
    if (!open || asked.current) return;
    asked.current = true;
    load();
  }, [open, load]);

  const items = useMemo<DataRowItem[]>(
    () =>
      (rows ?? []).map((row) => ({
        id: row.id,
        user: {
          name: row.supplierName ?? "Manual / unassigned",
          email: row.invoiceNumber ? `Invoice ${row.invoiceNumber}` : row.sourceType.replaceAll("_", " "),
        },
        status: row.newCost > row.oldCost ? "pending" : "active",
        statusLabel:
          row.newCost > row.oldCost ? "Increase" : row.newCost < row.oldCost ? "Decrease" : "Same cost",
        revenue: `${formatMURRupees(row.oldCost)} → ${formatMURRupees(row.newCost)}`,
        date: row.changedAt.slice(0, 10),
      })),
    [rows],
  );
  const byId = useMemo(() => new Map((rows ?? []).map((row) => [row.id, row])), [rows]);
  const chartData = useMemo(() => {
    const points = [...(rows ?? [])]
      .reverse()
      .map((row) => ({ date: Date.parse(row.changedAt), value: row.newCost }));
    return points.length ? { History: points } : null;
  }, [rows]);

  return (
    <div data-easyui-scope className="border-t border-line bg-card p-4 sm:px-5 sm:py-5">
      <div className="mb-4 flex items-center gap-2">
        <History size={15} className="text-brand" />
        <h3 className="text-[12px] font-extrabold uppercase tracking-[0.1em] text-th">Cost history</h3>
      </div>
      {busy && (
        <div className="space-y-3">
          <Skeleton className="h-40 rounded-xl" />
          {[0, 1].map((item) => <Skeleton key={item} className="h-14 rounded-xl" />)}
        </div>
      )}
      {!busy && error && (
        <div className="flex items-center justify-between rounded-[10px] border border-line bg-sub p-3 text-[12px] text-muted">
          <span>{error}</span>
          <button type="button" onClick={load} className="font-bold text-link hover:underline">Try again</button>
        </div>
      )}
      {!busy && !error && rows?.length === 0 && (
        <p className="rounded-[10px] border border-line bg-sub p-3 text-[12px] text-faint">
          No supplier-invoice cost changes yet. Reviewed changes will appear here with their proof.
        </p>
      )}
      {!busy && !error && rows && rows.length > 0 && (
        <div className="space-y-4">
          {chartData && (
            <div className="rounded-[12px] border border-line bg-card p-3">
              <InteractiveAreaChart
                data={chartData}
                defaultRange="History"
                title="Unit cost over time"
                height={210}
                formatValue={(value) => formatMURRupees(value)}
                formatAxisValue={(value) => formatMURRupees(value, 2)}
              />
            </div>
          )}
          <ExpandableDataRow
            items={items}
            headings={["Supplier / source", "Direction", "Old → new cost", "Approved"]}
            defaultExpandedIds={[]}
            renderExpanded={(item) => {
              const row = byId.get(item.id);
              if (!row) return null;
              return (
                <div className="grid gap-4 md:grid-cols-[1fr_auto] md:items-end">
                  <dl className="grid grid-cols-2 gap-x-5 gap-y-2 text-[11.5px]">
                    <dt className="text-muted">Approved by</dt>
                    <dd className="text-right font-semibold text-body">{row.changedBy ?? "System"}</dd>
                    <dt className="text-muted">Proof</dt>
                    <dd className="text-right font-semibold text-body">{row.invoiceNumber ?? "Not linked"}</dd>
                    <dt className="text-muted">Source</dt>
                    <dd className="text-right font-semibold text-body">{row.sourceType.replaceAll("_", " ")}</dd>
                  </dl>
                  <div className="flex flex-wrap items-center gap-2 md:justify-end">
                    {row.proofUrl && (
                      <button type="button" onClick={() => setProof(row)} className={btn("quiet", "sm")}>
                        <Eye size={13} /> View proof
                      </button>
                    )}
                    {row.sourceId && row.sourceType === "supplier_invoice" && (
                      <Link href={`/purchases/invoices/${row.sourceId}`} className={btn("quiet", "sm")}>
                        Open invoice <ExternalLink size={13} />
                      </Link>
                    )}
                  </div>
                </div>
              );
            }}
          />
        </div>
      )}

      <Sheet open={proof != null} onOpenChange={(nextOpen) => !nextOpen && setProof(null)}>
        <SheetContent className="bg-card text-body sm:max-w-xl" side="right">
          <SheetHeader className="pr-10">
            <SheetTitle className="text-ink">Supplier invoice proof</SheetTitle>
            <SheetDescription className="text-muted">
              {proof?.invoiceNumber ? `Invoice ${proof.invoiceNumber}` : "Recorded supplier document"}
            </SheetDescription>
          </SheetHeader>
          <div className="min-h-0 flex-1 overflow-auto border-t border-line bg-band p-3">
            {!proof?.proofUrl ? (
              <div className="grid h-full place-items-center text-[12px] text-faint">
                <FileText size={22} /> Proof preview unavailable.
              </div>
            ) : proof.proofUrl.match(/\.pdf(?:\?|$)/i) ? (
              <iframe src={proof.proofUrl} title="Supplier invoice proof PDF" className="h-full min-h-[640px] w-full rounded-[10px] border border-line bg-white" />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={proof.proofUrl} alt="Supplier invoice proof" className="mx-auto h-auto max-w-full rounded-[10px] bg-white" />
            )}
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
