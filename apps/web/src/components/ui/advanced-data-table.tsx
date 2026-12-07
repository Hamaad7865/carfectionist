"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ChevronsLeft,
  ChevronsRight,
  ChevronsUpDown,
  Download,
  LayoutGrid,
  List,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { cn } from "../../lib/utils";

// Compound data table adapted from easyui.site's "Advanced Data Table"
// (DataTable / DataTableToolbar / DataTableContent / DataTablePagination).
// Styled on this app's own tokens (card / sub / band / line / ink / th) rather than
// the shadcn ones, so it reads the same in every brand and in dark mode.

export type SortDirection = "asc" | "desc" | null;
export type DataTableViewMode = "auto" | "table" | "cards";
type DataTableRecord = Record<string, unknown>;

export interface ColumnDef<T> {
  id: string;
  header: string;
  accessorKey?: keyof T;
  accessorFn?: (row: T) => unknown;
  cell?: (info: { row: T; value: unknown }) => React.ReactNode;
  sortable?: boolean;
  width?: string;
  align?: "left" | "center" | "right";
  /** `low` columns drop out below the `lg` breakpoint so the rest keep their room. */
  priority?: "high" | "medium" | "low";
  /** Keep the column out of the column picker (e.g. the row-actions column). */
  hideable?: boolean;
  /** Header text is kept for screen readers but not drawn. */
  hideHeader?: boolean;
}

interface DataTableContextValue<T = DataTableRecord> {
  data: T[];
  columns: ColumnDef<T>[];
  getRowId: (row: T, index: number) => string;
  viewMode: Exclude<DataTableViewMode, "auto">;
  setViewMode: (mode: Exclude<DataTableViewMode, "auto">) => void;
  sortColumn: string | null;
  sortDirection: SortDirection;
  handleSort: (columnId: string) => void;
  searchTerm: string;
  setSearchTerm: (term: string) => void;
  selectedRowIds: Set<string>;
  toggleRowSelection: (id: string) => void;
  toggleSelectAll: () => void;
  clearSelection: () => void;
  isAllSelected: boolean;
  isIndeterminate: boolean;
  hiddenColumnIds: Set<string>;
  toggleColumnVisibility: (columnId: string) => void;
  currentPage: number;
  setCurrentPage: (page: number) => void;
  pageSize: number;
  setPageSize: (size: number) => void;
  totalPages: number;
  totalFilteredCount: number;
  paginatedData: T[];
  onRowClick?: (row: T) => void;
  /** The pointer rests on / leaves / presses a row — for warming whatever a click will open. `row`
   *  is null on leave; `press` is true on pointer-down. */
  onRowIntent?: (row: T | null, press: boolean) => void;
  renderCard?: (row: T) => React.ReactNode;
}

const DataTableContext = createContext<DataTableContextValue | null>(null);

export function useDataTable<T = DataTableRecord>() {
  const ctx = useContext(DataTableContext);
  if (!ctx) throw new Error("useDataTable must be used within <DataTable>");
  return ctx as unknown as DataTableContextValue<T>;
}

const MOBILE_QUERY = "(max-width: 767px)";
function subscribeMobile(cb: () => void) {
  const query = window.matchMedia(MOBILE_QUERY);
  query.addEventListener("change", cb);
  return () => query.removeEventListener("change", cb);
}
const isMobileNow = () => window.matchMedia(MOBILE_QUERY).matches;

function cellValue<T>(col: ColumnDef<T>, row: T): unknown {
  if (col.accessorKey) return row[col.accessorKey];
  if (col.accessorFn) return col.accessorFn(row);
  return null;
}

function compareValues(a: unknown, b: unknown): number {
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: "base" });
}

// Literal class names so Tailwind's scanner can see them.
const LOW_PRIORITY = { cell: "hidden lg:table-cell", col: "hidden lg:table-column" } as const;
const priorityCls = (col: { priority?: ColumnDef<unknown>["priority"] }, kind: keyof typeof LOW_PRIORITY) =>
  col.priority === "low" ? LOW_PRIORITY[kind] : "";

const iconBtn =
  "inline-flex size-9 shrink-0 items-center justify-center rounded-[10px] border border-line-2 bg-card text-muted " +
  "transition-colors hover:border-brand hover:text-body disabled:pointer-events-none disabled:opacity-40 " +
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";

const checkboxCls = "size-4 cursor-pointer accent-brand";

// ── Toolbar ──────────────────────────────────────────────────────────────────

export interface DataTableToolbarProps {
  searchPlaceholder?: string;
  onBulkExport?: (selectedIds: string[]) => void;
  /** Extra buttons inside the "N selected" pill, e.g. a bulk delete. */
  bulkActions?: (ctx: { selectedIds: string[]; clearSelection: () => void }) => React.ReactNode;
  className?: string;
}

export function DataTableToolbar({
  searchPlaceholder = "Search…",
  onBulkExport,
  bulkActions,
  className,
}: DataTableToolbarProps) {
  const {
    searchTerm,
    setSearchTerm,
    selectedRowIds,
    clearSelection,
    columns,
    hiddenColumnIds,
    toggleColumnVisibility,
    viewMode,
    setViewMode,
  } = useDataTable();

  const [pickerOpen, setPickerOpen] = useState(false);
  const pickerRef = useRef<HTMLDivElement>(null);
  const selectedCount = selectedRowIds.size;
  const pickable = columns.filter((c) => c.hideable !== false);
  const visibleCount = columns.filter((c) => !hiddenColumnIds.has(c.id)).length;

  useEffect(() => {
    if (!pickerOpen) return;
    const onPointer = (e: PointerEvent) => {
      if (!pickerRef.current?.contains(e.target as Node)) setPickerOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPickerOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [pickerOpen]);

  return (
    <div className={cn("flex flex-wrap items-center gap-2 border-b border-line px-3 py-2.5 sm:px-4", className)}>
      <div className="relative min-w-[180px] flex-1 sm:max-w-[340px]">
        <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-faint" />
        <input
          type="text"
          aria-label={searchPlaceholder}
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          placeholder={searchPlaceholder}
          className="h-9 w-full rounded-[10px] border border-line-2 bg-card pl-9 pr-8 text-[13px] text-ink outline-none placeholder:text-faint focus:border-brand"
        />
        {searchTerm && (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => setSearchTerm("")}
            className="absolute right-1.5 top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded-md text-faint hover:bg-sub hover:text-body"
          >
            <X size={13} />
          </button>
        )}
      </div>

      <div className="ml-auto flex items-center gap-2">
        {selectedCount > 0 && (
          <div className="flex items-center gap-2 rounded-[10px] bg-sub py-1 pl-3 pr-1">
            <span className="text-[12px] font-bold text-body">{selectedCount} selected</span>
            {onBulkExport && (
              <button
                type="button"
                onClick={() => onBulkExport(Array.from(selectedRowIds))}
                className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-line-2 bg-card px-2.5 text-[12px] font-semibold text-body transition-colors hover:border-brand"
              >
                <Download size={13} />
                Export CSV
              </button>
            )}
            {bulkActions?.({ selectedIds: Array.from(selectedRowIds), clearSelection })}
            <button
              type="button"
              aria-label="Clear selection"
              onClick={clearSelection}
              className="grid size-7 place-items-center rounded-lg text-muted hover:bg-card hover:text-body"
            >
              <X size={14} />
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={() => setViewMode(viewMode === "cards" ? "table" : "cards")}
          className={cn(iconBtn, "hidden md:inline-flex")}
          title={viewMode === "cards" ? "Table view" : "Card view"}
          aria-label={viewMode === "cards" ? "Switch to table view" : "Switch to card view"}
        >
          {viewMode === "cards" ? <List size={15} /> : <LayoutGrid size={15} />}
        </button>

        {viewMode === "table" && (
          <div ref={pickerRef} className="relative hidden md:block">
            <button
              type="button"
              onClick={() => setPickerOpen((o) => !o)}
              className={iconBtn}
              title="Columns"
              aria-label="Choose visible columns"
              aria-expanded={pickerOpen}
            >
              <SlidersHorizontal size={15} />
            </button>
            {pickerOpen && (
              <div className="absolute right-0 top-full z-30 mt-2 w-48 rounded-xl border border-line-2 bg-card p-1.5 shadow-[0_16px_40px_rgba(15,23,32,0.16)]">
                <div className="px-2 py-1 text-[10.5px] font-bold uppercase tracking-[0.1em] text-th">Columns</div>
                {pickable.map((col) => {
                  const visible = !hiddenColumnIds.has(col.id);
                  return (
                    <label
                      key={col.id}
                      className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-[13px] text-body hover:bg-sub"
                    >
                      <input
                        type="checkbox"
                        checked={visible}
                        disabled={visible && visibleCount <= 1}
                        onChange={() => toggleColumnVisibility(col.id)}
                        className={checkboxCls}
                      />
                      <span className="truncate">{col.header}</span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

// ── Content (table or cards) ─────────────────────────────────────────────────

export interface DataTableContentProps {
  className?: string;
  emptyTitle?: string;
  emptyDescription?: string;
}

// A click that lands on a link, button or field inside the row belongs to that
// control. A click inside a portal (the send dialog) bubbles through React but is
// not inside the row's DOM, so it must not navigate either.
function rowClickTarget(e: React.MouseEvent<HTMLElement>): boolean {
  const target = e.target as HTMLElement;
  if (!e.currentTarget.contains(target)) return false;
  if (target.closest("a,button,input,label,select,textarea,[role='button']")) return false;
  return !window.getSelection()?.toString();
}

export function DataTableContent({
  className,
  emptyTitle = "No matching records",
  emptyDescription = "Try adjusting your search.",
}: DataTableContentProps) {
  const {
    data,
    columns,
    paginatedData,
    hiddenColumnIds,
    getRowId,
    sortColumn,
    sortDirection,
    handleSort,
    selectedRowIds,
    toggleRowSelection,
    toggleSelectAll,
    isAllSelected,
    isIndeterminate,
    viewMode,
    onRowClick,
    onRowIntent,
    renderCard,
    searchTerm,
    setSearchTerm,
  } = useDataTable<DataTableRecord>();

  const visibleColumns = useMemo(
    () => columns.filter((col) => !hiddenColumnIds.has(col.id)),
    [columns, hiddenColumnIds],
  );

  if (paginatedData.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-1.5 px-6 py-14 text-center">
        <div className="mb-1 grid size-9 place-items-center rounded-full bg-sub text-faint">
          <Search size={16} />
        </div>
        <h4 className="text-[13px] font-semibold text-body">{data.length === 0 ? emptyTitle : "No matches"}</h4>
        <p className="max-w-xs text-[12px] text-muted">
          {data.length === 0 ? emptyDescription : "Nothing here matches that search."}
        </p>
        {data.length > 0 && searchTerm && (
          <button
            type="button"
            onClick={() => setSearchTerm("")}
            className="mt-2 h-8 rounded-[9px] border border-line-2 bg-card px-3 text-[12px] font-semibold text-body hover:border-brand"
          >
            Clear search
          </button>
        )}
      </div>
    );
  }

  if (viewMode === "cards") {
    return (
      <div className={cn("space-y-2 p-3 sm:p-4", className)}>
        {paginatedData.map((row, index) => {
          const rowId = getRowId(row, index);
          const selected = selectedRowIds.has(rowId);
          return (
            <div
              key={rowId}
              onClick={(e) => rowClickTarget(e) && onRowClick?.(row)}
              onPointerEnter={() => onRowIntent?.(row, false)}
              onPointerLeave={() => onRowIntent?.(null, false)}
              onPointerDown={() => onRowIntent?.(row, true)}
              className={cn(
                "flex items-start gap-3 rounded-xl border border-line bg-card p-3 transition-colors",
                onRowClick && "cursor-pointer hover:bg-sub",
                selected && "border-brand/40 bg-sub",
              )}
            >
              <input
                type="checkbox"
                checked={selected}
                onChange={() => toggleRowSelection(rowId)}
                aria-label={`Select row ${rowId}`}
                className={cn(checkboxCls, "mt-0.5")}
              />
              <div className="min-w-0 flex-1">
                {renderCard ? (
                  renderCard(row)
                ) : (
                  <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[12px]">
                    {visibleColumns.map((col) => (
                      <div key={col.id} className="min-w-0">
                        <dt className="truncate text-faint">{col.header}</dt>
                        <dd className="truncate text-body">
                          {col.cell
                            ? col.cell({ row, value: cellValue(col, row) })
                            : String(cellValue(col, row) ?? "—")}
                        </dd>
                      </div>
                    ))}
                  </dl>
                )}
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <div className={cn("overflow-x-auto", className)}>
      <table className="w-full min-w-[720px] table-fixed border-collapse text-left">
        <colgroup>
          <col style={{ width: 44 }} />
          {visibleColumns.map((col) => (
            <col key={col.id} style={{ width: col.width }} className={priorityCls(col, "col")} />
          ))}
        </colgroup>
        <thead>
          <tr className="border-b border-line bg-band">
            <th scope="col" className="py-2.5 pl-4 pr-0">
              <input
                type="checkbox"
                checked={isAllSelected}
                ref={(el) => {
                  if (el) el.indeterminate = isIndeterminate;
                }}
                onChange={toggleSelectAll}
                aria-label="Select all rows on this page"
                className={checkboxCls}
              />
            </th>
            {visibleColumns.map((col) => {
              const sorted = sortColumn === col.id;
              const ariaSort = sorted ? (sortDirection === "asc" ? "ascending" : "descending") : undefined;
              return (
                <th
                  key={col.id}
                  scope="col"
                  aria-sort={sorted ? ariaSort : col.sortable ? "none" : undefined}
                  className={cn(
                    "whitespace-nowrap px-3 py-2.5 text-[10.5px] font-bold uppercase tracking-[0.1em] text-th",
                    col.align === "right" && "text-right",
                    col.align === "center" && "text-center",
                    priorityCls(col, "cell"),
                  )}
                >
                  {col.hideHeader ? (
                    <span className="sr-only">{col.header}</span>
                  ) : col.sortable ? (
                    <button
                      type="button"
                      onClick={() => handleSort(col.id)}
                      className={cn(
                        "-mx-1 inline-flex items-center gap-1 rounded px-1 py-0.5 uppercase tracking-[0.1em] transition-colors hover:text-ink",
                        col.align === "right" && "flex-row-reverse",
                        sorted && "text-ink",
                      )}
                    >
                      <span>{col.header}</span>
                      {sorted ? (
                        sortDirection === "asc" ? <ChevronUp size={13} /> : <ChevronDown size={13} />
                      ) : (
                        <ChevronsUpDown size={12} className="opacity-40" />
                      )}
                    </button>
                  ) : (
                    col.header
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {paginatedData.map((row, index) => {
            const rowId = getRowId(row, index);
            const selected = selectedRowIds.has(rowId);
            return (
              <tr
                key={rowId}
                onClick={(e) => rowClickTarget(e) && onRowClick?.(row)}
                onPointerEnter={() => onRowIntent?.(row, false)}
                onPointerLeave={() => onRowIntent?.(null, false)}
                onPointerDown={() => onRowIntent?.(row, true)}
                className={cn(
                  "border-b border-line transition-colors hover:bg-sub",
                  onRowClick && "cursor-pointer",
                  selected && "bg-sub",
                )}
              >
                <td className="py-2.5 pl-4 pr-0">
                  <input
                    type="checkbox"
                    checked={selected}
                    onChange={() => toggleRowSelection(rowId)}
                    aria-label={`Select row ${rowId}`}
                    className={checkboxCls}
                  />
                </td>
                {visibleColumns.map((col) => {
                  const value = cellValue(col, row);
                  return (
                    <td
                      key={col.id}
                      className={cn(
                        "min-w-0 px-3 py-2.5 text-[13px] text-body",
                        col.align === "right" && "text-right tabular-nums",
                        col.align === "center" && "text-center",
                        priorityCls(col, "cell"),
                      )}
                    >
                      {col.cell ? col.cell({ row, value }) : String(value ?? "")}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// ── Pagination / footer ──────────────────────────────────────────────────────

export interface DataTablePaginationProps {
  pageSizeOptions?: number[];
  /** Left side of the footer — counts, totals. */
  summary?: React.ReactNode;
  className?: string;
}

const pagerBtn =
  "grid size-8 place-items-center rounded-lg border border-line-2 bg-card text-muted transition-colors " +
  "hover:border-brand hover:text-body disabled:pointer-events-none disabled:opacity-40";

export function DataTablePagination({
  pageSizeOptions = [10, 20, 50, 100],
  summary,
  className,
}: DataTablePaginationProps) {
  const { currentPage, setCurrentPage, pageSize, setPageSize, totalPages, totalFilteredCount } = useDataTable();

  const start = totalFilteredCount === 0 ? 0 : (currentPage - 1) * pageSize + 1;
  const end = Math.min(currentPage * pageSize, totalFilteredCount);
  const paged = totalFilteredCount > Math.min(...pageSizeOptions);

  return (
    <div
      className={cn(
        "flex flex-col gap-2 border-t border-line bg-band px-4 py-2.5 text-[12px] text-th sm:flex-row sm:items-center sm:justify-between sm:px-5",
        className,
      )}
    >
      <div className="min-w-0 font-semibold">{summary}</div>

      {paged && (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 sm:justify-end">
          <span className="tabular-nums">
            <span className="font-bold text-body">
              {start}–{end}
            </span>{" "}
            of {totalFilteredCount}
          </span>
          <label className="flex items-center gap-1.5">
            <span className="hidden sm:inline">Rows</span>
            <select
              value={pageSize}
              onChange={(e) => setPageSize(Number(e.target.value))}
              aria-label="Rows per page"
              className="h-8 cursor-pointer rounded-lg border border-line-2 bg-card px-2 text-[12px] font-semibold text-body outline-none focus:border-brand"
            >
              {pageSizeOptions.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </label>
          <div className="flex items-center gap-1">
            <button type="button" onClick={() => setCurrentPage(1)} disabled={currentPage <= 1} aria-label="First page" className={pagerBtn}>
              <ChevronsLeft size={14} />
            </button>
            <button type="button" onClick={() => setCurrentPage(currentPage - 1)} disabled={currentPage <= 1} aria-label="Previous page" className={pagerBtn}>
              <ChevronLeft size={14} />
            </button>
            <span className="min-w-[3.25rem] text-center font-bold tabular-nums text-body">
              {currentPage} / {totalPages}
            </span>
            <button type="button" onClick={() => setCurrentPage(currentPage + 1)} disabled={currentPage >= totalPages} aria-label="Next page" className={pagerBtn}>
              <ChevronRight size={14} />
            </button>
            <button type="button" onClick={() => setCurrentPage(totalPages)} disabled={currentPage >= totalPages} aria-label="Last page" className={pagerBtn}>
              <ChevronsRight size={14} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Root ─────────────────────────────────────────────────────────────────────

export interface DataTableProps<T = unknown> {
  data: T[];
  columns: ColumnDef<T>[];
  getRowId?: (row: T, index: number) => string;
  /** Text the search box matches against. Defaults to every column's value. */
  getSearchText?: (row: T) => string;
  defaultPageSize?: number;
  defaultViewMode?: DataTableViewMode;
  onRowClick?: (row: T) => void;
  /** The pointer rests on / leaves / presses a row — for warming whatever a click will open. */
  onRowIntent?: (row: T | null, press: boolean) => void;
  /** Card-view body; the checkbox and click handling are supplied by the table. */
  renderCard?: (row: T) => React.ReactNode;
  className?: string;
  children?: React.ReactNode;
}

export function DataTable<T = unknown>({
  data,
  columns,
  getRowId = (row: T, i) => String((row as { id?: unknown }).id ?? `row-${i}`),
  getSearchText,
  defaultPageSize = 10,
  defaultViewMode = "auto",
  onRowClick,
  onRowIntent,
  renderCard,
  className,
  children,
}: DataTableProps<T>) {
  const isMobile = useSyncExternalStore(subscribeMobile, isMobileNow, () => false);
  const [chosenViewMode, setChosenViewMode] = useState<"table" | "cards" | null>(null);
  const viewMode: "table" | "cards" =
    defaultViewMode === "auto" ? (isMobile ? "cards" : (chosenViewMode ?? "table")) : defaultViewMode;

  const [sortColumn, setSortColumn] = useState<string | null>(null);
  const [sortDirection, setSortDirection] = useState<SortDirection>(null);
  const [searchTerm, setSearchTermRaw] = useState("");
  const [selectedRowIds, setSelectedRowIds] = useState<Set<string>>(new Set());
  const [hiddenColumnIds, setHiddenColumnIds] = useState<Set<string>>(new Set());
  const [requestedPage, setRequestedPage] = useState(1);
  const [pageSize, setPageSizeRaw] = useState(defaultPageSize);

  const setSearchTerm = (term: string) => {
    setSearchTermRaw(term);
    setRequestedPage(1);
  };
  const setPageSize = (size: number) => {
    setPageSizeRaw(size);
    setRequestedPage(1);
  };

  const handleSort = (columnId: string) => {
    if (sortColumn !== columnId) {
      setSortColumn(columnId);
      setSortDirection("asc");
    } else if (sortDirection === "asc") {
      setSortDirection("desc");
    } else {
      setSortColumn(null);
      setSortDirection(null);
    }
    setRequestedPage(1);
  };

  const toggleIn = (setter: React.Dispatch<React.SetStateAction<Set<string>>>) => (id: string) =>
    setter((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const toggleRowSelection = toggleIn(setSelectedRowIds);
  const toggleColumnVisibility = toggleIn(setHiddenColumnIds);
  const clearSelection = useCallback(() => setSelectedRowIds(new Set()), []);

  const filteredData = useMemo(() => {
    let result = [...data];

    const query = searchTerm.trim().toLowerCase();
    if (query) {
      result = result.filter((row) => {
        const haystack = getSearchText
          ? getSearchText(row)
          : columns.map((col) => String(cellValue(col, row) ?? "")).join(" ");
        return haystack.toLowerCase().includes(query);
      });
    }

    const col = sortColumn && sortDirection ? columns.find((c) => c.id === sortColumn) : undefined;
    if (col && sortDirection) {
      result.sort((a, b) => {
        const aVal = cellValue(col, a);
        const bVal = cellValue(col, b);
        if (aVal === bVal) return 0;
        if (aVal === null || aVal === undefined) return 1;
        if (bVal === null || bVal === undefined) return -1;
        const comparison = compareValues(aVal, bVal);
        return sortDirection === "asc" ? comparison : -comparison;
      });
    }
    return result;
  }, [data, columns, getSearchText, searchTerm, sortColumn, sortDirection]);

  const totalFilteredCount = filteredData.length;
  const totalPages = Math.max(1, Math.ceil(totalFilteredCount / pageSize));
  const currentPage = Math.min(requestedPage, totalPages);
  const paginatedData = useMemo(
    () => filteredData.slice((currentPage - 1) * pageSize, currentPage * pageSize),
    [filteredData, currentPage, pageSize],
  );

  const currentPageIds = paginatedData.map((row, i) => getRowId(row, i));
  const selectedOnPage = currentPageIds.filter((id) => selectedRowIds.has(id)).length;
  const isAllSelected = currentPageIds.length > 0 && selectedOnPage === currentPageIds.length;
  const isIndeterminate = selectedOnPage > 0 && !isAllSelected;

  const toggleSelectAll = () =>
    setSelectedRowIds((prev) => {
      const next = new Set(prev);
      for (const id of currentPageIds) {
        if (isAllSelected) next.delete(id);
        else next.add(id);
      }
      return next;
    });

  const contextValue: DataTableContextValue<T> = {
    data,
    columns,
    getRowId,
    viewMode,
    setViewMode: setChosenViewMode,
    sortColumn,
    sortDirection,
    handleSort,
    searchTerm,
    setSearchTerm,
    selectedRowIds,
    toggleRowSelection,
    toggleSelectAll,
    clearSelection,
    isAllSelected,
    isIndeterminate,
    hiddenColumnIds,
    toggleColumnVisibility,
    currentPage,
    setCurrentPage: (page) => setRequestedPage(Math.min(Math.max(1, page), totalPages)),
    pageSize,
    setPageSize,
    totalPages,
    totalFilteredCount,
    paginatedData,
    onRowClick,
    onRowIntent,
    renderCard,
  };

  return (
    <DataTableContext.Provider value={contextValue as unknown as DataTableContextValue}>
      <div className={cn("w-full overflow-hidden rounded-[14px] border border-line bg-card", className)}>
        {children ?? (
          <>
            <DataTableToolbar />
            <DataTableContent />
            <DataTablePagination />
          </>
        )}
      </div>
    </DataTableContext.Provider>
  );
}
