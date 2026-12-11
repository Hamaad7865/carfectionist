// A hook for bank reconciliation: given one line of a bank statement (money that left the account), suggest
// which unpaid supplier bills it probably settles. The app has no bank-statement import yet, so nothing calls
// this from a screen; it is covered by tests and exposed through suggestBillsAction for when a statement
// import lands.
import type { DueBill } from "./aging";

export interface BankLine {
  /** Positive cents that left the account. */
  amountCents: number;
  /** "yyyy-mm-dd" */
  date: string;
  /** The narration the bank printed (payee, reference). */
  text: string;
}

export interface BillSuggestion {
  billIds: string[];
  supplierName: string;
  totalCents: number;
  /** bank amount minus the bills' total: 0 is an exact match. */
  diffCents: number;
  /** 0 to 100. */
  score: number;
  reasons: string[];
}

/** A payment may differ from the bills by this much (bank charges, rounding) and still be suggested. */
export const BANK_TOLERANCE_CENTS = 5;
const MAX_BILLS_PER_PAYMENT = 4;
const MAX_CANDIDATES_PER_SUPPLIER = 18;

const norm = (value: string) => value.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
const STOP = new Set(["ltd", "limited", "co", "company", "the", "and", "of", "mu", "mauritius", "pty"]);
const tokens = (value: string) => norm(value).split(" ").filter((t) => t.length > 2 && !STOP.has(t));

/** How many of the supplier's name words appear in the bank text, 0 to 1. */
export function nameOverlap(supplierName: string, text: string): number {
  const want = tokens(supplierName);
  if (!want.length) return 0;
  const have = new Set(tokens(text));
  return want.filter((t) => have.has(t)).length / want.length;
}

export function suggestBillsForBankLine(line: BankLine, bills: DueBill[], limit = 5): BillSuggestion[] {
  if (line.amountCents <= 0) return [];
  const bySupplier = new Map<string, DueBill[]>();
  for (const bill of bills) {
    if (bill.totalCents === 0 || !bill.supplierId) continue; // typed-in expenses of different payees must not be mixed
    const key = bill.supplierId;
    (bySupplier.get(key) ?? bySupplier.set(key, []).get(key)!).push(bill);
  }

  const out: BillSuggestion[] = [];
  for (const group of bySupplier.values()) {
    // A bill bigger than the payment cannot be part of it (unless a credit note could offset it), and the
    // newest bills are the likeliest to be settled, so keep those when the list is long.
    const hasCredit = group.some((b) => b.totalCents < 0);
    const candidates = group
      .filter((b) => hasCredit || b.totalCents <= line.amountCents + BANK_TOLERANCE_CENTS)
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, MAX_CANDIDATES_PER_SUPPLIER);
    if (candidates.length === 0) continue;
    if (!hasCredit && candidates.reduce((s, b) => s + b.totalCents, 0) < line.amountCents - BANK_TOLERANCE_CENTS) continue; // cannot reach it
    const overlap = nameOverlap(candidates[0].supplierName, line.text);
    const n = candidates.length;
    for (let mask = 1; mask < 1 << n; mask += 1) {
      let count = 0;
      let sum = 0;
      for (let i = 0; i < n; i += 1) {
        if (mask & (1 << i)) {
          count += 1;
          sum += candidates[i].totalCents;
          if (count > MAX_BILLS_PER_PAYMENT) break;
        }
      }
      if (count > MAX_BILLS_PER_PAYMENT) continue;
      const diff = line.amountCents - sum;
      if (Math.abs(diff) > BANK_TOLERANCE_CENTS) continue;
      const picked = candidates.filter((_, i) => mask & (1 << i));
      const reasons: string[] = [diff === 0 ? "The amount matches exactly." : `The amount is within ${Math.abs(diff)} cents.`];
      let score = diff === 0 ? 60 : 50;
      if (overlap > 0) {
        score += Math.round(overlap * 30);
        reasons.push("The supplier's name is on the bank line.");
      }
      if (count === 1) score += 5;
      else score -= (count - 1) * 3;
      // bills no later than the payment are likelier than ones dated after it
      if (picked.every((b) => b.date <= line.date)) score += 5;
      out.push({ billIds: picked.map((b) => b.id), supplierName: picked[0].supplierName, totalCents: sum, diffCents: diff, score: Math.min(100, Math.max(1, score)), reasons });
    }
  }
  return out.sort((a, b) => b.score - a.score || a.billIds.length - b.billIds.length || a.billIds.join().localeCompare(b.billIds.join())).slice(0, limit);
}
