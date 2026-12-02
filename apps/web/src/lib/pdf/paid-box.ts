import { rupeesToCents } from "@/lib/money";
import { MU_OFFSET_MS } from "@/lib/mu-date";

/**
 * The PAID box on a fully paid invoice's A4 page (owner decision, 2026-12-02: a paid sale
 * prints as a "Receipt" — same number, same lines and totals — with how it was paid in place
 * of the bank details, which only matter to someone who still owes money).
 */
export interface PaidRow {
  /** "Cash", "Card", "Juice", "Bank transfer", "Cheque". */
  method: string;
  /** "Nov 27, 2026 14:51" in Mauritius time; null when the row has no timestamp. */
  at: string | null;
  /** Money kept — a reversal is negative, so the rows add up to what the shop holds. */
  amountCents: number;
  reversal: boolean;
}

export interface PaidSummary {
  rows: PaidRow[];
  /** Change handed back on legs that still stand (said once, under the rows). */
  changeCents: number;
}

/** A stored payments row, as much of it as the box reads. */
export interface PaidPaymentRow {
  id?: string;
  method: string;
  amount: number | string;
  change_given?: number | string | null;
  reverses_payment_id?: string | null;
  received_at?: string | null;
}

const METHOD: Record<string, string> = {
  cash: "Cash", card: "Card", juice: "Juice", bank_transfer: "Bank transfer", cheque: "Cheque",
};
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const p2 = (n: number) => String(n).padStart(2, "0");

function stamp(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  const d = new Date(t + MU_OFFSET_MS);
  return `${MONTHS[d.getUTCMonth()]} ${p2(d.getUTCDate())}, ${d.getUTCFullYear()} ${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}`;
}

/** Oldest first; a reversal reads "Card (reversed)" with a negative amount. */
export function paidSummary(payments: PaidPaymentRow[]): PaidSummary {
  const reversed = new Set(payments.filter((p) => p.reverses_payment_id).map((p) => p.reverses_payment_id));
  const sorted = [...payments].sort((a, b) => {
    const x = String(a.received_at ?? ""), y = String(b.received_at ?? "");
    return x < y ? -1 : x > y ? 1 : 0;
  });
  let changeCents = 0;
  const rows = sorted.map((p) => {
    const reversal = !!p.reverses_payment_id;
    if (!reversal && !reversed.has(p.id) && p.change_given != null) {
      changeCents += Math.max(0, rupeesToCents(Number(p.change_given)));
    }
    const name = METHOD[p.method] ?? String(p.method);
    return {
      method: reversal ? `${name} (reversed)` : name,
      at: stamp(p.received_at),
      amountCents: rupeesToCents(Number(p.amount)),
      reversal,
    };
  });
  return { rows, changeCents };
}
