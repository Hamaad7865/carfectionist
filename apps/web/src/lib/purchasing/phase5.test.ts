import { describe, expect, it } from "vitest";
import { cheaperElsewhere, onTimeDelivery, priceDrift, priceIncreaseAlerts, spendByMonth, type CostEvent } from "./supplier-profile";
import { purchasesReport } from "./purchases-report";
import { jobMargin } from "./job-margin";

describe("spendByMonth", () => {
  it("zero-fills twelve months and nets credit notes", () => {
    const r = spendByMonth([{ date: "2026-12-05", totalCents: 100 }, { date: "2026-12-20", totalCents: -30 }, { date: "2026-01-01", totalCents: 50 }, { date: "2025-01-15", totalCents: 999 }], "2026-12");
    expect(r).toHaveLength(12);
    expect(r[0].month).toBe("2026-01");
    expect(r[11]).toEqual({ month: "2026-12", cents: 70 });
    expect(r[0].cents).toBe(50);
    expect(r.reduce((s, m) => s + m.cents, 0)).toBe(120); // the Jan 2025 bill is outside the window
  });
  it("crosses a year end", () => {
    expect(spendByMonth([], "2027-02", 4).map((m) => m.month)).toEqual(["2026-11", "2026-12", "2027-01", "2027-02"]);
  });
});

const ev = (over: Partial<CostEvent>): CostEvent => ({ productId: "p", productName: "Tyre", supplierId: "s1", oldCost: 100, newCost: 110, at: "2026-10-01", ...over });

describe("price drift and alerts (this supplier's own consecutive costs)", () => {
  it("measures first to latest cost per product from the supplier's own bills, biggest drift first", () => {
    const r = priceDrift([ev({ at: "2026-10-01", newCost: 100 }), ev({ at: "2026-11-01", newCost: 105 }), ev({ at: "2026-12-01", newCost: 120 }), ev({ productId: "q", productName: "Valve", newCost: 9, at: "2026-11-01" }), ev({ productId: "q", productName: "Valve", newCost: 10, at: "2026-12-01" })]);
    expect(r[0]).toMatchObject({ productId: "p", firstCost: 100, latestCost: 120, driftPct: 20, changes: 3, series: [100, 105, 120] });
    expect(r[1].driftPct).toBe(11.11);
  });
  it("a single bill has no drift", () => {
    expect(priceDrift([ev({ newCost: 50 })])[0]).toMatchObject({ firstCost: 50, latestCost: 50, driftPct: 0, changes: 1 });
    expect(priceDrift([ev({ newCost: 0 })])[0].driftPct).toBeNull();
  });
  it("does not blame the supplier for another supplier's price (old_cost is whoever set the cost before)", () => {
    // A bills 100, B bills 90 (not in A's events), A bills 100 again: A's price never changed.
    const aOnly = [ev({ at: "2026-10-01", oldCost: 0, newCost: 100 }), ev({ at: "2026-12-05", oldCost: 90, newCost: 100 })];
    expect(priceIncreaseAlerts(aOnly, "2026-12-01")).toEqual([]);
    expect(priceDrift(aOnly)[0].driftPct).toBe(0);
  });
  it("alerts on a real rise against the supplier's previous cost, flagging spikes over 10%", () => {
    const events = [
      ev({ productId: "p", at: "2026-10-01", newCost: 100 }), ev({ productId: "p", at: "2026-12-02", newCost: 112 }),
      ev({ productId: "q", at: "2026-10-01", newCost: 100 }), ev({ productId: "q", at: "2026-12-03", newCost: 105 }),
      ev({ productId: "r", at: "2026-10-01", newCost: 100 }), ev({ productId: "r", at: "2026-12-04", newCost: 90 }),
      ev({ productId: "s", at: "2026-05-01", newCost: 100 }), ev({ productId: "s", at: "2026-06-01", newCost: 200 }),
      ev({ productId: "t", at: "2026-12-05", newCost: 5 }),
    ];
    expect(priceIncreaseAlerts(events, "2026-12-01").map((a) => [a.productId, a.pct, a.isSpike])).toEqual([["p", 12, true], ["q", 5, false]]);
    expect(priceIncreaseAlerts([ev({ at: "2026-10-01", newCost: 100 }), ev({ at: "2026-12-02", newCost: 110 })], "2026-12-01")[0].isSpike).toBe(false); // exactly +10%
  });
});

describe("on-time delivery", () => {
  it("counts received on or before the promised day as on time and averages the late days", () => {
    const r = onTimeDelivery([
      { expected: "2026-11-10", receivedAt: "2026-11-10T14:00:00Z" },
      { expected: "2026-11-10", receivedAt: "2026-11-08T09:00:00Z" },
      { expected: "2026-11-10", receivedAt: "2026-11-13T09:00:00Z" },
      { expected: "2026-11-10", receivedAt: "2026-11-11T09:00:00Z" },
      { expected: null, receivedAt: "2026-11-11T09:00:00Z" },
      { expected: "2026-11-10", receivedAt: null },
    ]);
    expect(r).toEqual({ measured: 4, onTime: 2, late: 2, onTimePct: 50, avgDaysLate: 2 });
  });
  it("reads the received time as a Mauritius day: 01:00 Mauritius on the 12th is still the 11th in UTC but is one day late", () => {
    const r = onTimeDelivery([{ expected: "2026-11-11", receivedAt: "2026-11-11T21:00:00Z" }]); // 01:00 on 12 Nov in Mauritius
    expect(r).toMatchObject({ late: 1, onTime: 0, avgDaysLate: 1 });
  });
  it("has nothing to say with nothing measurable", () => {
    expect(onTimeDelivery([])).toEqual({ measured: 0, onTime: 0, late: 0, onTimePct: null, avgDaysLate: null });
  });
});

describe("cheaperElsewhere", () => {
  const c = (over: Partial<Parameters<typeof cheaperElsewhere>[1][number]>) => ({ productId: "p", productName: "Tyre", supplierId: "s1", supplierName: "A", cost: 100, at: "2026-11-01T00:00:00Z", ...over });
  it("finds a cheaper latest cost at another supplier", () => {
    const r = cheaperElsewhere("s1", [c({}), c({ supplierId: "s2", supplierName: "B", cost: 90 }), c({ supplierId: "s3", supplierName: "C", cost: 95 })], "2026-12-11T00:00:00Z");
    expect(r).toEqual([{ productId: "p", productName: "Tyre", thisCost: 100, otherSupplierId: "s2", otherSupplierName: "B", otherCost: 90, savingPct: 10 }]);
  });
  it("uses each supplier's NEWEST cost only, ignores stale ones, and says nothing when this supplier is cheapest", () => {
    const costs = [c({ cost: 100 }), c({ supplierId: "s2", supplierName: "B", cost: 80, at: "2025-01-01T00:00:00Z" }), c({ supplierId: "s2", supplierName: "B", cost: 120, at: "2026-11-02T00:00:00Z" })];
    expect(cheaperElsewhere("s1", costs, "2026-12-11T00:00:00Z")).toEqual([]);
    expect(cheaperElsewhere("s1", [c({}), c({ supplierId: "s2", supplierName: "B", cost: 50, at: "2024-01-01T00:00:00Z" })], "2026-12-11T00:00:00Z")).toEqual([]);
  });
});

describe("purchasesReport", () => {
  const companies = [{ id: "c1", name: "Garage", vatRegistered: true }, { id: "c2", name: "Service", vatRegistered: false }];
  const rows = [
    { id: "1", date: "2026-11-02", supplierId: "s1", supplierName: "Pneu", companyId: "c1", netCents: 100_000, vatCents: 15_000 },
    { id: "2", date: "2026-11-09", supplierId: "s1", supplierName: "Pneu", companyId: "c2", netCents: 40_000, vatCents: 6_000 },
    { id: "3", date: "2026-11-12", supplierId: "s1", supplierName: "Pneu", companyId: "c1", netCents: -10_000, vatCents: -1_500 },
    { id: "4", date: "2026-12-01", supplierId: null, supplierName: "", companyId: null, netCents: 5_000, vatCents: 0 },
  ];
  it("totals by supplier and company, claiming input VAT only for a VAT-registered company, credit notes netted", () => {
    const r = purchasesReport("2026-11-01", "2026-11-30", rows, [], companies);
    expect(r).toMatchObject({ netCents: 130_000, vatCents: 19_500, grossCents: 149_500, bills: 3 });
    expect(r.bySupplier).toHaveLength(1);
    expect(r.byCompany.map((c) => [c.name, c.vatCents, c.claimableCents])).toEqual([["Garage", 13_500, 13_500], ["Service", 6_000, 0]]);
  });
  it("lists bills with no company under their own heading, and the single company by name", () => {
    const r = purchasesReport("2026-12-01", "2026-12-31", rows, [], companies);
    expect(r.byCompany[0]).toMatchObject({ name: "Company not set", companyNotSet: true, claimableCents: null });
    expect(r.bySupplier[0].label).toMatch(/typed in/);
    const one = purchasesReport("2026-12-01", "2026-12-31", rows, [], [companies[0]]);
    expect(one.byCompany[0]).toMatchObject({ name: "Garage", vatRegistered: true });
  });
  it("groups bill lines by product category", () => {
    const r = purchasesReport("2026-11-01", "2026-11-30", [], [{ category: "Tyres", netCents: 100 }, { category: "Tyres", netCents: 50 }, { category: "Parts", netCents: 70 }], companies);
    expect(r.byCategory.map((c) => [c.label, c.netCents])).toEqual([["Tyres", 150], ["Parts", 70]]);
  });
  it("is empty for an empty period", () => {
    expect(purchasesReport("2026-01-01", "2026-01-31", rows, [], companies)).toMatchObject({ bills: 0, netCents: 0, byCompany: [] });
  });
});

describe("jobMargin", () => {
  const inv = (over = {}) => ({ id: "i1", kind: "invoice" as const, subtotalCents: 100_000, lines: [{ id: "l1", productId: "p1", title: "Tyre", qty: 2, netCents: 80_000, isService: false, isStocked: true }, { id: "l2", productId: "wash", title: "Fitting", qty: 1, netCents: 20_000, isService: true, isStocked: false }], ...over });
  it("uses the recorded cost when there is one", () => {
    const r = jobMargin([inv()], [{ productId: "p1", qty: -2, unitCost: 300, refId: "i1", refLineId: "l1" }], {});
    expect(r).toMatchObject({ revenueCents: 100_000, recordedCostCents: 60_000, estimatedCostCents: 0, grossCents: 40_000, marginPct: 40, provisional: false });
  });
  it("estimates a line with no recorded cost from the latest supplier bill, and says so", () => {
    const r = jobMargin([inv()], [{ productId: "p1", qty: -2, unitCost: 0, refId: "i1", refLineId: "l1" }], { p1: 350 });
    expect(r.estimatedCostCents).toBe(70_000);
    expect(r.provisional).toBe(true);
    expect(r.estimatedLines).toEqual(["Tyre"]);
    expect(r.grossCents).toBe(30_000);
  });
  it("leaves it unknown when no bill cost exists either", () => {
    const r = jobMargin([inv()], [], {});
    expect(r.unknownRevenueCents).toBe(80_000);
    expect(r.unknownLines).toEqual(["Tyre"]);
    expect(r.provisional).toBe(true);
  });
  it("never estimates or flags a product that is not stocked (no movement to find, and the job card may carry it)", () => {
    const notStocked = inv({ lines: [{ id: "l1", productId: "fee", title: "Disposal", qty: 1, netCents: 100_000, isService: false, isStocked: false }] });
    const r = jobMargin([notStocked], [{ productId: "fee", qty: -1, unitCost: 40, refId: "job1", refLineId: null }], { fee: 40 });
    expect(r.estimatedCostCents).toBe(0);
    expect(r.unknownRevenueCents).toBe(0);
    expect(r.recordedCostCents).toBe(4_000); // only the job-card consumption
  });
  it("scales unknown revenue by a whole-invoice discount", () => {
    const discounted = inv({ subtotalCents: 80_000, lines: [{ id: "l1", productId: "p1", title: "Tyre", qty: 1, netCents: 100_000, isService: false, isStocked: true }] });
    expect(jobMargin([discounted], [], {}).unknownRevenueCents).toBe(80_000);
  });
  it("adds job-card materials, nets credit notes and survives a zero-revenue job", () => {
    const r = jobMargin([inv({ lines: [] }), { id: "c1", kind: "credit_note", subtotalCents: 10_000, lines: [] }], [{ productId: "p2", qty: -1, unitCost: 12.5, refId: "job1", refLineId: null }], {});
    expect(r.revenueCents).toBe(90_000);
    expect(r.recordedCostCents).toBe(1_250);
    expect(jobMargin([], [], {}).marginPct).toBeNull();
  });
});
