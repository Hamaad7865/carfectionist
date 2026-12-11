// Three-way match: what was ORDERED (purchase order), what was RECEIVED (stock in), what was BILLED (the
// supplier bill being reviewed). Pure rules; the screen and the tests read the same function.

/** A billed unit cost within this many percent of the ordered cost counts as the same price. */
export const PO_PRICE_TOLERANCE_PCT = 1;

export interface BillLine {
  id: string;
  productId: string | null;
  description: string;
  qty: number;
  unitCost: number;
}

export interface PoLine {
  id: string;
  productId: string;
  name: string;
  qtyOrdered: number;
  qtyReceived: number;
  unitCost: number;
  /** Quantity already billed on earlier CONFIRMED bills matched to this order. */
  qtyBilledBefore?: number;
}

export interface PoSummary {
  id: string;
  reference: string | null;
  status: string;
  date: string | null;
  lines: PoLine[];
}

export type MatchIssue =
  | "no_product"
  | "not_on_order"
  | "billed_more_than_ordered"
  | "billed_more_than_received"
  | "billed_less_than_ordered"
  | "price_up"
  | "price_down";

export type MatchSeverity = "ok" | "info" | "warn" | "error";

export interface LineMatch {
  billLineId: string;
  poLineId: string | null;
  issues: MatchIssue[];
  severity: MatchSeverity;
  billedQty: number;
  orderedQty: number | null;
  receivedQty: number | null;
  billedCost: number;
  orderedCost: number | null;
  pricePct: number | null;
}

export interface PoMatch {
  lines: LineMatch[];
  /** Ordered lines that appear nowhere on the bill. */
  unbilled: PoLine[];
  counts: Record<MatchSeverity, number>;
  /** Every line agrees with the order. */
  clean: boolean;
}

const SEVERITY_ORDER: MatchSeverity[] = ["ok", "info", "warn", "error"];
const worst = (a: MatchSeverity, b: MatchSeverity) => (SEVERITY_ORDER.indexOf(a) >= SEVERITY_ORDER.indexOf(b) ? a : b);

const SEVERITY_OF: Record<MatchIssue, MatchSeverity> = {
  no_product: "info",
  not_on_order: "error",
  billed_more_than_ordered: "error",
  billed_more_than_received: "warn",
  billed_less_than_ordered: "info",
  price_up: "warn",
  price_down: "info",
};

export function matchBillToPo(lines: BillLine[], po: PoSummary): PoMatch {
  // The same product can be on several bill lines: share one order line between them in bill order.
  const billedSoFar = new Map<string, number>();
  const used = new Set<string>();
  const out: LineMatch[] = lines.map((line) => {
    const base = { billLineId: line.id, billedQty: line.qty, billedCost: line.unitCost };
    if (!line.productId) {
      return { ...base, poLineId: null, issues: ["no_product"], severity: SEVERITY_OF.no_product, orderedQty: null, receivedQty: null, orderedCost: null, pricePct: null };
    }
    const poLine = po.lines.find((l) => l.productId === line.productId);
    if (!poLine) {
      return { ...base, poLineId: null, issues: ["not_on_order"], severity: SEVERITY_OF.not_on_order, orderedQty: null, receivedQty: null, orderedCost: null, pricePct: null };
    }
    used.add(poLine.id);
    const before = billedSoFar.get(poLine.id) ?? poLine.qtyBilledBefore ?? 0;
    const billedTotal = before + line.qty;
    billedSoFar.set(poLine.id, billedTotal);

    const issues: MatchIssue[] = [];
    if (billedTotal - poLine.qtyOrdered > 0.0005) issues.push("billed_more_than_ordered");
    else if (poLine.qtyOrdered - billedTotal > 0.0005) issues.push("billed_less_than_ordered");
    if (billedTotal - poLine.qtyReceived > 0.0005) issues.push("billed_more_than_received");

    let pricePct: number | null = null;
    if (poLine.unitCost > 0) {
      const rawPct = ((line.unitCost - poLine.unitCost) / poLine.unitCost) * 100;
      pricePct = Math.round(rawPct * 100) / 100; // for display; the tolerance test uses the unrounded figure
      if (Math.abs(rawPct) > PO_PRICE_TOLERANCE_PCT + 1e-9) issues.push(rawPct > 0 ? "price_up" : "price_down");
    } else if (line.unitCost > 0) {
      issues.push("price_up"); // ordered at no cost, billed at a cost
    }
    const severity = issues.reduce<MatchSeverity>((s, i) => worst(s, SEVERITY_OF[i]), "ok");
    return { ...base, poLineId: poLine.id, issues, severity, orderedQty: poLine.qtyOrdered, receivedQty: poLine.qtyReceived, orderedCost: poLine.unitCost, pricePct };
  });

  const counts: Record<MatchSeverity, number> = { ok: 0, info: 0, warn: 0, error: 0 };
  for (const l of out) counts[l.severity] += 1;
  const unbilled = po.lines.filter((l) => !used.has(l.id));
  return { lines: out, unbilled, counts, clean: out.length > 0 && counts.warn === 0 && counts.error === 0 && counts.info === 0 && unbilled.length === 0 };
}

export interface RankedPo {
  po: PoSummary;
  /** Bill lines whose product is on this order. */
  matchedLines: number;
  /** Ordered products that are on the bill. */
  coverage: number;
  score: number;
}

/**
 * Open orders of the supplier, best first: more of the bill's products on the order, and the order's
 * products on the bill; a fully received order ranks above one still waiting, then the newest.
 */
export function rankPurchaseOrders(lines: BillLine[], pos: PoSummary[]): RankedPo[] {
  const billed = new Set(lines.map((l) => l.productId).filter((id): id is string => !!id));
  return pos
    .map((po) => {
      const orderProducts = new Set(po.lines.map((l) => l.productId));
      const matchedLines = lines.filter((l) => l.productId && orderProducts.has(l.productId)).length;
      const onBill = [...orderProducts].filter((id) => billed.has(id)).length;
      const coverage = orderProducts.size ? onBill / orderProducts.size : 0;
      const received = po.status === "received" ? 0.2 : po.status === "partially_received" ? 0.1 : 0;
      // an order whose goods are already all billed is the least likely home for a new bill
      const fullyBilled = po.lines.length > 0 && po.lines.every((l) => (l.qtyBilledBefore ?? 0) >= l.qtyOrdered - 0.0005);
      return { po, matchedLines, coverage, score: matchedLines + coverage + received - (fullyBilled ? 5 : 0) };
    })
    .filter((r) => r.matchedLines > 0)
    .sort((a, b) => b.score - a.score || (b.po.date ?? "").localeCompare(a.po.date ?? "") || a.po.id.localeCompare(b.po.id));
}

export const ISSUE_TEXT: Record<MatchIssue, string> = {
  no_product: "Not matched to a product, so it cannot be checked against the order.",
  not_on_order: "This product is not on the purchase order.",
  billed_more_than_ordered: "Billed for more than was ordered (counting earlier bills on this order).",
  billed_more_than_received: "Billed for more than has been received into stock.",
  billed_less_than_ordered: "Billed for less than was ordered.",
  price_up: "The bill's price is higher than the order's.",
  price_down: "The bill's price is lower than the order's.",
};
