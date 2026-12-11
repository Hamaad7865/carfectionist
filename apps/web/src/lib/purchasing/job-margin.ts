// A job's true margin: what it was invoiced (ex-VAT, minus credit notes) against what its materials really cost.
// A line whose cost was never recorded is ESTIMATED from the latest supplier-bill cost of that product when one
// exists, and labelled as an estimate; with no bill cost either, it stays "unknown" and is not guessed.
import { movementCostCents, roundHalfAway } from "@/lib/pnl/model";

export interface JobInvoiceLine {
  id: string;
  productId: string | null;
  title: string;
  qty: number;
  netCents: number;
  isService: boolean;
  /** Only stocked products leave stock when sold, so only they have a recorded cost to find or estimate. */
  isStocked: boolean;
}

export interface JobInvoice {
  id: string;
  kind: "invoice" | "credit_note";
  /** Ex-VAT document subtotal in cents (after any whole-invoice discount). */
  subtotalCents: number;
  lines: JobInvoiceLine[];
}

export interface JobMovement {
  productId: string;
  qty: number;
  unitCost: number;
  /** invoice / credit-note id, or the job id for job-card consumption. */
  refId: string;
  refLineId: string | null;
}

export interface JobMargin {
  revenueCents: number;
  recordedCostCents: number;
  /** Cost of lines with no recorded cost, estimated from the latest supplier bill. */
  estimatedCostCents: number;
  unknownRevenueCents: number;
  grossCents: number;
  marginPct: number | null;
  /** True when part of the cost is estimated or unknown, so the margin is not final. */
  provisional: boolean;
  estimatedLines: string[];
  unknownLines: string[];
}

export function jobMargin(invoices: JobInvoice[], movements: JobMovement[], latestBillCost: Record<string, number>): JobMargin {
  let revenue = 0;
  let recorded = 0;
  let estimated = 0;
  let unknownRevenue = 0;
  const estimatedLines: string[] = [];
  const unknownLines: string[] = [];
  const bySource = new Map<string, JobMovement[]>();
  for (const m of movements) (bySource.get(m.refId) ?? bySource.set(m.refId, []).get(m.refId)!).push(m);

  for (const inv of invoices) {
    const sign = inv.kind === "credit_note" ? -1 : 1;
    revenue += sign * inv.subtotalCents;
    // a whole-invoice discount lowers what every line really brought in
    const lineTotal = inv.lines.reduce((s, l) => s + l.netCents, 0);
    const discountFactor = lineTotal > 0 ? inv.subtotalCents / lineTotal : 1;
    const mine = bySource.get(inv.id) ?? [];
    for (const m of mine) recorded += movementCostCents(m);
    for (const line of inv.lines) {
      // services, typed-in lines and products that are not stocked leave no stock movement and have no
      // goods cost to look for: they are not "unknown", and they are never estimated (that would double count
      // anything also consumed on the job card)
      if (line.isService || !line.productId || !line.isStocked) continue;
      const lineMoves = mine.filter((m) => m.refLineId === line.id || (m.refLineId == null && m.productId === line.productId));
      const hasRecorded = lineMoves.some((m) => m.unitCost > 0);
      if (hasRecorded || sign === -1) continue;
      const billCost = latestBillCost[line.productId];
      if (billCost && billCost > 0) {
        estimated += roundHalfAway(line.qty * billCost * 100);
        estimatedLines.push(line.title);
      } else {
        unknownRevenue += Math.round(line.netCents * discountFactor);
        unknownLines.push(line.title);
      }
    }
  }
  // job-card consumption belongs to the job itself
  const jobCards = movements.filter((m) => !invoices.some((i) => i.id === m.refId));
  for (const m of jobCards) recorded += movementCostCents(m);

  const cost = recorded + estimated;
  const gross = revenue - cost;
  return {
    revenueCents: revenue,
    recordedCostCents: recorded,
    estimatedCostCents: estimated,
    unknownRevenueCents: unknownRevenue,
    grossCents: gross,
    marginPct: revenue === 0 ? null : roundHalfAway((gross / revenue) * 10_000) / 100,
    provisional: estimated > 0 || unknownRevenue !== 0,
    estimatedLines,
    unknownLines,
  };
}
