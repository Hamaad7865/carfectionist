// Profit & loss for one period. Pure arithmetic over plain rows (the queries live in
// lib/supabase/queries/pnl.ts), so every rule below is covered by model.test.ts.
//
// The rules, in plain words:
//  - Accrual basis. Revenue is each ISSUED invoice on its issue date, minus credit notes, EX-VAT.
//    Void documents never count. VAT is never part of any figure here.
//  - Cost of goods is what the stock ledger recorded when the sale happened (stock_movements.unit_cost,
//    frozen at the sale). It is never re-priced with today's catalogue cost.
//  - A line that has no product (typed by hand) is revenue with an UNKNOWN cost. It is flagged, not guessed.
//    So is a catalogue product that is not a service and left no stock movement.
//  - Materials used on a job (job_card movements) belong to the invoice of that job. Materials on jobs with
//    no invoice in the period are reported separately and not counted.
//  - Expenses are counted on the bill date. A confirmed supplier bill whose lines are STOCK is not an expense:
//    the stock reaches the profit only when it is sold (cost of goods), so counting it again here would
//    charge the same tyres twice. That part is shown as "stock bought" and left out. Freight, non-stock items
//    and every manually typed expense stay in.

export type DocKind = "invoice" | "credit_note";

export interface PnlLine {
  id: string;
  productId: string | null;
  title: string;
  qty: number;
  /** Ex-VAT line total in cents, before any document-level discount. */
  netCents: number;
}

export interface PnlDoc {
  id: string;
  number: string | null;
  kind: DocKind;
  issueDate: string;
  /** Ex-VAT document subtotal in cents: AFTER any document-level discount. This is the revenue. */
  subtotalCents: number;
  customerId: string | null;
  jobId: string | null;
  companyId: string | null;
  staffId: string | null;
  lines: PnlLine[];
}

export interface PnlMovement {
  productId: string;
  /** Signed: negative = stock out (a sale), positive = stock back in (a credit note restock). */
  qty: number;
  unitCost: number;
  refType: "invoice" | "credit_note" | "job_card";
  refId: string;
  refLineId: string | null;
}

export interface PnlProduct {
  id: string;
  name: string;
  sku: string | null;
  kind: string;
  isStocked: boolean;
  category: string | null;
  brand: string | null;
}

export interface PnlExpense {
  id: string;
  category: string;
  supplierId: string | null;
  /** Ex-VAT, signed: a supplier credit note is negative. */
  amountCents: number;
  status: "paid" | "due";
  date: string;
  /** Part of amountCents that is stock (same sign as amountCents). 0 for a manual expense. */
  stockPortionCents: number;
}

export interface PnlInput {
  from: string;
  to: string;
  docs: PnlDoc[];
  movements: PnlMovement[];
  products: PnlProduct[];
  expenses: PnlExpense[];
  targetMarginPct: number;
  names: {
    customers: Record<string, string>;
    staff: Record<string, string>;
    suppliers: Record<string, string>;
    companies: Record<string, string>;
  };
}

export type ProductFlag = "negative" | "below_target" | "no_cost";

export interface ProductRow {
  key: string;
  productId: string | null;
  name: string;
  sku: string | null;
  kind: string;
  category: string | null;
  brand: string | null;
  units: number;
  revenueCents: number;
  /** Part of revenueCents sold with no cost on record. The rest is "known". */
  unknownRevenueCents: number;
  /** Cost of the known part; null when NOTHING sold has a cost on record (unknown, not zero). */
  costCents: number | null;
  /** Profit on the part with a known cost (known revenue minus cost). */
  profitCents: number | null;
  marginPct: number | null;
  /** Share of the shop's gross profit, only for rows with a known cost. */
  profitShare: number | null;
  /** Running share down the list sorted by profit: the Pareto line. */
  cumulativeShare: number | null;
  flags: ProductFlag[];
}

export interface GroupRow {
  key: string;
  label: string;
  revenueCents: number;
  costCents: number;
  grossCents: number;
  marginPct: number | null;
}

export interface ExpenseGroup {
  key: string;
  label: string;
  paidCents: number;
  dueCents: number;
  totalCents: number;
}

export interface DayRow {
  date: string;
  revenueCents: number;
  cogsCents: number;
  expensesCents: number;
  profitCents: number;
  cumulativeCents: number;
}

export interface PnlResult {
  from: string;
  to: string;
  revenueCents: number;
  cogsCents: number;
  grossCents: number;
  expensesCents: number;
  netCents: number;
  grossMarginPct: number | null;
  netMarginPct: number | null;
  /** Supplier-bill stock left out of expenses (it reaches the profit as cost of goods when sold). */
  stockBoughtCents: number;
  /** Revenue of lines whose cost is unknown. */
  unknownCostRevenueCents: number;
  unknownCostLines: number;
  /** Job materials on jobs with no invoice in the period: shown, not counted. */
  unbilledJobMaterialsCents: number;
  /** Revenue gap between the document subtotals and the sum of their lines (document discounts, rounding). */
  discountAdjustmentCents: number;
  invoiceCount: number;
  creditNoteCount: number;
  products: ProductRow[];
  lowMargin: { count: number; shortfallCents: number };
  daily: DayRow[];
  cuts: {
    byCategory: GroupRow[];
    byBrand: GroupRow[];
    byKind: GroupRow[];
    byCompany: GroupRow[] | null;
    byCustomer: GroupRow[];
    byStaff: GroupRow[];
    expensesByCategory: ExpenseGroup[];
    expensesBySupplier: ExpenseGroup[];
  };
}

/* ── helpers ────────────────────────────────────────────────────────────── */

/** Round half away from zero, like Postgres round(): Math.round breaks ties toward +infinity on negatives. */
export function roundHalfAway(value: number): number {
  const sign = value < 0 ? -1 : 1;
  return sign * Math.round(Math.abs(value) + 1e-9);
}

/** Cost of one stock movement in cents: a sale (qty < 0) is a positive cost, a restock a negative one. */
export function movementCostCents(movement: Pick<PnlMovement, "qty" | "unitCost">): number {
  const cents = roundHalfAway(-movement.qty * movement.unitCost * 100);
  return cents === 0 ? 0 : cents; // never -0
}

const sign = (kind: DocKind) => (kind === "credit_note" ? -1 : 1);

export function pct(part: number, whole: number): number | null {
  return whole === 0 ? null : roundHalfAway((part / whole) * 10_000) / 100;
}

/** Cost of each line of a document: its own movements; failing that, the document's movements for that product. */
function lineCosts(doc: PnlDoc, movements: PnlMovement[]): Map<string, number | null> {
  const byLine = new Map<string, number>();
  const byProduct = new Map<string, number>();
  const matched = new Set<string>();
  for (const m of movements) {
    const cents = movementCostCents(m);
    if (m.refLineId && doc.lines.some((l) => l.id === m.refLineId)) {
      byLine.set(m.refLineId, (byLine.get(m.refLineId) ?? 0) + cents);
      matched.add(m.refLineId);
    } else {
      byProduct.set(m.productId, (byProduct.get(m.productId) ?? 0) + cents);
    }
  }
  const out = new Map<string, number | null>();
  for (const line of doc.lines) {
    if (matched.has(line.id)) {
      out.set(line.id, byLine.get(line.id)!);
      continue;
    }
    const siblings = doc.lines.filter((l) => l.productId && l.productId === line.productId && !matched.has(l.id));
    if (line.productId && byProduct.has(line.productId) && siblings.length > 0) {
      // movements without a line id: share them across the lines of that product by quantity
      const qtyTotal = siblings.reduce((s, l) => s + l.qty, 0);
      const share = qtyTotal > 0 ? line.qty / qtyTotal : 1 / siblings.length;
      out.set(line.id, roundHalfAway(byProduct.get(line.productId)! * share));
      continue;
    }
    out.set(line.id, null);
  }
  return out;
}

function group<T>(rows: T[], keyOf: (row: T) => string, labelOf: (key: string) => string, valueOf: (row: T) => { revenue: number; cost: number }): GroupRow[] {
  const map = new Map<string, { revenue: number; cost: number }>();
  for (const row of rows) {
    const key = keyOf(row);
    const cur = map.get(key) ?? { revenue: 0, cost: 0 };
    const v = valueOf(row);
    cur.revenue += v.revenue;
    cur.cost += v.cost;
    map.set(key, cur);
  }
  return [...map.entries()]
    .map(([key, v]) => ({
      key,
      label: labelOf(key),
      revenueCents: v.revenue,
      costCents: v.cost,
      grossCents: v.revenue - v.cost,
      marginPct: pct(v.revenue - v.cost, v.revenue),
    }))
    .sort((a, b) => b.grossCents - a.grossCents || a.label.localeCompare(b.label));
}

/* ── the model ──────────────────────────────────────────────────────────── */

export function computePnl(input: PnlInput): PnlResult {
  const productById = new Map(input.products.map((p) => [p.id, p]));
  const docs = input.docs.filter((d) => d.issueDate >= input.from && d.issueDate <= input.to);
  const docIds = new Set(docs.map((d) => d.id));

  // job_card movements → the (first) invoice of that job in the period
  const jobInvoice = new Map<string, PnlDoc>();
  for (const d of [...docs].sort((a, b) => (a.issueDate + (a.number ?? "")).localeCompare(b.issueDate + (b.number ?? "")))) {
    if (d.kind === "invoice" && d.jobId && !jobInvoice.has(d.jobId)) jobInvoice.set(d.jobId, d);
  }
  const movementsByDoc = new Map<string, PnlMovement[]>();
  const jobMovementsByDoc = new Map<string, PnlMovement[]>();
  let unbilledJobMaterialsCents = 0;
  for (const m of input.movements) {
    if (m.refType === "job_card") {
      const doc = jobInvoice.get(m.refId);
      if (!doc) {
        unbilledJobMaterialsCents += movementCostCents(m);
        continue;
      }
      (jobMovementsByDoc.get(doc.id) ?? jobMovementsByDoc.set(doc.id, []).get(doc.id)!).push(m);
    } else if (docIds.has(m.refId)) {
      (movementsByDoc.get(m.refId) ?? movementsByDoc.set(m.refId, []).get(m.refId)!).push(m);
    }
  }

  type Acc = { revenue: number; knownRevenue: number; effKnownRevenue: number; cost: number; costKnown: boolean; units: number };
  const perProduct = new Map<string, Acc>(); // key: product id, "adhoc", or "job-materials"
  const touch = (key: string) => perProduct.get(key) ?? perProduct.set(key, { revenue: 0, knownRevenue: 0, effKnownRevenue: 0, cost: 0, costKnown: false, units: 0 }).get(key)!;

  let revenueCents = 0;
  let cogsCents = 0;
  let lineSum = 0;
  let unknownCostRevenueCents = 0;
  let unknownCostLines = 0;
  let lowCount = 0;
  let lowShortfall = 0;
  const target = input.targetMarginPct;
  const dayRevenue = new Map<string, number>();
  const dayCogs = new Map<string, number>();
  const docRows: { doc: PnlDoc; revenue: number; cost: number }[] = [];

  for (const doc of docs) {
    const s = sign(doc.kind);
    const revenue = s * doc.subtotalCents;
    const costs = lineCosts(doc, movementsByDoc.get(doc.id) ?? []);
    // A discount on the whole invoice lowers what every line really earned; margin FLAGS use that, so a
    // line that looks fine before the discount but sits under target after it is still caught.
    const lineTotal = doc.lines.reduce((sum, l) => sum + l.netCents, 0);
    const discountFactor = lineTotal > 0 ? doc.subtotalCents / lineTotal : 1;
    let docCost = 0;
    const accountedProducts = new Set<string>();

    for (const line of doc.lines) {
      const product = line.productId ? productById.get(line.productId) : undefined;
      const key = line.productId ?? "adhoc";
      const acc = touch(key);
      const lineRevenue = s * line.netCents;
      lineSum += lineRevenue;
      acc.revenue += lineRevenue;
      acc.units += s * line.qty;
      let cost = costs.get(line.id) ?? null;
      const isService = product?.kind === "service";
      // A credit note with no restock writes no stock movement: the cost of the original sale stands and
      // nothing comes back, so the credit line has a known cost of zero (it is not "unknown").
      if (cost == null && doc.kind === "credit_note" && line.productId) cost = 0;
      // A stock movement recorded at a cost of 0 on a paid line means the cost was never entered:
      // report it as unknown instead of showing a 100% margin.
      const zeroCost = cost === 0 && lineRevenue !== 0 && !isService && doc.kind !== "credit_note";
      if (cost == null || zeroCost) {
        if (!isService) {
          unknownCostRevenueCents += lineRevenue;
          unknownCostLines += 1;
        } else {
          acc.costKnown = true; // a service has no stock cost of its own
          acc.knownRevenue += lineRevenue;
          acc.effKnownRevenue += lineRevenue * discountFactor;
        }
        if (cost != null) acc.cost += cost; // keep any movement in the totals
      } else {
        acc.knownRevenue += lineRevenue;
        acc.effKnownRevenue += lineRevenue * discountFactor;
        acc.cost += cost; // a movement already carries its own sign (a restock is a negative cost)
        acc.costKnown = true;
        docCost += cost;
        // a sale below the shop's target margin
        const effective = lineRevenue * discountFactor;
        if (s === 1 && effective > 0 && ((effective - cost) / effective) * 100 < target) {
          lowCount += 1;
          lowShortfall += cost - Math.round((effective * (100 - target)) / 100); // how far the cost sits above what the target margin allows
        }
      }
      if (line.productId) accountedProducts.add(line.productId);
    }

    // movements of products that are not on any line (should not happen): keep them in the totals
    for (const m of movementsByDoc.get(doc.id) ?? []) {
      if (!accountedProducts.has(m.productId)) {
        const cents = movementCostCents(m);
        const acc = touch(m.productId);
        acc.cost += cents;
        acc.costKnown = true;
        docCost += cents;
      }
    }
    // materials used on the job behind this invoice
    for (const m of jobMovementsByDoc.get(doc.id) ?? []) {
      const cents = movementCostCents(m);
      const acc = touch("job-materials");
      acc.cost += cents;
      acc.costKnown = true;
      docCost += cents;
    }

    revenueCents += revenue;
    cogsCents += docCost;
    dayRevenue.set(doc.issueDate, (dayRevenue.get(doc.issueDate) ?? 0) + revenue);
    dayCogs.set(doc.issueDate, (dayCogs.get(doc.issueDate) ?? 0) + docCost);
    docRows.push({ doc, revenue, cost: docCost });
  }

  const discountAdjustmentCents = revenueCents - lineSum;
  const grossCents = revenueCents - cogsCents;

  /* products */
  const rows: ProductRow[] = [];
  for (const [key, acc] of perProduct) {
    const product = key === "adhoc" || key === "job-materials" ? undefined : productById.get(key);
    const isMaterials = key === "job-materials";
    const unknownRevenue = acc.revenue - acc.knownRevenue;
    const hasUnknown = !isMaterials && (key === "adhoc" || unknownRevenue !== 0 || !acc.costKnown);
    // nothing of this product has a cost on record: unknown, not zero
    const nothingKnown = !isMaterials && (!acc.costKnown || (acc.knownRevenue === 0 && unknownRevenue !== 0));
    const cost = nothingKnown ? null : acc.cost;
    const profit = cost == null ? null : acc.knownRevenue - cost;
    const marginPct = profit == null ? null : pct(profit, acc.knownRevenue);
    const effMargin = cost == null || acc.effKnownRevenue <= 0 ? marginPct : pct(acc.effKnownRevenue - cost, acc.effKnownRevenue);
    const flags: ProductFlag[] = [];
    if (hasUnknown) flags.push("no_cost");
    if (profit != null && profit < 0 && !isMaterials) flags.push("negative");
    else if (effMargin != null && effMargin < target && !isMaterials) flags.push("below_target");
    rows.push({
      key,
      productId: product?.id ?? null,
      name:
        key === "adhoc"
          ? "Typed-in lines (no product)"
          : isMaterials
            ? "Materials used on jobs"
            : product?.name ?? "Deleted product",
      sku: product?.sku ?? null,
      kind: isMaterials ? "materials" : product?.kind ?? (key === "adhoc" ? "adhoc" : "product"),
      category: product?.category ?? null,
      brand: product?.brand ?? null,
      units: Math.round(acc.units * 1000) / 1000,
      revenueCents: acc.revenue,
      unknownRevenueCents: nothingKnown ? acc.revenue : unknownRevenue,
      costCents: cost,
      profitCents: profit,
      marginPct,
      profitShare: null,
      cumulativeShare: null,
      flags,
    });
  }
  rows.sort((a, b) => (b.profitCents ?? -Infinity) - (a.profitCents ?? -Infinity) || b.revenueCents - a.revenueCents);
  const positiveTotal = rows.reduce((s, r) => s + Math.max(0, r.profitCents ?? 0), 0);
  let running = 0;
  for (const r of rows) {
    if (r.profitCents == null) continue;
    r.profitShare = positiveTotal > 0 ? roundHalfAway((r.profitCents / positiveTotal) * 10_000) / 100 : null;
    running += Math.max(0, r.profitCents);
    r.cumulativeShare = positiveTotal > 0 ? roundHalfAway((running / positiveTotal) * 10_000) / 100 : null;
  }

  /* expenses */
  const exps = input.expenses.filter((e) => e.date >= input.from && e.date <= input.to);
  let expensesCents = 0;
  let stockBoughtCents = 0;
  const dayExp = new Map<string, number>();
  const expCat = new Map<string, ExpenseGroup>();
  const expSup = new Map<string, ExpenseGroup>();
  const bump = (map: Map<string, ExpenseGroup>, key: string, label: string, e: PnlExpense, counted: number) => {
    const g = map.get(key) ?? { key, label, paidCents: 0, dueCents: 0, totalCents: 0 };
    if (e.status === "paid") g.paidCents += counted;
    else g.dueCents += counted;
    g.totalCents += counted;
    map.set(key, g);
  };
  for (const e of exps) {
    const stock = e.amountCents >= 0 ? Math.min(Math.max(e.stockPortionCents, 0), e.amountCents) : Math.max(Math.min(e.stockPortionCents, 0), e.amountCents);
    const counted = e.amountCents - stock;
    stockBoughtCents += stock;
    expensesCents += counted;
    dayExp.set(e.date, (dayExp.get(e.date) ?? 0) + counted);
    bump(expCat, e.category || "Other", e.category || "Other", e, counted);
    bump(expSup, e.supplierId ?? "none", e.supplierId ? input.names.suppliers[e.supplierId] ?? "Unknown supplier" : "No supplier (typed in)", e, counted);
  }
  const sortExp = (m: Map<string, ExpenseGroup>) => [...m.values()].filter((g) => g.totalCents !== 0).sort((a, b) => b.totalCents - a.totalCents);

  /* daily */
  const dates = new Set<string>([...dayRevenue.keys(), ...dayCogs.keys(), ...dayExp.keys()]);
  const daily: DayRow[] = [];
  let cumulative = 0;
  for (const date of [...dates].sort()) {
    const r = dayRevenue.get(date) ?? 0;
    const c = dayCogs.get(date) ?? 0;
    const x = dayExp.get(date) ?? 0;
    cumulative += r - c - x;
    daily.push({ date, revenueCents: r, cogsCents: c, expensesCents: x, profitCents: r - c - x, cumulativeCents: cumulative });
  }

  /* cuts (each document's revenue and cost, split by the attribute) */
  const cutDocs = docRows.map((d) => ({ ...d }));
  const nonAdhoc = rows.filter((r) => r.productId);
  const byCategory = group(nonAdhoc.filter((r) => r.costCents != null), (r) => r.category?.trim() || "Uncategorised", (k) => k, (r) => ({ revenue: r.revenueCents - r.unknownRevenueCents, cost: r.costCents ?? 0 }));
  const byBrand = group(nonAdhoc.filter((r) => r.costCents != null), (r) => r.brand?.trim() || "No brand", (k) => k, (r) => ({ revenue: r.revenueCents - r.unknownRevenueCents, cost: r.costCents ?? 0 }));
  const kindLabel = (k: string) => (k === "service" ? "Services" : k === "materials" ? "Job materials" : k === "adhoc" ? "Typed-in lines" : "Products");
  const byKind = group(rows.filter((r) => r.costCents != null), (r) => (r.kind === "service" ? "service" : r.kind === "materials" ? "materials" : "product"), kindLabel, (r) => ({ revenue: r.revenueCents - r.unknownRevenueCents, cost: r.costCents ?? 0 }));
  const companies = new Set(cutDocs.map((d) => d.doc.companyId ?? "none"));
  const byCompany =
    Object.keys(input.names.companies).length > 1 || companies.size > 1
      ? group(cutDocs, (d) => d.doc.companyId ?? "none", (k) => input.names.companies[k] ?? "Main company", (d) => ({ revenue: d.revenue, cost: d.cost }))
      : null;
  const byCustomer = group(cutDocs, (d) => d.doc.customerId ?? "none", (k) => input.names.customers[k] ?? "Walk-in customer", (d) => ({ revenue: d.revenue, cost: d.cost })).slice(0, 10);
  const byStaff = group(cutDocs, (d) => d.doc.staffId ?? "none", (k) => input.names.staff[k] ?? "Not recorded", (d) => ({ revenue: d.revenue, cost: d.cost }));

  const netCents = grossCents - expensesCents;
  return {
    from: input.from,
    to: input.to,
    revenueCents,
    cogsCents,
    grossCents,
    expensesCents,
    netCents,
    grossMarginPct: pct(grossCents, revenueCents),
    netMarginPct: pct(netCents, revenueCents),
    stockBoughtCents,
    unknownCostRevenueCents,
    unknownCostLines,
    unbilledJobMaterialsCents,
    discountAdjustmentCents,
    invoiceCount: docs.filter((d) => d.kind === "invoice").length,
    creditNoteCount: docs.filter((d) => d.kind === "credit_note").length,
    products: rows,
    lowMargin: { count: lowCount, shortfallCents: Math.max(0, lowShortfall) },
    daily,
    cuts: {
      byCategory,
      byBrand,
      byKind,
      byCompany,
      byCustomer,
      byStaff,
      expensesByCategory: sortExp(expCat),
      expensesBySupplier: sortExp(expSup),
    },
  };
}

/** Headline movement against an earlier period: the amount and the percent (null when there was nothing to compare). */
export function delta(current: number, previous: number | null): { cents: number; pct: number | null } | null {
  if (previous == null) return null;
  const cents = current - previous;
  return { cents, pct: previous === 0 ? null : roundHalfAway((cents / Math.abs(previous)) * 10_000) / 100 };
}
