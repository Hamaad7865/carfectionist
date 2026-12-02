"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { RotateCcw, Search, X } from "lucide-react";
import { FormError } from "@/components/ui/form";
import { btn } from "@/components/ui/button";
import {
  PRINT_JOB_KEEP_DAYS,
  PRINT_JOB_PAGE,
  STATUS_LABEL,
  canCancel,
  canRetry,
  countJobs,
  docNoun,
  filterJobs,
  jobTime,
  type PrintJobFilter,
  type PrintJobRow,
  type PrintJobStatus,
} from "@/lib/print-job-log";
import { cancelPrintJobAction, retryPrintJobAction } from "./print-actions";

const FILTERS: { key: PrintJobFilter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "failed", label: "Failed" },
  { key: "waiting", label: "Waiting" },
  { key: "printed", label: "Printed" },
];

const PILL: Record<PrintJobStatus, string> = {
  queued: "bg-amber/15 text-amber-ink",
  claimed: "bg-amber/15 text-amber-ink",
  printed: "bg-[rgba(13,167,124,0.14)] text-mint",
  failed: "bg-rose/15 text-rose",
};

/** While anything is still waiting, re-read the list every few seconds so it turns "Printed" on its own. */
const REFRESH_MS = 5_000;

export function PrintJobLog({ jobs, canAct }: { jobs: PrintJobRow[]; canAct: boolean }) {
  const router = useRouter();
  const counts = useMemo(() => countJobs(jobs), [jobs]);
  // Open on the failed ones when there are any — that is what someone comes here to fix.
  const [filter, setFilter] = useState<PrintJobFilter>(counts.failed > 0 ? "failed" : "all");
  const [query, setQuery] = useState("");
  const [shown, setShown] = useState(PRINT_JOB_PAGE);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const visible = useMemo(() => filterJobs(jobs, filter, query), [jobs, filter, query]);

  useEffect(() => {
    if (counts.waiting === 0) return;
    const t = setInterval(() => router.refresh(), REFRESH_MS);
    return () => clearInterval(t);
  }, [counts.waiting, router]);

  async function act(id: string, kind: "retry" | "cancel") {
    if (kind === "cancel" && !window.confirm("Cancel this print? It will not print when the laptop comes back.")) return;
    setBusyId(id);
    setError(null);
    try {
      const r = kind === "retry" ? await retryPrintJobAction({ id }) : await cancelPrintJobAction({ id });
      if (!r.ok) setError(r.error);
      router.refresh();
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h3 className="font-display text-[16px] font-extrabold text-ink-strong">Print jobs</h3>
          <p className="mt-0.5 text-[12px] text-muted">
            Everything sent to the laptop in the last {PRINT_JOB_KEEP_DAYS} days. Older jobs are deleted automatically.
          </p>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Filter print jobs">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              role="tab"
              aria-selected={filter === f.key}
              onClick={() => { setFilter(f.key); setShown(PRINT_JOB_PAGE); }}
              className={`inline-flex h-8 items-center gap-1.5 rounded-[9px] px-3 text-[12.5px] font-bold ${filter === f.key ? "grad-brand shadow-brand text-white" : "border border-line-2 bg-card text-body hover:border-brand"}`}
            >
              {f.label}
              <span className={`rounded-[5px] px-1 text-[11px] ${filter === f.key ? "bg-white/20" : f.key === "failed" && counts.failed > 0 ? "bg-rose/15 text-rose" : "bg-shade/[0.08] text-faint"}`}>
                {counts[f.key]}
              </span>
            </button>
          ))}
        </div>
        <label className="relative ml-auto w-full sm:w-[200px]">
          <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-faint" />
          <input
            className="h-8 w-full rounded-[9px] border border-line-2 bg-card pl-8 pr-3 text-[12.5px] text-ink outline-none focus:border-brand"
            placeholder="Document number"
            value={query}
            onChange={(e) => { setQuery(e.target.value); setShown(PRINT_JOB_PAGE); }}
            aria-label="Search by document number"
          />
        </label>
      </div>

      <div className="mt-3">
        <FormError error={error} />
      </div>

      <div className="overflow-hidden rounded-[13px] border border-line bg-card">
        {visible.length === 0 ? (
          <div className="p-5 text-center text-[13px] text-muted">
            {jobs.length === 0 ? "Nothing has been sent to the laptop yet." : "No print jobs match."}
          </div>
        ) : (
          visible.slice(0, shown).map((j) => (
            <div key={j.id} className="flex items-center gap-3 border-b border-line px-4 py-2.5 last:border-b-0">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <Link href={`/sales/${j.documentId}`} className="text-[13px] font-bold text-ink-strong hover:text-link hover:underline">
                    {j.number ?? "—"}
                  </Link>
                  <span className="text-[11.5px] text-faint">{docNoun(j.docType)}{j.copies > 1 ? ` · ${j.copies} copies` : ""}</span>
                  <span className={`rounded-[5px] px-1.5 py-0.5 text-[10px] font-bold ${PILL[j.status]}`}>{STATUS_LABEL[j.status]}</span>
                </div>
                <div className="mt-0.5 truncate text-[11.5px] text-muted">
                  {jobTime(j.createdAt)}
                  {j.requestedBy ? ` · by ${j.requestedBy}` : ""}
                  {j.deviceCode ? ` on ${j.deviceCode}` : ""}
                  {j.stationName && j.status === "printed" ? ` · ${j.stationName}` : ""}
                </div>
                {j.status === "failed" && j.error && <div className="mt-0.5 text-[11.5px] text-rose">{j.error}</div>}
              </div>
              {canAct && canRetry(j.status) && (
                <button type="button" className={btn("ghost", "sm")} disabled={busyId !== null} onClick={() => act(j.id, "retry")}>
                  <RotateCcw size={13} /> {busyId === j.id ? "Sending…" : "Retry"}
                </button>
              )}
              {canAct && canCancel(j.status) && (
                <button type="button" className={btn("quiet", "sm")} disabled={busyId !== null} onClick={() => act(j.id, "cancel")}>
                  <X size={13} /> {busyId === j.id ? "Cancelling…" : "Cancel"}
                </button>
              )}
            </div>
          ))
        )}
      </div>

      {visible.length > shown && (
        <button type="button" className={`${btn("quiet", "sm")} mt-2`} onClick={() => setShown((n) => n + PRINT_JOB_PAGE * 2)}>
          Show more ({visible.length - shown} left)
        </button>
      )}
    </section>
  );
}
