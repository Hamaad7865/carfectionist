// Pure rules for reviewing a supplier bill. No I/O here so every edge case is unit-tested
// (review-math.test.ts) and the server action, the list stats and the review screen all
// read the same numbers.
import { formatMURRupees } from "@/lib/money";

/** A unit cost that rises by MORE than this many percent is flagged as a price spike. */
export const PRICE_SPIKE_PCT = 10;

/** "The figures add up" allows this much rounding between subtotal + VAT and the printed total. */
export const TOTAL_TOLERANCE_CENTS = 5;

export type BillKind = "invoice" | "credit_note";

export function billKindOf(documentType: string | null | undefined): BillKind {
  return documentType === "credit_note" ? "credit_note" : "invoice";
}

/** "1,000" and " 3 720.50 " are numbers too: the same parsing everywhere a typed quantity or cost is read. */
export function parseDecimal(text: string): number {
  const cleaned = text.replace(/[,\s]/g, "");
  const n = cleaned === "" ? NaN : Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

/** A credit note reduces what we owe, so its money counts negative. */
export function signedCents(kind: BillKind, cents: number): number {
  return kind === "credit_note" ? -cents : cents;
}

/** A cost for display: "Rs 3,950.00", or 4 decimals only when the cost really has them. */
export function formatCost(value: number): string {
  const cents = Math.round(value * 100);
  return formatMURRupees(value, Math.abs(cents / 100 - value) < 0.00005 ? 2 : 4);
}

/* ── figures add up ─────────────────────────────────────────────────────── */

export interface FiguresInput {
  subtotalCents: number | null;
  vatCents: number | null;
  totalCents: number | null;
}

export type FiguresState = "ok" | "rounded" | "off" | "incomplete";

export interface FiguresCheck {
  state: FiguresState;
  /** subtotal + VAT − total, in cents (0 when incomplete). */
  diffCents: number;
  /** True for "ok" and "rounded": the bill may be confirmed on the figures alone. */
  addsUp: boolean;
}

export function figuresAddUp(input: FiguresInput): FiguresCheck {
  if (input.subtotalCents == null || input.vatCents == null || input.totalCents == null) {
    return { state: "incomplete", diffCents: 0, addsUp: false };
  }
  const diffCents = input.subtotalCents + input.vatCents - input.totalCents;
  const abs = Math.abs(diffCents);
  if (abs === 0) return { state: "ok", diffCents, addsUp: true };
  if (abs <= TOTAL_TOLERANCE_CENTS) return { state: "rounded", diffCents, addsUp: true };
  return { state: "off", diffCents, addsUp: false };
}

/* ── cost change ────────────────────────────────────────────────────────── */

export interface PriceChange {
  /** "new" = there was no earlier cost to compare with. */
  direction: "new" | "increase" | "decrease" | "unchanged";
  /** Percent change against the earlier cost, 2 decimals; null for "new". */
  pct: number | null;
  /** More than PRICE_SPIKE_PCT up. */
  isSpike: boolean;
}

const units = (value: number) => Math.round(value * 10_000);

export function priceChange(previousCost: number | null | undefined, newCost: number): PriceChange {
  if (previousCost == null || !Number.isFinite(previousCost) || previousCost <= 0) {
    return { direction: "new", pct: null, isSpike: false };
  }
  const prev = units(previousCost);
  const next = units(newCost);
  if (next === prev) return { direction: "unchanged", pct: 0, isSpike: false };
  const pct = Math.round(((next - prev) / prev) * 10_000) / 100;
  return {
    direction: next > prev ? "increase" : "decrease",
    pct,
    // integer compare so exactly +10.00% is NOT a spike
    isSpike: next * 100 > prev * (100 + PRICE_SPIKE_PCT),
  };
}

/* ── margin ─────────────────────────────────────────────────────────────── */

/** Selling prices are stored either VAT-inclusive or exclusive; margins need exclusive. */
export function sellingPriceExVat(selling: number, includesVat: boolean, vatRatePct: number): number {
  if (!includesVat) return selling;
  return Math.round((selling / (1 + vatRatePct / 100)) * 10_000) / 10_000;
}

export interface MarginResult {
  /** (selling − cost) / selling, in percent, 1 decimal-safe; null when there is no selling price. */
  marginPct: number | null;
  belowTarget: boolean;
}

export function marginAfter(sellingExVat: number | null | undefined, cost: number, targetPct: number): MarginResult {
  if (sellingExVat == null || !(sellingExVat > 0)) return { marginPct: null, belowTarget: false };
  const marginPct = Math.round(((sellingExVat - cost) / sellingExVat) * 10_000) / 100;
  return { marginPct, belowTarget: marginPct < targetPct };
}

/** Geometry for the margin bar: fill width and the position of the target tick, both 0-100. */
export function marginBar(marginPct: number | null, targetPct: number): { fillPct: number; tickPct: number } {
  const scaleMax = Math.max(40, targetPct * 1.6);
  const clamp = (n: number) => Math.min(100, Math.max(0, n));
  return {
    fillPct: marginPct == null ? 0 : clamp((marginPct / scaleMax) * 100),
    tickPct: clamp((targetPct / scaleMax) * 100),
  };
}

/* ── review summary ─────────────────────────────────────────────────────── */

export interface SummaryLine {
  productId: string | null;
  previousCost: number | null;
  newCost: number;
  sellingExVat: number | null;
  applyCost: boolean;
}

export interface ReviewSummary {
  lineCount: number;
  matched: number;
  increases: number;
  spikes: number;
  averageIncreasePct: number | null;
  belowTarget: number;
  selected: number;
}

export function summariseLines(lines: SummaryLine[], targetPct: number): ReviewSummary {
  let matched = 0;
  let increases = 0;
  let spikes = 0;
  let belowTarget = 0;
  let selected = 0;
  let pctSum = 0;
  for (const line of lines) {
    if (line.applyCost) selected += 1;
    if (!line.productId) continue;
    matched += 1;
    const change = priceChange(line.previousCost, line.newCost);
    if (change.direction === "increase" && change.pct != null) {
      increases += 1;
      pctSum += change.pct;
      if (change.isSpike) spikes += 1;
    }
    if (marginAfter(line.sellingExVat, line.newCost, targetPct).belowTarget) belowTarget += 1;
  }
  return {
    lineCount: lines.length,
    matched,
    increases,
    spikes,
    averageIncreasePct: increases ? Math.round((pctSum / increases) * 100) / 100 : null,
    belowTarget,
    selected,
  };
}

/* ── duplicate bills ────────────────────────────────────────────────────── */

export interface BillKey {
  id: string;
  kind: BillKind;
  status: string;
  supplierId: string | null;
  invoiceNumber: string | null;
  invoiceDate: string | null;
  totalCents: number | null;
}

/** "INA-0064 962" and "ina0064962" are the same bill number. */
export function normaliseBillNumber(value: string | null | undefined): string {
  return (value ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

export interface DuplicateMatch {
  id: string;
  status: string;
  reason: "same_number" | "same_total_and_date";
}

export interface DuplicateResult {
  /** Already confirmed: confirming again would double-count the bill. Blocks confirmation. */
  confirmed: DuplicateMatch[];
  /** Another scan of the same bill is still waiting for review. A warning only. */
  pending: DuplicateMatch[];
}

export function findDuplicateBills(candidate: BillKey, others: BillKey[]): DuplicateResult {
  const result: DuplicateResult = { confirmed: [], pending: [] };
  if (!candidate.supplierId) return result;
  const number = normaliseBillNumber(candidate.invoiceNumber);
  for (const other of others) {
    if (other.id === candidate.id) continue;
    if (other.supplierId !== candidate.supplierId) continue;
    if (other.kind !== candidate.kind) continue;
    if (other.status !== "confirmed" && other.status !== "needs_review") continue;

    let reason: DuplicateMatch["reason"] | null = null;
    if (number && number === normaliseBillNumber(other.invoiceNumber)) {
      reason = "same_number";
    } else if (
      candidate.totalCents != null &&
      candidate.totalCents > 0 &&
      other.totalCents === candidate.totalCents &&
      candidate.invoiceDate != null &&
      other.invoiceDate === candidate.invoiceDate
    ) {
      reason = "same_total_and_date";
    }
    if (!reason) continue;
    (other.status === "confirmed" ? result.confirmed : result.pending).push({
      id: other.id,
      status: other.status,
      reason,
    });
  }
  return result;
}

export function duplicateMessage(match: DuplicateMatch, supplierName: string, billNumber: string | null): string {
  return match.reason === "same_number"
    ? `${supplierName} bill ${billNumber ?? ""} is already ${match.status === "confirmed" ? "recorded" : "waiting for review in another scan"}.`.replace("  ", " ")
    : `A bill from ${supplierName} with the same total and date is already ${match.status === "confirmed" ? "recorded" : "waiting for review in another scan"}.`;
}

/* ── month figures for the list ─────────────────────────────────────────── */

export interface MonthBill {
  kind: BillKind;
  status: string;
  invoiceDate: string | null;
  createdAt: string;
  totalCents: number | null;
}

/** Confirmed bills dated in `month` ("yyyy-mm"), credit notes taking money off. */
export function billedInMonth(rows: MonthBill[], month: string): { totalCents: number; count: number } {
  let totalCents = 0;
  let count = 0;
  for (const row of rows) {
    if (row.status !== "confirmed" || row.totalCents == null) continue;
    if (!(row.invoiceDate ?? row.createdAt.slice(0, 10)).startsWith(month)) continue;
    totalCents += signedCents(row.kind, row.totalCents);
    count += 1;
  }
  return { totalCents, count };
}
