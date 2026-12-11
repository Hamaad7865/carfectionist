// Bills to pay: what the shop still owes its suppliers, aged by how old each bill is.
// Pure maths; the query is lib/supabase/queries/bills.ts.

export type AgeBucket = "current" | "d30" | "d60" | "d90";

export const BUCKET_LABEL: Record<AgeBucket, string> = {
  current: "Under 30 days",
  d30: "30 to 59 days",
  d60: "60 to 89 days",
  d90: "90 days and over",
};
export const BUCKETS: AgeBucket[] = ["current", "d30", "d60", "d90"];

export interface DueBill {
  id: string;
  supplierId: string | null;
  supplierName: string;
  /** Bill date, "yyyy-mm-dd". */
  date: string;
  description: string;
  /** Ex-VAT plus VAT, signed: a supplier credit note is negative and takes money off what is owed. */
  totalCents: number;
  /** The confirmed supplier bill behind this expense, when there is one (for the link to the proof). */
  supplierInvoiceId: string | null;
}

/** Whole days between two calendar days, never negative (a bill dated in the future is "0 days old"). */
export function ageDays(billDate: string, today: string): number {
  const ms = Date.parse(`${today}T00:00:00Z`) - Date.parse(`${billDate}T00:00:00Z`);
  return Math.max(0, Math.round(ms / 86_400_000));
}

export function bucketOf(days: number): AgeBucket {
  if (days >= 90) return "d90";
  if (days >= 60) return "d60";
  if (days >= 30) return "d30";
  return "current";
}

export type BucketTotals = Record<AgeBucket, number>;
const empty = (): BucketTotals => ({ current: 0, d30: 0, d60: 0, d90: 0 });

export interface SupplierDue {
  supplierId: string | null;
  supplierName: string;
  buckets: BucketTotals;
  /** Net: bills minus credit notes. Can be negative when a supplier owes the shop a credit. */
  totalCents: number;
  creditCents: number;
  oldestDays: number;
  bills: (DueBill & { days: number; bucket: AgeBucket })[];
}

export interface AgedPayables {
  buckets: BucketTotals;
  totalCents: number;
  suppliers: SupplierDue[];
}

export function agedPayables(bills: DueBill[], today: string): AgedPayables {
  const bySupplier = new Map<string, SupplierDue>();
  const all = empty();
  let total = 0;
  for (const bill of bills) {
    const days = ageDays(bill.date, today);
    const bucket = bucketOf(days);
    const key = bill.supplierId ?? "none";
    const row =
      bySupplier.get(key) ??
      bySupplier
        .set(key, { supplierId: bill.supplierId, supplierName: bill.supplierName, buckets: empty(), totalCents: 0, creditCents: 0, oldestDays: 0, bills: [] })
        .get(key)!;
    row.buckets[bucket] += bill.totalCents;
    row.totalCents += bill.totalCents;
    if (bill.totalCents < 0) row.creditCents += -bill.totalCents;
    if (bill.totalCents > 0) row.oldestDays = Math.max(row.oldestDays, days); // a credit note is not a late debt
    row.bills.push({ ...bill, days, bucket });
    all[bucket] += bill.totalCents;
    total += bill.totalCents;
  }
  const suppliers = [...bySupplier.values()]
    .map((s) => ({ ...s, bills: s.bills.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id)) }))
    .sort((a, b) => b.totalCents - a.totalCents || a.supplierName.localeCompare(b.supplierName));
  return { buckets: all, totalCents: total, suppliers };
}

/* ── supplier statement ─────────────────────────────────────────────────── */

export interface StatementEntry {
  id: string;
  date: string;
  description: string;
  /** Signed: a bill raises what is owed, a credit note lowers it. */
  billedCents: number;
  paid: boolean;
  paidAt: string | null;
}

export interface StatementRow extends StatementEntry {
  /** What was still owed after this line, counting only bills not yet paid. */
  balanceCents: number;
}

/** Oldest first, with a running balance of what is STILL owed (paid bills do not add to it). */
export function supplierStatement(entries: StatementEntry[]): { rows: StatementRow[]; owedCents: number; paidCents: number; billedCents: number } {
  const sorted = [...entries].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  let balance = 0;
  let paid = 0;
  let billed = 0;
  const rows = sorted.map((entry) => {
    billed += entry.billedCents;
    if (entry.paid) paid += entry.billedCents;
    else balance += entry.billedCents;
    return { ...entry, balanceCents: balance };
  });
  return { rows, owedCents: balance, paidCents: paid, billedCents: billed };
}
