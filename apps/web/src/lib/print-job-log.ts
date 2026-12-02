import { MU_OFFSET_MS } from "@/lib/mu-date";

// Settings → Printing: the list of print jobs (owner, 2026-12-02). Jobs older than
// PRINT_JOB_KEEP_DAYS are deleted nightly (migration 20261202000020); the page only reads
// that window, so the list and the cleanup always agree.

export const PRINT_JOB_KEEP_DAYS = 30;
/** Rows shown before "Show more", so the log never takes over the page. */
export const PRINT_JOB_PAGE = 8;

export type PrintJobStatus = "queued" | "claimed" | "printed" | "failed";
export type PrintJobFilter = "all" | "failed" | "waiting" | "printed";

export type PrintJobRow = {
  id: string;
  documentId: string;
  number: string | null;
  docType: string | null;
  status: PrintJobStatus;
  copies: number;
  attempts: number;
  error: string | null;
  createdAt: string;
  finishedAt: string | null;
  requestedBy: string | null;
  deviceCode: string | null;
  stationName: string | null;
};

export const STATUS_LABEL: Record<PrintJobStatus, string> = {
  queued: "Waiting for the laptop",
  claimed: "Printing…",
  printed: "Printed",
  failed: "Failed",
};

export function filterOf(status: PrintJobStatus): Exclude<PrintJobFilter, "all"> {
  return status === "printed" ? "printed" : status === "failed" ? "failed" : "waiting";
}

export function countJobs(jobs: PrintJobRow[]): Record<PrintJobFilter, number> {
  const n = { all: jobs.length, failed: 0, waiting: 0, printed: 0 };
  for (const j of jobs) n[filterOf(j.status)]++;
  return n;
}

/** By status chip, then by document number (case and spaces ignored). */
export function filterJobs(jobs: PrintJobRow[], filter: PrintJobFilter, query: string): PrintJobRow[] {
  const q = query.replace(/\s+/g, "").toLowerCase();
  return jobs.filter(
    (j) =>
      (filter === "all" || filterOf(j.status) === filter) &&
      (!q || (j.number ?? "").replace(/\s+/g, "").toLowerCase().includes(q)),
  );
}

/** Only a failed job is retried; only one nobody has picked up yet can be cancelled. */
export const canRetry = (s: PrintJobStatus) => s === "failed";
export const canCancel = (s: PrintJobStatus) => s === "queued";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2 Dec 14:51" in Mauritius time. */
export function jobTime(iso: string): string {
  const d = new Date(Date.parse(iso) + MU_OFFSET_MS);
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${hh}:${mm}`;
}

const DOC_NOUN: Record<string, string> = { invoice: "Invoice", quote: "Quotation", credit_note: "Credit note" };
export const docNoun = (t: string | null) => (t && DOC_NOUN[t]) || "Document";
