// Everything on a supplier's profile page, as pure functions over plain rows: spend over time, how each product's
// price has drifted, on-time delivery, whether another supplier sells the same product cheaper, and the
// price-increase alerts. The queries live in lib/supabase/queries/supplier-profile.ts.
import { PRICE_SPIKE_PCT } from "@/lib/invoice-reader/review-math";
import { muDate } from "@/lib/mu-date";

export interface SpendBill {
  /** "yyyy-mm-dd" */
  date: string;
  /** Ex-VAT plus VAT, signed: a credit note is negative. */
  totalCents: number;
}

export interface MonthSpend {
  month: string;
  cents: number;
}

/** The last `months` calendar months ending at `endMonth` ("yyyy-mm"), zero-filled, oldest first. */
export function spendByMonth(bills: SpendBill[], endMonth: string, months = 12): MonthSpend[] {
  const [ey, em] = endMonth.split("-").map(Number);
  const list: MonthSpend[] = [];
  for (let i = months - 1; i >= 0; i -= 1) {
    const index = ey * 12 + (em - 1) - i;
    list.push({ month: `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`, cents: 0 });
  }
  const byMonth = new Map(list.map((m) => [m.month, m]));
  for (const bill of bills) {
    const row = byMonth.get(bill.date.slice(0, 7));
    if (row) row.cents += bill.totalCents;
  }
  return list;
}

export interface CostEvent {
  productId: string;
  productName: string;
  supplierId: string | null;
  /** The unit cost this supplier's bill set. */
  newCost: number;
  oldCost: number;
  /** ISO timestamp or date. */
  at: string;
}

export interface PriceDrift {
  productId: string;
  productName: string;
  firstCost: number;
  latestCost: number;
  /** Percent from first to latest, 2 decimals; null when the first cost was 0. */
  driftPct: number | null;
  changes: number;
  /** Costs in time order, for a sparkline. */
  series: number[];
  latestAt: string;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Per product, how this supplier's price moved over the events given (any order in). */
export function priceDrift(events: CostEvent[]): PriceDrift[] {
  const by = new Map<string, CostEvent[]>();
  for (const e of events) (by.get(e.productId) ?? by.set(e.productId, []).get(e.productId)!).push(e);
  return [...by.values()]
    .map((list) => {
      const sorted = [...list].sort((a, b) => a.at.localeCompare(b.at));
      // old_cost on a history row is the product's cost whoever set it, so it is NOT this supplier's previous
      // price. This supplier's price series is its own consecutive new_cost values.
      const first = sorted[0].newCost;
      const latest = sorted[sorted.length - 1];
      return {
        productId: latest.productId,
        productName: latest.productName,
        firstCost: first,
        latestCost: latest.newCost,
        driftPct: first > 0 ? round2(((latest.newCost - first) / first) * 100) : null,
        changes: sorted.length,
        series: sorted.map((e) => e.newCost),
        latestAt: latest.at,
      };
    })
    .sort((a, b) => Math.abs(b.driftPct ?? 0) - Math.abs(a.driftPct ?? 0) || a.productName.localeCompare(b.productName));
}

export interface PriceAlert {
  productId: string;
  productName: string;
  oldCost: number;
  newCost: number;
  pct: number;
  at: string;
  isSpike: boolean;
}

/** Cost rises since `sinceIso`, biggest first. A rise over PRICE_SPIKE_PCT is a spike. */
export function priceIncreaseAlerts(events: CostEvent[], sinceIso: string): PriceAlert[] {
  // compare each bill's cost with the SAME supplier's previous cost for that product; a first-ever bill has none
  const prevCost = new Map<string, number>();
  const withBaseline: (CostEvent & { baseline: number })[] = [];
  for (const e of [...events].sort((a, b) => a.at.localeCompare(b.at))) {
    const before = prevCost.get(e.productId);
    if (before != null) withBaseline.push({ ...e, baseline: before });
    prevCost.set(e.productId, e.newCost);
  }
  return withBaseline
    .filter((e) => e.at >= sinceIso && e.baseline > 0 && e.newCost > e.baseline)
    .map((e) => {
      const pct = round2(((e.newCost - e.baseline) / e.baseline) * 100);
      return { productId: e.productId, productName: e.productName, oldCost: e.baseline, newCost: e.newCost, pct, at: e.at, isSpike: pct > PRICE_SPIKE_PCT };
    })
    .sort((a, b) => b.pct - a.pct || b.at.localeCompare(a.at));
}

export interface Delivery {
  /** "yyyy-mm-dd" promised */
  expected: string | null;
  /** ISO timestamp the order was received */
  receivedAt: string | null;
}

export interface OnTime {
  measured: number;
  onTime: number;
  late: number;
  /** null when nothing could be measured. */
  onTimePct: number | null;
  /** Average days late over the late ones. */
  avgDaysLate: number | null;
}

/** Orders with both a promised date and a received date; received on or before the promised day is on time. */
export function onTimeDelivery(orders: Delivery[]): OnTime {
  let onTime = 0;
  let late = 0;
  let lateDays = 0;
  for (const o of orders) {
    if (!o.expected || !o.receivedAt) continue;
    // the promised day is a Mauritius calendar day, so the received time is read as one (UTC+4), not as UTC
    const days = Math.round((Date.parse(`${muDate(o.receivedAt)}T00:00:00Z`) - Date.parse(`${o.expected}T00:00:00Z`)) / 86_400_000);
    if (days <= 0) onTime += 1;
    else {
      late += 1;
      lateDays += days;
    }
  }
  const measured = onTime + late;
  return { measured, onTime, late, onTimePct: measured ? round2((onTime / measured) * 100) : null, avgDaysLate: late ? round2(lateDays / late) : null };
}

export interface LatestCost {
  productId: string;
  productName: string;
  supplierId: string | null;
  supplierName: string;
  cost: number;
  at: string;
}

export interface CheaperOption {
  productId: string;
  productName: string;
  thisCost: number;
  otherSupplierId: string | null;
  otherSupplierName: string;
  otherCost: number;
  savingPct: number;
}

/**
 * For each product this supplier sells, the cheapest OTHER supplier's latest cost when it is lower. Only each
 * supplier's most recent cost for a product is compared, and a cost older than `maxAgeDays` is ignored
 * (an old price says little about today).
 */
export function cheaperElsewhere(supplierId: string, costs: LatestCost[], todayIso: string, maxAgeDays = 365): CheaperOption[] {
  const cutoff = new Date(Date.parse(todayIso) - maxAgeDays * 86_400_000).toISOString();
  const latest = new Map<string, LatestCost>(); // productId:supplierId -> newest
  for (const c of costs) {
    const key = `${c.productId}:${c.supplierId ?? "none"}`;
    const cur = latest.get(key);
    if (!cur || c.at > cur.at) latest.set(key, c);
  }
  const mine = [...latest.values()].filter((c) => c.supplierId === supplierId && c.cost > 0);
  const out: CheaperOption[] = [];
  for (const m of mine) {
    if (m.at < cutoff) continue; // this supplier's own cost is old too: an old price says little about today
    const others = [...latest.values()].filter((c) => c.productId === m.productId && c.supplierId !== supplierId && c.supplierId != null && c.cost > 0 && c.at >= cutoff);
    const best = others.sort((a, b) => a.cost - b.cost || a.supplierName.localeCompare(b.supplierName))[0];
    if (best && best.cost < m.cost) {
      out.push({ productId: m.productId, productName: m.productName, thisCost: m.cost, otherSupplierId: best.supplierId, otherSupplierName: best.supplierName, otherCost: best.cost, savingPct: round2(((m.cost - best.cost) / m.cost) * 100) });
    }
  }
  return out.sort((a, b) => b.savingPct - a.savingPct || a.productName.localeCompare(b.productName));
}
