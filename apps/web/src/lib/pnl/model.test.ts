import { describe, expect, it } from "vitest";
import {
  computePnl, delta, movementCostCents, roundHalfAway,
  type PnlDoc, type PnlExpense, type PnlInput, type PnlMovement, type PnlProduct,
} from "./model";

const FROM = "2026-11-01";
const TO = "2026-11-30";

const tyre: PnlProduct = { id: "p-tyre", name: "Michelin Primacy 4", sku: "MP4", kind: "product", isStocked: true, category: "Tyres", brand: "Michelin", };
const valve: PnlProduct = { id: "p-valve", name: "Valve TR413", sku: null, kind: "product", isStocked: true, category: "Parts", brand: null };
const wash: PnlProduct = { id: "p-wash", name: "Full wash", sku: null, kind: "service", isStocked: false, category: "Services", brand: null };
const fee: PnlProduct = { id: "p-fee", name: "Disposal fee", sku: null, kind: "product", isStocked: false, category: null, brand: null };

const doc = (over: Partial<PnlDoc> & { id: string }): PnlDoc => ({
  number: over.id.toUpperCase(),
  kind: "invoice",
  issueDate: "2026-11-10",
  subtotalCents: 0,
  customerId: null,
  jobId: null,
  companyId: null,
  staffId: null,
  lines: [],
  ...over,
});

const mv = (over: Partial<PnlMovement> & { refId: string; productId: string }): PnlMovement => ({
  qty: -1,
  unitCost: 0,
  refType: "invoice",
  refLineId: null,
  ...over,
});

const base = (over: Partial<PnlInput> = {}): PnlInput => ({
  from: FROM,
  to: TO,
  docs: [],
  movements: [],
  products: [tyre, valve, wash, fee],
  expenses: [],
  targetMarginPct: 30,
  names: { customers: {}, staff: {}, suppliers: { s1: "Associated Commercial" }, companies: {} },
  ...over,
});

const exp = (over: Partial<PnlExpense> & { id: string }): PnlExpense => ({
  category: "Supplies", supplierId: null, amountCents: 0, status: "due", date: "2026-11-12", stockPortionCents: 0, ...over,
});

describe("rounding", () => {
  it("rounds half away from zero, also for negatives", () => {
    expect(roundHalfAway(0.5)).toBe(1);
    expect(roundHalfAway(-0.5)).toBe(-1);
    expect(roundHalfAway(2.5)).toBe(3);
    expect(roundHalfAway(-2.5)).toBe(-3);
  });
  it("turns a sale into a positive cost and a restock into a negative one", () => {
    expect(movementCostCents({ qty: -2, unitCost: 300 })).toBe(60_000);
    expect(movementCostCents({ qty: 1, unitCost: 300 })).toBe(-30_000);
    expect(movementCostCents({ qty: -1, unitCost: 0.005 })).toBe(1);
    expect(movementCostCents({ qty: 1, unitCost: 0.005 })).toBe(-1);
    expect(Object.is(movementCostCents({ qty: -1, unitCost: 0 }), -0)).toBe(false);
  });
});

describe("revenue, cost of goods and profit", () => {
  it("uses the cost frozen on the stock movement and counts revenue ex-VAT", () => {
    const r = computePnl(base({
      docs: [doc({ id: "inv1", subtotalCents: 100_000, lines: [{ id: "l1", productId: tyre.id, title: "tyre", qty: 2, netCents: 100_000 }] })],
      movements: [mv({ refId: "inv1", productId: tyre.id, qty: -2, unitCost: 300, refLineId: "l1" })],
    }));
    expect(r.revenueCents).toBe(100_000);
    expect(r.cogsCents).toBe(60_000);
    expect(r.grossCents).toBe(40_000);
    expect(r.grossMarginPct).toBe(40);
    const row = r.products.find((p) => p.productId === tyre.id)!;
    expect(row.units).toBe(2);
    expect(row.costCents).toBe(60_000);
    expect(row.profitShare).toBe(100);
    expect(row.flags).toEqual([]);
  });

  it("takes credit notes off revenue and gives the restocked cost back", () => {
    const r = computePnl(base({
      docs: [
        doc({ id: "inv1", subtotalCents: 100_000, lines: [{ id: "l1", productId: tyre.id, title: "tyre", qty: 2, netCents: 100_000 }] }),
        doc({ id: "cn1", kind: "credit_note", subtotalCents: 50_000, issueDate: "2026-11-15", lines: [{ id: "c1", productId: tyre.id, title: "tyre", qty: 1, netCents: 50_000 }] }),
      ],
      movements: [
        mv({ refId: "inv1", productId: tyre.id, qty: -2, unitCost: 300, refLineId: "l1" }),
        mv({ refId: "cn1", productId: tyre.id, qty: 1, unitCost: 300, refType: "credit_note", refLineId: "c1" }),
      ],
    }));
    expect(r.revenueCents).toBe(50_000);
    expect(r.cogsCents).toBe(30_000);
    expect(r.grossCents).toBe(20_000);
    expect(r.creditNoteCount).toBe(1);
    expect(r.products[0].units).toBe(1);
  });

  it("flags typed-in lines as revenue with an unknown cost instead of guessing", () => {
    const r = computePnl(base({
      docs: [doc({ id: "inv1", subtotalCents: 30_000, lines: [{ id: "l1", productId: null, title: "Custom bracket", qty: 1, netCents: 30_000 }] })],
    }));
    expect(r.revenueCents).toBe(30_000);
    expect(r.cogsCents).toBe(0);
    expect(r.unknownCostRevenueCents).toBe(30_000);
    expect(r.unknownCostLines).toBe(1);
    const row = r.products[0];
    expect(row.costCents).toBeNull();
    expect(row.profitCents).toBeNull();
    expect(row.marginPct).toBeNull();
    expect(row.flags).toEqual(["no_cost"]);
  });

  it("does not guess a cost for a non-stock product, but a service legitimately has none", () => {
    const r = computePnl(base({
      docs: [doc({ id: "inv1", subtotalCents: 12_000, lines: [
        { id: "a", productId: fee.id, title: "fee", qty: 1, netCents: 2_000 },
        { id: "b", productId: wash.id, title: "wash", qty: 1, netCents: 10_000 },
      ] })],
    }));
    expect(r.products.find((p) => p.productId === fee.id)!.flags).toEqual(["no_cost"]);
    const washRow = r.products.find((p) => p.productId === wash.id)!;
    expect(washRow.costCents).toBe(0);
    expect(washRow.flags).toEqual([]);
    expect(r.unknownCostLines).toBe(1);
  });

  it("gives job materials to the job's invoice and reports materials on unbilled jobs separately", () => {
    const r = computePnl(base({
      docs: [doc({ id: "inv1", jobId: "job1", subtotalCents: 10_000, lines: [{ id: "b", productId: wash.id, title: "wash", qty: 1, netCents: 10_000 }] })],
      movements: [
        mv({ refId: "job1", productId: valve.id, qty: -1, unitCost: 12.5, refType: "job_card" }),
        mv({ refId: "job-nobody", productId: valve.id, qty: -2, unitCost: 10, refType: "job_card" }),
      ],
    }));
    expect(r.cogsCents).toBe(1_250);
    expect(r.unbilledJobMaterialsCents).toBe(2_000);
    expect(r.products.find((p) => p.key === "job-materials")!.costCents).toBe(1_250);
    expect(r.cuts.byKind.map((k) => k.key).sort()).toEqual(["materials", "service"]);
  });

  it("shows document discounts as a gap so product revenue plus the gap equals the headline", () => {
    const r = computePnl(base({
      docs: [doc({ id: "inv1", subtotalCents: 90_000, lines: [{ id: "l1", productId: tyre.id, title: "tyre", qty: 1, netCents: 100_000 }] })],
      movements: [mv({ refId: "inv1", productId: tyre.id, qty: -1, unitCost: 500, refLineId: "l1" })],
    }));
    expect(r.revenueCents).toBe(90_000);
    expect(r.discountAdjustmentCents).toBe(-10_000);
    const productRevenue = r.products.reduce((s, p) => s + p.revenueCents, 0);
    expect(productRevenue + r.discountAdjustmentCents).toBe(r.revenueCents);
  });

  it("shares movements that carry no line id across the lines of that product by quantity", () => {
    const r = computePnl(base({
      docs: [doc({ id: "inv1", subtotalCents: 60_000, lines: [
        { id: "a", productId: tyre.id, title: "tyre", qty: 1, netCents: 20_000 },
        { id: "b", productId: tyre.id, title: "tyre", qty: 3, netCents: 40_000 },
      ] })],
      movements: [mv({ refId: "inv1", productId: tyre.id, qty: -4, unitCost: 100 })],
    }));
    expect(r.cogsCents).toBe(40_000);
    expect(r.unknownCostLines).toBe(0);
  });

  it("ignores documents outside the period", () => {
    const r = computePnl(base({
      docs: [
        doc({ id: "old", issueDate: "2026-10-31", subtotalCents: 999 }),
        doc({ id: "new", issueDate: "2026-12-01", subtotalCents: 999 }),
        doc({ id: "in", issueDate: "2026-11-30", subtotalCents: 500 }),
      ],
    }));
    expect(r.revenueCents).toBe(500);
    expect(r.invoiceCount).toBe(1);
  });

  it("treats a recorded cost of zero on a paid stock line as no cost on record", () => {
    const r = computePnl(base({
      docs: [doc({ id: "inv1", subtotalCents: 10_000, lines: [{ id: "a", productId: tyre.id, title: "tyre", qty: 1, netCents: 10_000 }] })],
      movements: [mv({ refId: "inv1", productId: tyre.id, unitCost: 0, refLineId: "a" })],
    }));
    expect(r.unknownCostRevenueCents).toBe(10_000);
    expect(r.products[0].flags).toEqual(["no_cost"]);
    expect(r.products[0].costCents).toBeNull();
    // a free (zero-price) item with zero cost is not unknown
    const free = computePnl(base({
      docs: [doc({ id: "inv2", subtotalCents: 0, lines: [{ id: "a", productId: tyre.id, title: "gift", qty: 1, netCents: 0 }] })],
      movements: [mv({ refId: "inv2", productId: tyre.id, unitCost: 0, refLineId: "a" })],
    }));
    expect(free.unknownCostLines).toBe(0);
  });

  it("flags a product sold at a loss and one under the target margin, and counts the lines below target", () => {
    const r = computePnl(base({
      docs: [doc({ id: "inv1", subtotalCents: 30_000, lines: [
        { id: "a", productId: tyre.id, title: "tyre", qty: 1, netCents: 10_000 },
        { id: "b", productId: valve.id, title: "valve", qty: 1, netCents: 10_000 },
        { id: "c", productId: fee.id, title: "fee", qty: 1, netCents: 10_000 },
      ] })],
      movements: [
        mv({ refId: "inv1", productId: tyre.id, unitCost: 120, refLineId: "a" }), // loss
        mv({ refId: "inv1", productId: valve.id, unitCost: 80, refLineId: "b" }), // 20% < 30%
        mv({ refId: "inv1", productId: fee.id, unitCost: 10, refLineId: "c" }), // 90%
      ],
    }));
    expect(r.products.find((p) => p.productId === tyre.id)!.flags).toEqual(["negative"]);
    expect(r.products.find((p) => p.productId === valve.id)!.flags).toEqual(["below_target"]);
    expect(r.products.find((p) => p.productId === fee.id)!.flags).toEqual([]);
    expect(r.lowMargin.count).toBe(2);
    // valve: target revenue*0.7 = 7000 vs cost 8000 -> 1000 short... tyre: 7000 vs 12000 -> 5000 short
    expect(r.lowMargin.shortfallCents).toBe(6_000);
  });

  it("orders the Pareto list by profit with a running share", () => {
    const r = computePnl(base({
      docs: [doc({ id: "inv1", subtotalCents: 30_000, lines: [
        { id: "a", productId: tyre.id, title: "tyre", qty: 1, netCents: 20_000 },
        { id: "b", productId: valve.id, title: "valve", qty: 1, netCents: 10_000 },
      ] })],
      movements: [
        mv({ refId: "inv1", productId: tyre.id, unitCost: 100, refLineId: "a" }), // profit 10000
        mv({ refId: "inv1", productId: valve.id, unitCost: 50, refLineId: "b" }), // profit 5000
      ],
    }));
    expect(r.products.map((p) => p.productId)).toEqual([tyre.id, valve.id]);
    expect(r.products.map((p) => p.profitShare)).toEqual([66.67, 33.33]);
    expect(r.products.map((p) => p.cumulativeShare)).toEqual([66.67, 100]);
  });
});

describe("review cases", () => {
  it("does not call a credit note without a restock 'no cost on record'", () => {
    const r = computePnl(base({
      docs: [
        doc({ id: "inv1", subtotalCents: 100_000, lines: [{ id: "l1", productId: tyre.id, title: "tyre", qty: 2, netCents: 100_000 }] }),
        doc({ id: "cn1", kind: "credit_note", subtotalCents: 50_000, issueDate: "2026-11-15", lines: [{ id: "c1", productId: tyre.id, title: "tyre", qty: 1, netCents: 50_000 }] }),
      ],
      movements: [mv({ refId: "inv1", productId: tyre.id, qty: -2, unitCost: 300, refLineId: "l1" })], // no movement for the credit note
    }));
    expect(r.unknownCostLines).toBe(0);
    expect(r.unknownCostRevenueCents).toBe(0);
    expect(r.products[0].flags).not.toContain("no_cost");
    expect(r.cogsCents).toBe(60_000); // the original cost stands, nothing came back
  });

  it("handles a credit-note restock written with no line id (as the database does)", () => {
    const r = computePnl(base({
      docs: [doc({ id: "cn1", kind: "credit_note", subtotalCents: 50_000, lines: [{ id: "c1", productId: tyre.id, title: "tyre", qty: 1, netCents: 50_000 }] })],
      movements: [mv({ refId: "cn1", productId: tyre.id, qty: 1, unitCost: 300, refType: "credit_note", refLineId: null })],
    }));
    expect(r.cogsCents).toBe(-30_000);
    expect(r.unknownCostLines).toBe(0);
  });

  it("keeps the known part of a product that is only partly unknown", () => {
    const r = computePnl(base({
      docs: [doc({ id: "inv1", subtotalCents: 30_000, lines: [
        { id: "a", productId: tyre.id, title: "tyre", qty: 1, netCents: 20_000 },
        { id: "b", productId: tyre.id, title: "tyre", qty: 1, netCents: 10_000 },
      ] })],
      movements: [
        mv({ refId: "inv1", productId: tyre.id, unitCost: 120, refLineId: "a" }),
        mv({ refId: "inv1", productId: tyre.id, unitCost: 0, refLineId: "b" }), // cost never entered
      ],
    }));
    const row = r.products[0];
    expect(row.revenueCents).toBe(30_000);
    expect(row.unknownRevenueCents).toBe(10_000);
    expect(row.costCents).toBe(12_000);
    expect(row.profitCents).toBe(8_000); // 20,000 known revenue - 12,000 cost
    expect(row.flags).toContain("no_cost");
    // the breakdowns still count the known part, so they reconcile with gross profit minus the unknown part
    expect(r.cuts.byCategory[0].grossCents).toBe(8_000);
  });

  it("uses the invoice-wide discount when testing the margin against the target", () => {
    // line margin before the discount: (10,000 - 6,500) / 10,000 = 35% (fine). After a 15% discount: 23.5% (under 30%).
    const r = computePnl(base({
      docs: [doc({ id: "inv1", subtotalCents: 8_500, lines: [{ id: "a", productId: tyre.id, title: "tyre", qty: 1, netCents: 10_000 }] })],
      movements: [mv({ refId: "inv1", productId: tyre.id, unitCost: 65, refLineId: "a" })],
    }));
    expect(r.lowMargin.count).toBe(1);
    expect(r.products[0].flags).toEqual(["below_target"]);
  });

  it("never marks the job-materials row as a loss", () => {
    const r = computePnl(base({
      docs: [doc({ id: "inv1", jobId: "job1", subtotalCents: 10_000, lines: [{ id: "b", productId: wash.id, title: "wash", qty: 1, netCents: 10_000 }] })],
      movements: [mv({ refId: "job1", productId: valve.id, qty: -1, unitCost: 12.5, refType: "job_card" })],
    }));
    expect(r.products.find((p) => p.key === "job-materials")!.flags).toEqual([]);
  });
});

describe("expenses", () => {
  it("leaves stock bought on a supplier bill out of expenses and reports it", () => {
    const r = computePnl(base({
      expenses: [
        exp({ id: "e1", supplierId: "s1", amountCents: 100_000, stockPortionCents: 80_000, status: "due" }),
        exp({ id: "e2", category: "Rent", amountCents: 50_000, status: "paid" }),
      ],
    }));
    expect(r.expensesCents).toBe(70_000);
    expect(r.stockBoughtCents).toBe(80_000);
    expect(r.cuts.expensesByCategory.find((g) => g.key === "Rent")).toMatchObject({ paidCents: 50_000, dueCents: 0 });
    expect(r.cuts.expensesBySupplier.find((g) => g.key === "s1")).toMatchObject({ label: "Associated Commercial", dueCents: 20_000 });
    expect(r.cuts.expensesBySupplier.find((g) => g.key === "none")!.label).toMatch(/typed in/);
  });

  it("nets a supplier credit note (negative) and never lets the stock part flip the sign", () => {
    const r = computePnl(base({
      expenses: [
        exp({ id: "e1", amountCents: 100_000, stockPortionCents: 0 }),
        exp({ id: "cn", amountCents: -20_000, stockPortionCents: -5_000 }),
        exp({ id: "over", amountCents: 1_000, stockPortionCents: 9_999 }), // clamped to the bill
      ],
    }));
    expect(r.expensesCents).toBe(100_000 - 15_000 + 0);
    expect(r.stockBoughtCents).toBe(5_000 * -1 + 1_000);
  });

  it("counts by bill date inside the period only", () => {
    const r = computePnl(base({
      expenses: [exp({ id: "a", amountCents: 100, date: "2026-10-31" }), exp({ id: "b", amountCents: 200, date: "2026-11-01" }), exp({ id: "c", amountCents: 400, date: "2026-12-01" })],
    }));
    expect(r.expensesCents).toBe(200);
  });
});

describe("net profit, daily series and empty months", () => {
  it("builds net = gross - expenses, a daily series and a cumulative line", () => {
    const r = computePnl(base({
      docs: [
        doc({ id: "d1", issueDate: "2026-11-02", subtotalCents: 10_000 }),
        doc({ id: "d2", issueDate: "2026-11-04", subtotalCents: 20_000 }),
      ],
      expenses: [exp({ id: "e", amountCents: 12_000, date: "2026-11-03" })],
    }));
    expect(r.netCents).toBe(18_000);
    expect(r.daily.map((d) => d.date)).toEqual(["2026-11-02", "2026-11-03", "2026-11-04"]);
    expect(r.daily.map((d) => d.cumulativeCents)).toEqual([10_000, -2_000, 18_000]);
  });
  it("never divides by zero", () => {
    const r = computePnl(base());
    expect(r.revenueCents).toBe(0);
    expect(r.grossMarginPct).toBeNull();
    expect(r.netMarginPct).toBeNull();
    expect(r.products).toEqual([]);
    expect(r.daily).toEqual([]);
    expect(r.cuts.byCompany).toBeNull();
  });
  it("shows the company cut only when the shop has several companies", () => {
    const two = computePnl(base({
      docs: [
        doc({ id: "a", companyId: "c1", subtotalCents: 100 }),
        doc({ id: "b", companyId: "c2", subtotalCents: 300 }),
      ],
      names: { customers: {}, staff: {}, suppliers: {}, companies: { c1: "Garage De L'Est", c2: "Service" } },
    }));
    expect(two.cuts.byCompany!.map((c) => [c.label, c.revenueCents])).toEqual([["Garage De L'Est", 100], ["Service", 300]].sort((a, b) => Number(b[1]) - Number(a[1])));
    const one = computePnl(base({ docs: [doc({ id: "a", companyId: "c1", subtotalCents: 100 })], names: { customers: {}, staff: {}, suppliers: {}, companies: { c1: "Only" } } }));
    expect(one.cuts.byCompany).toBeNull();
  });
  it("ranks customers and staff by gross profit", () => {
    const r = computePnl(base({
      docs: [
        doc({ id: "a", customerId: "k1", staffId: "u1", subtotalCents: 500 }),
        doc({ id: "b", customerId: "k2", staffId: "u2", subtotalCents: 900 }),
      ],
      names: { customers: { k1: "Ravi", k2: "Anita" }, staff: { u1: "Tom", u2: "Sheila" }, suppliers: {}, companies: {} },
    }));
    expect(r.cuts.byCustomer.map((c) => c.label)).toEqual(["Anita", "Ravi"]);
    expect(r.cuts.byStaff[0].label).toBe("Sheila");
  });
});

describe("delta", () => {
  it("compares against an earlier period and survives a zero or missing base", () => {
    expect(delta(150, 100)).toEqual({ cents: 50, pct: 50 });
    expect(delta(50, 100)).toEqual({ cents: -50, pct: -50 });
    expect(delta(50, 0)).toEqual({ cents: 50, pct: null });
    expect(delta(50, null)).toBeNull();
    expect(delta(-50, -100)).toEqual({ cents: 50, pct: 50 });
  });
});
