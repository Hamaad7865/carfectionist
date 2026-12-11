"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ChevronRight, FileScan, ScanLine, Search, Sparkles, Upload } from "lucide-react";
import { StatStrip } from "@/components/easyui-style/stat-strip";
import { StatusPill } from "@/components/easyui-style/status-pill";
import { TONE_SOFT, type Tone } from "@/components/easyui-style/tone";
import { btn } from "@/components/ui/button";
import { formatMUR } from "@/lib/money";
import { cn } from "@/lib/utils";
import type {
  SupplierInvoiceListData,
  SupplierInvoiceListRow,
  SupplierInvoiceStatus,
} from "@/lib/supabase/queries/supplier-invoices";

const STATUS: Record<SupplierInvoiceStatus, { label: string; tone: Tone }> = {
  processing: { label: "Reading", tone: "info" },
  needs_review: { label: "Needs review", tone: "warn" },
  confirmed: { label: "Confirmed", tone: "good" },
  rejected: { label: "Not a bill", tone: "bad" },
  failed: { label: "Could not read", tone: "bad" },
  discarded: { label: "Discarded", tone: "neutral" },
};

const AVATAR_TONES: Tone[] = ["info", "good", "warn", "bad"];

function initials(name: string | null): string {
  if (!name) return "?";
  const words = name.replace(/[^\p{L}\p{N} ]/gu, "").split(/\s+/).filter(Boolean);
  return ((words[0]?.[0] ?? "?") + (words[1]?.[0] ?? "")).toUpperCase();
}

function avatarTone(name: string | null): Tone {
  if (!name) return "neutral";
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATAR_TONES[hash % AVATAR_TONES.length];
}

function subtitle(row: SupplierInvoiceListRow): string {
  if (row.invoiceNumber) return `${row.kind === "credit_note" ? "Credit note" : "Invoice"} ${row.invoiceNumber}`;
  if (row.status === "processing") return "Reading the pages";
  if (row.status === "rejected") return row.documentType ? `Read as ${row.documentType.replaceAll("_", " ")}` : "Not a supplier bill";
  return row.error ?? "No invoice number found";
}

function money(row: SupplierInvoiceListRow): string {
  if (row.totalCents == null) return "-";
  return row.kind === "credit_note" ? `-${formatMUR(row.totalCents)}` : formatMUR(row.totalCents);
}

const TABS = [
  { id: "all", label: "All" },
  { id: "review", label: "Needs review" },
  { id: "confirmed", label: "Confirmed" },
  { id: "other", label: "Other" },
] as const;
type TabId = (typeof TABS)[number]["id"];

const inTab = (row: SupplierInvoiceListRow, tab: TabId) =>
  tab === "all" ||
  (tab === "review" && (row.status === "needs_review" || row.status === "failed")) ||
  (tab === "confirmed" && row.status === "confirmed") ||
  (tab === "other" && !["needs_review", "failed", "confirmed"].includes(row.status));

const PAGE = 15;

export function SupplierInvoicesPanel({
  data,
  readerConfigured,
}: {
  data: SupplierInvoiceListData;
  readerConfigured: boolean;
}) {
  const [tab, setTab] = useState<TabId>("all");
  const [query, setQuery] = useState("");
  const [shown, setShown] = useState(PAGE);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return data.rows.filter(
      (row) =>
        inTab(row, tab) &&
        (!needle ||
          [row.supplierName, row.invoiceNumber, row.status].filter(Boolean).join(" ").toLowerCase().includes(needle)),
    );
  }, [data.rows, tab, query]);

  const waiting = data.rows.filter((row) => row.status === "needs_review");
  const next = waiting[0];
  const { stats } = data;
  const increasesOnNext = next?.increases ?? 0;

  return (
    <div className="mx-auto flex w-full max-w-[1280px] flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[11px] font-extrabold uppercase tracking-[0.16em] text-link">Purchases</p>
          <h1 className="mt-1.5 font-display text-[30px] font-extrabold leading-tight tracking-[-0.02em] text-ink sm:text-[34px]">
            Supplier invoices
          </h1>
          <p className="mt-1.5 max-w-[560px] text-[14px] leading-6 text-muted">
            Scan a bill, check what changed, and update catalogue costs in a single pass.
          </p>
        </div>
        <Link href="/purchases/invoices/new" className={btn("primary", "lg", "!h-11 !px-5 !text-[14px]")}>
          <ScanLine size={16} strokeWidth={2.2} aria-hidden />
          Scan invoices
        </Link>
      </header>

      {!readerConfigured && (
        <div role="alert" className="flex items-start gap-3 rounded-[14px] border border-line-2 bg-warn-soft px-4 py-3">
          <AlertTriangle size={16} aria-hidden className="mt-0.5 shrink-0 text-warn-ink" />
          <p className="text-[13px] leading-5 text-warn-ink">
            <strong>The reading engine is not switched on.</strong> The owner needs to add the{" "}
            <code className="font-mono text-[12px]">GEMINI_API_KEY</code> secret to the server before scanning. Bills already
            scanned stay available.
          </p>
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        {next ? (
          <Link
            href={`/purchases/invoices/${next.id}`}
            className="group flex items-center gap-4 rounded-[20px] border border-line-2 bg-warn-soft p-5 transition-shadow hover:shadow-[0_8px_24px_-12px_rgba(15,23,32,0.25)] sm:p-6"
          >
            <span className="grid size-[52px] shrink-0 place-items-center rounded-2xl bg-card text-warn-ink" aria-hidden>
              <AlertTriangle size={24} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[11px] font-extrabold uppercase tracking-[0.12em] text-warn-ink">Waiting for you</span>
              <span className="mt-0.5 block font-display text-[20px] font-bold text-ink">
                {waiting.length} {waiting.length === 1 ? "bill" : "bills"} to review
              </span>
              <span className="mt-0.5 block truncate text-[13px] text-body">
                {next.supplierName ?? "Unmatched supplier"}
                {increasesOnNext > 0 ? ` · ${increasesOnNext} cost ${increasesOnNext === 1 ? "increase" : "increases"} found` : ""}
              </span>
            </span>
            <span className="inline-flex items-center gap-1 whitespace-nowrap text-[13px] font-bold text-link">
              Review now <ChevronRight size={16} aria-hidden className="transition-transform group-hover:translate-x-0.5" />
            </span>
          </Link>
        ) : (
          <div className="flex items-center gap-4 rounded-[20px] border border-line bg-card p-5 sm:p-6">
            <span className="grid size-[52px] shrink-0 place-items-center rounded-2xl bg-good-soft text-good-ink" aria-hidden>
              <Sparkles size={22} />
            </span>
            <span>
              <span className="block font-display text-[20px] font-bold text-ink">Nothing waiting</span>
              <span className="mt-0.5 block text-[13px] text-muted">Every scanned bill has been checked.</span>
            </span>
          </div>
        )}

        <Link
          href="/purchases/invoices/new"
          className="group flex items-center gap-4 rounded-[20px] border-2 border-dashed border-line-2 bg-card p-5 transition-colors hover:border-link hover:bg-info-soft sm:p-6"
        >
          <span className="grid size-[52px] shrink-0 place-items-center rounded-2xl bg-info-soft text-info-ink" aria-hidden>
            <Upload size={24} />
          </span>
          <span className="min-w-0">
            <span className="block font-display text-[20px] font-bold text-ink">Drop bills to scan</span>
            <span className="mt-0.5 block text-[13px] text-muted">
              Photos or PDFs, up to 15 MB each. Add one bill or a whole pile at once.
            </span>
          </span>
        </Link>
      </div>

      <StatStrip
        items={[
          {
            label: "Billed this month",
            value: formatMUR(stats.billedThisMonthCents),
            note:
              stats.billedThisMonthCount === 0
                ? "no confirmed bills yet"
                : `across ${stats.billedThisMonthCount} confirmed ${stats.billedThisMonthCount === 1 ? "bill" : "bills"}, credit notes taken off`,
          },
          {
            label: "Cost increases found",
            value: stats.increases,
            unit: stats.increases === 1 ? "product" : "products",
            note: "on bills not yet confirmed",
          },
          {
            label: "Average increase",
            value: stats.averageIncreasePct == null ? "None" : `+${stats.averageIncreasePct.toFixed(1)}%`,
            tone: stats.averageIncreasePct == null ? undefined : "warn",
            note: "against the catalogue cost",
          },
          {
            label: "Margin at risk",
            value: stats.marginAtRisk,
            unit: "below target",
            tone: stats.marginAtRisk > 0 ? "warn" : undefined,
            note: `lines under the ${stats.targetMarginPct.toFixed(0)}% target after the new cost`,
          },
        ]}
      />

      <section className="overflow-hidden rounded-[20px] border border-line bg-card" aria-label="Scanned bills">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3.5 sm:px-5">
          <div role="tablist" aria-label="Filter bills" className="inline-flex gap-1 rounded-xl bg-sub p-1">
            {TABS.map((item) => {
              const count = data.rows.filter((row) => inTab(row, item.id)).length;
              const on = tab === item.id;
              return (
                <button
                  key={item.id}
                  role="tab"
                  type="button"
                  aria-selected={on}
                  onClick={() => {
                    setTab(item.id);
                    setShown(PAGE);
                  }}
                  className={cn(
                    "inline-flex min-h-9 items-center gap-2 rounded-[9px] px-3.5 text-[13px] font-bold transition-colors",
                    on ? "bg-card text-ink shadow-[0_1px_3px_rgba(15,23,32,0.12)]" : "text-muted hover:text-ink",
                  )}
                >
                  {item.label}
                  <span className={cn("num rounded-full px-2 py-0.5 text-[11px]", on ? TONE_SOFT.info : "bg-band text-body")}>{count}</span>
                </button>
              );
            })}
          </div>
          <label className="flex h-10 min-w-[240px] items-center gap-2 rounded-xl border border-line-2 bg-sub px-3.5 focus-within:border-link">
            <Search size={15} aria-hidden className="text-muted" />
            <input
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setShown(PAGE);
              }}
              aria-label="Search supplier invoices"
              placeholder="Search supplier or invoice no."
              className="min-w-0 flex-1 bg-transparent text-[13px] font-medium text-ink outline-none placeholder:text-muted"
            />
          </label>
        </div>

        <div className="hidden grid-cols-[minmax(240px,2.2fr)_110px_150px_60px_110px_140px_24px] gap-4 border-b border-line bg-sub px-6 py-2.5 text-[11px] font-extrabold uppercase tracking-[0.1em] text-th md:grid">
          <span>Supplier</span>
          <span>Bill date</span>
          <span>Status</span>
          <span className="text-right">Lines</span>
          <span className="text-right">Cost change</span>
          <span className="text-right">Total</span>
          <span />
        </div>

        {filtered.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-6 py-14 text-center">
            <FileScan size={28} aria-hidden className="text-faint" />
            <p className="text-[15px] font-bold text-ink">{data.rows.length === 0 ? "No bills scanned yet" : "No bills match"}</p>
            <p className="max-w-sm text-[13px] text-muted">
              {data.rows.length === 0
                ? "Scan a supplier bill to record the expense and see which catalogue costs changed."
                : "Try another tab or clear the search."}
            </p>
            {data.rows.length === 0 && (
              <Link href="/purchases/invoices/new" className={btn("primary", "lg", "mt-2")}>
                Scan your first bill
              </Link>
            )}
          </div>
        ) : (
          <ul>
            {filtered.slice(0, shown).map((row) => {
              const status = STATUS[row.status];
              const tone = avatarTone(row.supplierName);
              return (
                <li key={row.id} className="border-b border-line last:border-b-0">
                  <Link
                    href={`/purchases/invoices/${row.id}`}
                    className="group grid min-h-[68px] items-center gap-x-4 gap-y-2 px-4 py-3.5 transition-colors hover:bg-sub focus-visible:bg-sub md:grid-cols-[minmax(240px,2.2fr)_110px_150px_60px_110px_140px_24px] md:px-6 md:py-4"
                  >
                    <span className="flex min-w-0 items-center gap-3.5">
                      <span aria-hidden className={cn("grid size-[42px] shrink-0 place-items-center rounded-xl font-display text-[13px] font-extrabold", TONE_SOFT[tone])}>
                        {initials(row.supplierName)}
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-[14px] font-extrabold text-ink">{row.supplierName ?? "Unmatched supplier"}</span>
                        <span className="mt-0.5 block truncate text-[12px] text-muted">
                          {subtitle(row)}
                          {row.kind === "credit_note" && <span className="ml-2 rounded bg-info-soft px-1.5 py-0.5 text-[10.5px] font-bold text-info-ink">Credit</span>}
                        </span>
                      </span>
                    </span>
                    <span className="num text-[13px] text-body md:block">{row.invoiceDate ?? "-"}</span>
                    <span>
                      <StatusPill tone={status.tone}>{status.label}</StatusPill>
                    </span>
                    <span className="num text-[13px] text-body md:text-right">
                      <span className="md:hidden">Lines: </span>
                      {row.lineCount || "-"}
                    </span>
                    <span className="md:text-right">
                      {row.averageIncreasePct == null ? (
                        <span className="text-[13px] text-faint">-</span>
                      ) : (
                        <span className={cn("num inline-block rounded-lg px-2.5 py-1 text-[13px] font-semibold", TONE_SOFT[row.spikes ? "bad" : "warn"])}>
                          +{row.averageIncreasePct.toFixed(1)}%
                          {row.spikes > 0 && <span className="sr-only"> ({row.spikes} price spikes)</span>}
                        </span>
                      )}
                    </span>
                    <span className="num text-[14px] font-semibold text-ink md:text-right">{money(row)}</span>
                    <ChevronRight size={18} aria-hidden className="hidden text-faint transition-transform group-hover:translate-x-0.5 group-hover:text-link md:block" />
                  </Link>
                </li>
              );
            })}
          </ul>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-[12px] text-muted">
          <span>
            Showing {Math.min(shown, filtered.length)} of {filtered.length}
            {filtered.length > shown && (
              <button type="button" onClick={() => setShown((value) => value + PAGE)} className="ml-3 min-h-9 font-bold text-link hover:underline">
                Show more
              </button>
            )}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Sparkles size={14} aria-hidden /> Read by AI, always checked by a person
          </span>
        </div>
      </section>
    </div>
  );
}
