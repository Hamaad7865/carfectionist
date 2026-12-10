"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowUpRight, FileScan, Plus } from "lucide-react";
import { StatCard, StatGrid } from "@/components/easyui/stat-card";
import { AnimatedTabs } from "@/components/easyui/animated-tabs";
import {
  DataTable,
  DataTableContent,
  DataTablePagination,
  DataTableToolbar,
  type ColumnDef,
} from "@/components/ui/advanced-data-table";
import { Badge } from "@/components/ui/badge";
import { btn } from "@/components/ui/button";
import { formatMUR } from "@/lib/money";
import type {
  SupplierInvoiceListData,
  SupplierInvoiceListRow,
  SupplierInvoiceStatus,
} from "@/lib/supabase/queries/supplier-invoices";

const STATUS_LABELS: Record<SupplierInvoiceStatus, string> = {
  processing: "Reading",
  needs_review: "Needs review",
  confirmed: "Confirmed",
  rejected: "Not an invoice",
  failed: "Failed",
  discarded: "Discarded",
};

const STATUS_CLASS: Record<SupplierInvoiceStatus, string> = {
  processing: "text-link border-[rgba(43,140,255,0.25)] bg-[rgba(43,140,255,0.08)]",
  needs_review: "text-amber-ink border-[rgba(245,166,35,0.3)] bg-[rgba(245,166,35,0.09)]",
  confirmed: "text-mint border-[rgba(13,167,124,0.28)] bg-[rgba(13,167,124,0.08)]",
  rejected: "text-rose border-[rgba(214,59,80,0.25)] bg-[rgba(214,59,80,0.08)]",
  failed: "text-rose border-[rgba(214,59,80,0.25)] bg-[rgba(214,59,80,0.08)]",
  discarded: "text-muted border-line-2 bg-sub",
};

function StatusBadge({ status }: { status: SupplierInvoiceStatus }) {
  return (
    <Badge appearance="muted" size="sm" className={`border ${STATUS_CLASS[status]}`}>
      {STATUS_LABELS[status]}
    </Badge>
  );
}

const columns: ColumnDef<SupplierInvoiceListRow>[] = [
  {
    id: "supplier",
    header: "Supplier",
    width: "22%",
    accessorFn: (row) => row.supplierName ?? "Unmatched supplier",
    cell: ({ row }) => (
      <div className="min-w-0">
        <p className="truncate text-[13px] font-bold text-body">{row.supplierName ?? "Unmatched supplier"}</p>
        <p className="truncate text-[11px] text-faint">
          {row.invoiceNumber ? `Invoice ${row.invoiceNumber}` : row.documentType?.replaceAll("_", " ") ?? "Awaiting extraction"}
        </p>
      </div>
    ),
  },
  {
    id: "date",
    header: "Invoice date",
    width: "13%",
    priority: "low",
    accessorFn: (row) => row.invoiceDate ?? "",
    cell: ({ row }) => <span className="num text-muted">{row.invoiceDate ?? "—"}</span>,
  },
  {
    id: "status",
    header: "Status",
    width: "16%",
    accessorFn: (row) => row.status,
    cell: ({ row }) => <StatusBadge status={row.status} />,
  },
  {
    id: "lines",
    header: "Lines",
    width: "9%",
    align: "right",
    accessorFn: (row) => row.lineCount,
    cell: ({ row }) => <span className="num text-muted">{row.lineCount}</span>,
  },
  {
    id: "increase",
    header: "Cost change",
    width: "16%",
    align: "right",
    accessorFn: (row) => row.averageIncreasePct ?? -Infinity,
    cell: ({ row }) =>
      row.averageIncreasePct == null ? (
        <span className="text-faint">—</span>
      ) : (
        <span className="num font-bold text-amber-ink">
          +{row.averageIncreasePct.toFixed(1)}%
        </span>
      ),
  },
  {
    id: "total",
    header: "Bill total",
    width: "16%",
    align: "right",
    accessorFn: (row) => row.totalCents ?? 0,
    cell: ({ row }) => (
      <span className="num font-bold text-ink">{row.totalCents == null ? "—" : formatMUR(row.totalCents)}</span>
    ),
  },
  {
    id: "open",
    header: "Open",
    width: "8%",
    align: "right",
    hideable: false,
    hideHeader: true,
    cell: () => <ArrowUpRight size={15} className="ml-auto text-faint" />,
  },
];

export function SupplierInvoicesPanel({
  data,
  readerConfigured,
}: {
  data: SupplierInvoiceListData;
  readerConfigured: boolean;
}) {
  const router = useRouter();
  const [tab, setTab] = useState("all");
  const filtered = useMemo(() => {
    if (tab === "review") return data.rows.filter((row) => row.status === "needs_review" || row.status === "failed");
    if (tab === "confirmed") return data.rows.filter((row) => row.status === "confirmed");
    if (tab === "other") return data.rows.filter((row) => !["needs_review", "failed", "confirmed"].includes(row.status));
    return data.rows;
  }, [data.rows, tab]);

  const count = (values: SupplierInvoiceStatus[]) =>
    data.rows.filter((row) => values.includes(row.status)).length;

  return (
    <div data-easyui-scope className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-brand">Purchases · proof desk</p>
          <h1 className="mt-1 font-display text-[24px] font-extrabold tracking-[-0.03em] text-ink">
            Supplier invoices
          </h1>
          <p className="mt-1 text-[12.5px] text-muted">
            Read the bill, review the match, then decide which catalogue costs should change.
          </p>
        </div>
        <Link href="/purchases/invoices/new" className={btn("primary", "lg")}>
          <Plus size={16} strokeWidth={2.5} />
          Scan invoice
        </Link>
      </div>

      {!readerConfigured && (
        <div className="flex items-start gap-3 rounded-[12px] border border-[rgba(245,166,35,0.28)] bg-[rgba(245,166,35,0.08)] px-4 py-3">
          <AlertTriangle size={16} className="mt-0.5 shrink-0 text-amber-ink" />
          <p className="text-[12px] leading-5 text-body">
            <strong>Reading engine not configured.</strong> Add <code className="font-mono text-[11px]">GEMINI_API_KEY</code>{" "}
            to the server environment before scanning. Existing reviews and proof files remain available.
          </p>
        </div>
      )}

      <StatGrid>
        <StatCard
          label="Invoices this month"
          value={data.stats.thisMonth}
          trend={[0, data.stats.thisMonth]}
          period="Current calendar month"
          format={(value) => Math.round(value).toString()}
          className="border border-line"
        />
        <StatCard
          label="Increases found"
          value={data.stats.increases}
          trend={[0, data.stats.increases]}
          period="Matched supplier lines"
          format={(value) => Math.round(value).toString()}
          color="var(--color-amber)"
          className="border border-line"
        />
        <StatCard
          label="Average increase"
          value={data.stats.averageIncreasePct ?? 0}
          trend={[0, data.stats.averageIncreasePct ?? 0]}
          period={data.stats.averageIncreasePct == null ? "No increases yet" : "Across increased lines"}
          format={(value) => `${value.toFixed(1)}%`}
          color="var(--color-rose)"
          goodWhen="down"
          className="border border-line"
        />
        <StatCard
          label="Awaiting review"
          value={data.stats.awaitingReview}
          trend={[0, data.stats.awaitingReview]}
          period="Ready or needs attention"
          format={(value) => Math.round(value).toString()}
          color="var(--color-brand)"
          goodWhen="down"
          className="border border-line"
        />
      </StatGrid>

      <div className="overflow-hidden rounded-[14px] border border-line bg-card">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-3 py-3 sm:px-4">
          <AnimatedTabs
            tabs={[
              { id: "all", label: "All", badge: data.rows.length },
              { id: "review", label: "Needs review", badge: count(["needs_review", "failed"]) },
              { id: "confirmed", label: "Confirmed", badge: count(["confirmed"]) },
              { id: "other", label: "Other", badge: count(["processing", "rejected", "discarded"]) },
            ]}
            activeTab={tab}
            onChange={setTab}
            renderContent={false}
            variant="pill"
          />
          <span className="inline-flex items-center gap-1.5 text-[11.5px] text-faint">
            <FileScan size={14} /> Gemini 3.5 Flash Lite · review required
          </span>
        </div>

        <DataTable
          data={filtered}
          columns={columns}
          onRowClick={(row) => router.push(`/purchases/invoices/${row.id}`)}
          getSearchText={(row) =>
            [row.supplierName, row.invoiceNumber, row.status, row.error].filter(Boolean).join(" ")
          }
          defaultPageSize={12}
          renderCard={(row) => (
            <div className="min-w-0">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-bold text-body">{row.supplierName ?? "Unmatched supplier"}</p>
                  <p className="mt-0.5 truncate text-[11px] text-faint">
                    {row.invoiceNumber ? `Invoice ${row.invoiceNumber}` : row.lineCount ? `${row.lineCount} lines` : "Awaiting extraction"}
                  </p>
                </div>
                <StatusBadge status={row.status} />
              </div>
              <div className="mt-2 flex items-center justify-between gap-3 text-[12px]">
                <span className="text-muted">{row.invoiceDate ?? row.createdAt.slice(0, 10)}</span>
                <span className="num font-bold text-ink">{row.totalCents == null ? "—" : formatMUR(row.totalCents)}</span>
              </div>
            </div>
          )}
        >
          <DataTableToolbar searchPlaceholder="Search supplier invoice…" />
          <DataTableContent
            emptyTitle="No supplier invoices"
            emptyDescription="Scan a supplier bill to start a reviewed expense and cost update."
          />
          <DataTablePagination />
        </DataTable>
      </div>
    </div>
  );
}
