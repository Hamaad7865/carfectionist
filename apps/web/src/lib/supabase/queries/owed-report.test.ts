import { describe, it, expect } from "vitest";
import { buildOwedReport } from "./owed-report";

// The printed "who owes what" has to be the Reconciliation owing list, figure for figure:
// the balances come straight from the roster, so the only thing built here is the join to bills.

const TODAY = "2026-09-10";

const accounts = [
  { id: "c1", name: "Yash Motors", balanceCents: 250_00, carriedCents: 0 },
  { id: "c2", name: "Priya Ramdin", balanceCents: 290_00, carriedCents: -50_00 },
  { id: "c3", name: "Zed Autos", balanceCents: 80_00, carriedCents: 80_00 },
];

const bill = (id: string, customerId: string, number: string | null, issueDate: string | null, cents: number) => ({
  id, number, customerId, customerName: "", issueDate, totalCents: cents, paidCents: 0, outstandingCents: cents,
});

// Deliberately out of date order.
const receivables = [
  bill("a", "c1", "INV-1", "2026-09-01", 100_00),
  bill("b", "c1", "INV-2", "2026-07-01", 150_00),
  bill("c", "c2", "INV-3", "2026-09-09", 300_00),
  bill("d", "c2", null, null, 40_00),
];

describe("buildOwedReport", () => {
  const r = buildOwedReport(accounts, receivables, TODAY);

  it("lists the biggest balance first and each customer's bills oldest first", () => {
    expect(r.customers.map((c) => c.name)).toEqual(["Priya Ramdin", "Yash Motors", "Zed Autos"]);
    expect(r.customers[1].bills.map((b) => b.number)).toEqual(["INV-2", "INV-1"]);
    // An undated bill can't be aged, so it sorts last and carries no age.
    expect(r.customers[0].bills.map((b) => [b.number, b.ageDays])).toEqual([["INV-3", 1], [null, null]]);
  });

  it("totals to exactly what the roster shows", () => {
    expect(r.totalCents).toBe(290_00 + 250_00 + 80_00);
    expect(r.customers.map((c) => c.balanceCents)).toEqual([290_00, 250_00, 80_00]);
  });

  it("keeps a carried-only balance, with no bills behind it", () => {
    const zed = r.customers.find((c) => c.customerId === "c3")!;
    expect(zed.bills).toEqual([]);
    expect(zed.carriedCents).toBe(80_00);
  });

  it("counts only dated bills past the grace period as overdue", () => {
    expect(r.customers.find((c) => c.customerId === "c1")!.overdueCents).toBe(150_00);
    expect(r.customers.find((c) => c.customerId === "c2")!.overdueCents).toBe(0);
    expect(r.overdueCents).toBe(150_00);
  });

  it("narrows by customer name like the screen's search, and totals follow", () => {
    const only = buildOwedReport(accounts, receivables, TODAY, "  yash ");
    expect(only.customers.map((c) => c.name)).toEqual(["Yash Motors"]);
    expect(only.totalCents).toBe(250_00);
    expect(only.query).toBe("yash");
  });
});
