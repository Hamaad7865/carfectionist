"use client";

import Link from "next/link";
import { useRouter, usePathname } from "next/navigation";
import { useCallback, useEffect, useMemo } from "react";
import { PrefetchKind } from "next/dist/client/components/router-reducer/router-reducer-types";
import { ChevronRight, MessageSquareText } from "lucide-react";
import {
  DataTable,
  DataTableContent,
  DataTablePagination,
  DataTableToolbar,
  useDataTable,
  type ColumnDef,
} from "@/components/ui/advanced-data-table";
import { StatusPill } from "@/components/ui/StatusPill";
import { RowSendButton } from "@/features/documents/RowSendButton";
import { LinkedDocChips } from "@/features/documents/LinkedDocs";
import { BulkDeleteDrafts } from "./BulkDeleteDrafts";
import { createIntentPrefetcher, type IntentPrefetcher } from "./intent-prefetch";
import { formatMUR } from "@/lib/money";
import type { DocListRow } from "@/lib/supabase/queries/documents";
import { selectedDocumentsCsv } from "./documents-table-export";

// A draft opens in the editor (the detail page redirects there); anything issued peeks in a drawer.
const rowHref = (row: DocListRow) => (row.status === "draft" ? `/sales/${row.id}/edit` : `/sales/${row.id}`);
const rowDate = (row: DocListRow) => row.issue_date ?? row.created_at.slice(0, 10);
const rowTotalCents = (row: DocListRow) => Math.round(Number(row.total_incl) * 100);
const numberColor = (row: DocListRow) => (row.doc_type === "quote" ? "#6f5cd9" : "#1e6fe0");

// A DRAFT QUOTE can be sent — sending issues it. The customer has to read a price
// before they can agree to one, so the quotation travels first and is accepted
// after. Everything else still needs its number before it can go anywhere.
const canSend = (row: DocListRow) =>
  !!row.number || (row.doc_type === "quote" && row.status === "draft");

const searchText = (row: DocListRow) =>
  [
    row.number ?? "Draft",
    row.customerName,
    row.comment,
    row.status.replaceAll("_", " "),
    row.methodLabel,
    rowDate(row),
    row.total_incl,
    formatMUR(rowTotalCents(row)),
    row.voidReason,
    row.archivedReason,
    row.archivedNote,
    ...(row.links ?? []).map((l) => l.number),
  ]
    .filter(Boolean)
    .join(" ");

function DocumentFlags({ row }: { row: DocListRow }) {
  return (
    <>
      {row.hasDiscount && (
        <span className="rounded-[5px] bg-[rgba(245,166,35,0.16)] px-1.5 py-0.5 text-[9.5px] font-bold uppercase tracking-wide text-amber-ink">
          Disc
        </span>
      )}
      {row.archivedReason && (
        <span className="rounded-[5px] bg-shade/[0.07] px-1.5 py-0.5 text-[9.5px] font-bold uppercase tracking-wide text-faint">
          {row.archivedReason}
        </span>
      )}
    </>
  );
}

function DocumentNotes({ row }: { row: DocListRow }) {
  return (
    <>
      {row.comment && (
        <span className="mt-0.5 flex min-w-0 items-start gap-1 text-[11px] text-faint" title={row.comment}>
          <MessageSquareText size={11} className="mt-px shrink-0" />
          <span className="truncate">{row.comment}</span>
        </span>
      )}
      {row.voidReason && (
        <span className="mt-0.5 block truncate text-[11px] text-rose" title={row.voidReason}>
          Voided — {row.voidReason}
        </span>
      )}
      {row.archivedNote && (
        <span className="mt-0.5 block truncate text-[11px] text-rose" title={row.archivedNote}>
          Cancelled — {row.archivedNote}
        </span>
      )}
    </>
  );
}

function DocumentCard({ row }: { row: DocListRow }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <Link href={rowHref(row)} className="num text-[13px] font-bold" style={{ color: numberColor(row) }}>
            {row.number ?? "Draft"}
          </Link>
          <StatusPill status={row.status} />
          <DocumentFlags row={row} />
        </div>
        <div className="mt-1 truncate text-[13px] font-semibold text-body">{row.customerName ?? "—"}</div>
        <div className="mt-0.5 text-[11.5px] text-muted">
          {rowDate(row)}
          {row.methodLabel ? ` · ${row.methodLabel}` : ""}
        </div>
        <DocumentNotes row={row} />
        <LinkedDocChips selfType={row.doc_type} links={row.links} />
      </div>
      <div className="flex shrink-0 flex-col items-end gap-2">
        <div className="num text-[14px] font-bold text-ink-strong">{formatMUR(rowTotalCents(row))}</div>
        {canSend(row) && <RowSendButton documentId={row.id} />}
      </div>
    </div>
  );
}

function DocumentsSummary({ count, totalCents }: { count: number; totalCents: number }) {
  const { data, selectedRowIds } = useDataTable<DocListRow>();
  const selected = data.filter((row) => selectedRowIds.has(row.id));
  const selectedCents = selected.reduce((sum, row) => sum + rowTotalCents(row), 0);

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-0.5">
      <span>
        {count} document{count === 1 ? "" : "s"}
        {data.length < count ? ` · first ${data.length} shown` : ""}
      </span>
      {selected.length > 0 ? (
        <span className="text-[13px] font-bold text-body">
          Selected <span className="num text-ink-strong">{formatMUR(selectedCents)}</span>
        </span>
      ) : (
        <span className="text-[13px] font-bold text-body">
          Total <span className="num text-ink-strong">{formatMUR(totalCents)}</span>
        </span>
      )}
    </div>
  );
}

/** A slow or metered connection is not worth spending speculative renders on. */
function worthWarming(): boolean {
  const c = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  return !(c?.saveData || c?.effectiveType === "slow-2g" || c?.effectiveType === "2g");
}

/** Has a request for this document finished? The browser's own timing log is the only place a
 *  router.prefetch() leaves a trace of completing. If it can't tell (log full), the queue's
 *  give-up timer keeps it moving. */
function requestFinished(href: string): boolean {
  return performance
    .getEntriesByType("resource")
    .some((e) => e.name.includes(href) && (e as PerformanceResourceTiming).responseEnd > 0);
}

/** Once the list is up, quietly fetch the issued documents it is showing (top first, two at a time),
 *  so opening one is instant. Follows paging, search and sorting; pauses while a document is open. */
function WarmVisibleDocuments({ intent }: { intent: IntentPrefetcher }) {
  const { paginatedData } = useDataTable<DocListRow>();
  const pathname = usePathname();
  const key = paginatedData.filter((r) => r.status !== "draft").map(rowHref).join(",");
  const onList = pathname === "/sales";

  useEffect(() => {
    if (!key || !onList || !worthWarming()) return;
    // The page's own files already fill much of the default 250-entry timing log.
    performance.setResourceTimingBufferSize?.(600);
    intent.queue(key.split(","), { settled: requestFinished });
    return intent.stopQueue;
  }, [intent, key, onList]);
  return null;
}

function downloadSelected(rows: DocListRow[], selectedIds: string[]) {
  const blob = new Blob([selectedDocumentsCsv(rows, selectedIds)], {
    type: "text/csv;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `documents-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function DocumentsDataTable({
  rows,
  count,
  totalCents,
  archived,
}: {
  rows: DocListRow[];
  count: number;
  totalCents: number;
  archived: boolean;
}) {
  const router = useRouter();
  const openRow = useCallback((row: DocListRow) => router.push(rowHref(row)), [router]);
  // Rest the pointer on an issued document and its page is fetched before the click (drafts open
  // the editor, which is not worth a speculative render).
  const intent = useMemo(
    () => createIntentPrefetcher((href) => router.prefetch(href, { kind: PrefetchKind.FULL })),
    [router],
  );
  const onRowIntent = useCallback(
    (row: DocListRow | null, press: boolean) => {
      if (!row || row.status === "draft") return intent.cancel();
      if (press) intent.now(rowHref(row));
      else intent.soon(rowHref(row));
    },
    [intent],
  );
  useEffect(() => intent.cancel, [intent]);
  useEffect(() => intent.stopQueue, [intent]);

  const columns = useMemo<ColumnDef<DocListRow>[]>(
    () => [
      {
        id: "number",
        header: "Number",
        accessorFn: (row) => row.number ?? "Draft",
        sortable: true,
        width: "128px",
        cell: ({ row, value }) => (
          <Link href={rowHref(row)} className="num text-[12.5px] font-bold hover:underline" style={{ color: numberColor(row) }}>
            {String(value)}
          </Link>
        ),
      },
      {
        id: "customer",
        header: "Customer",
        accessorFn: (row) => row.customerName ?? "",
        sortable: true,
        cell: ({ row }) => (
          <div className="min-w-0">
            <Link href={rowHref(row)} className="block min-w-0">
              <span className="block truncate font-semibold">{row.customerName ?? "—"}</span>
              <DocumentNotes row={row} />
            </Link>
            <LinkedDocChips selfType={row.doc_type} links={row.links} />
          </div>
        ),
      },
      {
        id: "date",
        header: "Date",
        accessorFn: rowDate,
        sortable: true,
        width: "112px",
        cell: ({ value }) => <span className="num text-[12px] text-muted">{String(value)}</span>,
      },
      {
        id: "method",
        header: "Method",
        accessorKey: "methodLabel",
        sortable: true,
        width: "104px",
        priority: "low",
        cell: ({ value }) => <span className="text-[12px] text-muted">{String(value || "—")}</span>,
      },
      {
        id: "status",
        header: "Status",
        accessorKey: "status",
        sortable: true,
        width: "168px",
        cell: ({ row }) => (
          <div className="flex flex-wrap items-center gap-1.5">
            <StatusPill status={row.status} />
            <DocumentFlags row={row} />
          </div>
        ),
      },
      {
        id: "total",
        header: "Total",
        accessorFn: rowTotalCents,
        sortable: true,
        align: "right",
        width: "128px",
        cell: ({ value }) => <span className="num font-bold text-ink-strong">{formatMUR(Number(value))}</span>,
      },
      {
        id: "actions",
        header: "Actions",
        hideHeader: true,
        hideable: false,
        align: "right",
        width: "84px",
        cell: ({ row }) => (
          <div className="flex items-center justify-end gap-1.5 text-faint">
            {canSend(row) && <RowSendButton documentId={row.id} />}
            <Link
              href={rowHref(row)}
              className="grid size-8 place-items-center rounded-[8px] hover:bg-card hover:text-body"
              aria-label={`Open ${row.number ?? "document draft"}`}
            >
              <ChevronRight size={16} />
            </Link>
          </div>
        ),
      },
    ],
    [],
  );

  return (
    <DataTable
      data={rows}
      columns={columns}
      getRowId={(row) => row.id}
      getSearchText={searchText}
      defaultPageSize={25}
      onRowClick={openRow}
      onRowIntent={onRowIntent}
      renderCard={(row) => <DocumentCard row={row} />}
    >
      <DataTableToolbar
        searchPlaceholder="Search these documents…"
        onBulkExport={(selectedIds) => downloadSelected(rows, selectedIds)}
        bulkActions={({ selectedIds, clearSelection }) => (
          <BulkDeleteDrafts rows={rows} selectedIds={selectedIds} clearSelection={clearSelection} />
        )}
      />
      <DataTableContent
        emptyTitle={archived ? "Nothing archived" : "No documents yet"}
        emptyDescription={
          archived
            ? "Cancelled bills and declined quotes will collect here."
            : "Create your first quote or invoice."
        }
      />
      <DataTablePagination
        pageSizeOptions={[25, 50, 100, 200]}
        summary={<DocumentsSummary count={count} totalCents={totalCents} />}
      />
      <WarmVisibleDocuments intent={intent} />
    </DataTable>
  );
}
