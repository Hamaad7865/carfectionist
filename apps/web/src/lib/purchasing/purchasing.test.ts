import { describe, expect, it } from "vitest";
import { ageDays, agedPayables, bucketOf, supplierStatement, type DueBill } from "./aging";
import { BANK_TOLERANCE_CENTS, nameOverlap, suggestBillsForBankLine } from "./bank-suggest";
import { PO_PRICE_TOLERANCE_PCT, matchBillToPo, rankPurchaseOrders, type PoSummary } from "./po-match";

const bill = (over: Partial<DueBill> & { id: string }): DueBill => ({
  supplierId: "s1", supplierName: "Associated Commercial Co Ltd", date: "2026-11-01", description: "Bill", totalCents: 100_000, supplierInvoiceId: null, ...over,
});

describe("ageing", () => {
  it("counts whole days and never goes negative", () => {
    expect(ageDays("2026-11-01", "2026-12-01")).toBe(30);
    expect(ageDays("2026-12-05", "2026-12-01")).toBe(0);
    expect(ageDays("2026-12-01", "2026-12-01")).toBe(0);
    expect(ageDays("2026-02-28", "2026-03-01")).toBe(1);
  });
  it("puts the edges in the right bucket", () => {
    expect([0, 29, 30, 59, 60, 89, 90, 400].map(bucketOf)).toEqual(["current", "current", "d30", "d30", "d60", "d60", "d90", "d90"]);
  });
  it("totals by bucket and supplier, nets credit notes, orders oldest bill first", () => {
    const r = agedPayables(
      [
        bill({ id: "a", date: "2026-12-01", totalCents: 50_000 }),
        bill({ id: "b", date: "2026-09-01", totalCents: 200_000 }),
        bill({ id: "c", date: "2026-10-20", totalCents: -30_000, description: "Credit note" }),
        bill({ id: "d", supplierId: "s2", supplierName: "Pneu Import", date: "2026-11-02", totalCents: 70_000 }),
      ],
      "2026-12-11",
    );
    expect(r.totalCents).toBe(290_000);
    expect(r.buckets).toEqual({ current: 50_000, d30: 70_000 - 30_000, d60: 0, d90: 200_000 }); // the Oct 20 credit note is 52 days old
    const s1 = r.suppliers.find((s) => s.supplierId === "s1")!;
    expect(s1.totalCents).toBe(220_000);
    expect(s1.creditCents).toBe(30_000);
    expect(s1.oldestDays).toBe(101);
    expect(s1.bills.map((b) => b.id)).toEqual(["b", "c", "a"]);
    expect(r.suppliers[0].supplierId).toBe("s1"); // biggest balance first
  });
  it("copes with nothing owed", () => {
    expect(agedPayables([], "2026-12-11")).toEqual({ buckets: { current: 0, d30: 0, d60: 0, d90: 0 }, totalCents: 0, suppliers: [] });
  });
  it("keeps a supplier whose credit exceeds its bills as a negative balance", () => {
    const r = agedPayables([bill({ id: "c", totalCents: -5_000 })], "2026-12-11");
    expect(r.suppliers[0].totalCents).toBe(-5_000);
  });
});

describe("supplier statement", () => {
  it("runs a balance of what is still owed, ignoring bills already paid", () => {
    const s = supplierStatement([
      { id: "3", date: "2026-11-20", description: "credit", billedCents: -10_000, paid: false, paidAt: null },
      { id: "1", date: "2026-10-01", description: "bill 1", billedCents: 100_000, paid: true, paidAt: "2026-10-15" },
      { id: "2", date: "2026-11-01", description: "bill 2", billedCents: 60_000, paid: false, paidAt: null },
    ]);
    expect(s.rows.map((r) => r.balanceCents)).toEqual([0, 60_000, 50_000]);
    expect(s.owedCents).toBe(50_000);
    expect(s.paidCents).toBe(100_000);
    expect(s.billedCents).toBe(150_000);
  });
});

describe("bank line suggestions", () => {
  const bills = [
    bill({ id: "a", date: "2026-10-01", totalCents: 115_000 }),
    bill({ id: "b", date: "2026-11-01", totalCents: 57_500 }),
    bill({ id: "c", date: "2026-11-15", totalCents: 20_000 }),
    bill({ id: "x", supplierId: "s2", supplierName: "Pneu Import", date: "2026-11-02", totalCents: 115_000 }),
  ];
  it("finds one bill by exact amount, and ranks the one whose supplier is named first", () => {
    const r = suggestBillsForBankLine({ amountCents: 115_000, date: "2026-11-20", text: "TRF ASSOCIATED COMMERCIAL INA0064" }, bills);
    expect(r[0].billIds).toEqual(["a"]);
    expect(r[0].diffCents).toBe(0);
    expect(r[0].reasons.join(" ")).toMatch(/name is on the bank line/);
    expect(r.map((x) => x.billIds.join())).toContain("x");
  });
  it("finds a payment that settles several bills of one supplier", () => {
    const r = suggestBillsForBankLine({ amountCents: 77_500, date: "2026-11-20", text: "" }, bills);
    expect(r[0].billIds.sort()).toEqual(["b", "c"]);
  });
  it("allows a few cents of difference but not more", () => {
    expect(BANK_TOLERANCE_CENTS).toBe(5);
    expect(suggestBillsForBankLine({ amountCents: 115_005, date: "2026-11-20", text: "" }, bills)[0].diffCents).toBe(5);
    expect(suggestBillsForBankLine({ amountCents: 115_006, date: "2026-11-20", text: "" }, bills.slice(0, 1))).toEqual([]);
  });
  it("suggests nothing for money coming in, a zero line, or when no combination fits", () => {
    expect(suggestBillsForBankLine({ amountCents: -115_000, date: "2026-11-20", text: "" }, bills)).toEqual([]);
    expect(suggestBillsForBankLine({ amountCents: 0, date: "2026-11-20", text: "" }, bills)).toEqual([]);
    expect(suggestBillsForBankLine({ amountCents: 1, date: "2026-11-20", text: "" }, bills)).toEqual([]);
  });
  it("scores name overlap ignoring company filler words", () => {
    expect(nameOverlap("Associated Commercial Co Ltd", "TRANSFER ASSOCIATED COMMERCIAL")).toBe(1);
    expect(nameOverlap("Associated Commercial Co Ltd", "RENT")).toBe(0);
    expect(nameOverlap("", "anything")).toBe(0);
  });
});

describe("three-way match", () => {
  const po: PoSummary = {
    id: "po1", reference: "PO-7", status: "partially_received", date: "2026-11-01",
    lines: [
      { id: "l1", productId: "p1", name: "Tyre", qtyOrdered: 8, qtyReceived: 8, unitCost: 3720 },
      { id: "l2", productId: "p2", name: "Valve", qtyOrdered: 10, qtyReceived: 4, unitCost: 100 },
      { id: "l3", productId: "p3", name: "Sealant", qtyOrdered: 5, qtyReceived: 0, unitCost: 290 },
    ],
  };
  const line = (id: string, productId: string | null, qty: number, unitCost: number) => ({ id, productId, description: id, qty, unitCost });

  it("accepts a line that agrees on quantity and price", () => {
    const m = matchBillToPo([line("a", "p1", 8, 3720)], po);
    expect(m.lines[0]).toMatchObject({ severity: "ok", issues: [], poLineId: "l1" });
  });
  it("tolerates a price within 1% either way and flags beyond", () => {
    expect(PO_PRICE_TOLERANCE_PCT).toBe(1);
    expect(matchBillToPo([line("a", "p1", 8, 3750)], po).lines[0].issues).toEqual([]); // +0.81%
    const up = matchBillToPo([line("a", "p1", 8, 3950)], po).lines[0];
    expect(up.issues).toEqual(["price_up"]);
    expect(up.pricePct).toBe(6.18);
    expect(up.severity).toBe("warn");
    expect(matchBillToPo([line("a", "p1", 8, 3500)], po).lines[0].issues).toEqual(["price_down"]);
  });
  it("flags billing more than ordered as an error and more than received as a warning", () => {
    const over = matchBillToPo([line("a", "p1", 9, 3720)], po).lines[0];
    expect(over.issues).toContain("billed_more_than_ordered");
    expect(over.severity).toBe("error");
    const notYet = matchBillToPo([line("a", "p2", 10, 100)], po).lines[0];
    expect(notYet.issues).toEqual(["billed_more_than_received"]);
    expect(notYet.severity).toBe("warn");
  });
  it("notes a short bill and a product that is not on the order", () => {
    const short = matchBillToPo([line("a", "p1", 6, 3720)], po).lines[0];
    expect(short.issues).toEqual(["billed_less_than_ordered"]);
    expect(short.severity).toBe("info");
    expect(matchBillToPo([line("a", "p9", 1, 10)], po).lines[0]).toMatchObject({ issues: ["not_on_order"], severity: "error", poLineId: null });
    expect(matchBillToPo([line("a", null, 1, 10)], po).lines[0].issues).toEqual(["no_product"]);
  });
  it("shares an order line between two bill lines of the same product", () => {
    const m = matchBillToPo([line("a", "p1", 5, 3720), line("b", "p1", 4, 3720)], po);
    expect(m.lines[0].issues).toEqual(["billed_less_than_ordered"]);
    expect(m.lines[1].issues).toContain("billed_more_than_ordered");
  });
  it("lists ordered lines missing from the bill, and is clean only when everything agrees", () => {
    const m = matchBillToPo([line("a", "p1", 8, 3720)], po);
    expect(m.unbilled.map((l) => l.id)).toEqual(["l2", "l3"]);
    expect(m.clean).toBe(false);
    const full: PoSummary = { ...po, lines: [po.lines[0]] };
    expect(matchBillToPo([line("a", "p1", 8, 3720)], full).clean).toBe(true);
    expect(matchBillToPo([], full).clean).toBe(false);
  });
  it("handles an order line with no cost (divide by zero)", () => {
    const free: PoSummary = { ...po, lines: [{ id: "f", productId: "p1", name: "x", qtyOrdered: 1, qtyReceived: 1, unitCost: 0 }] };
    expect(matchBillToPo([line("a", "p1", 1, 0)], free).lines[0].issues).toEqual([]);
    expect(matchBillToPo([line("a", "p1", 1, 5)], free).lines[0].issues).toEqual(["price_up"]);
  });
  it("ranks the order that covers the most of the bill, dropping orders that share nothing", () => {
    const other: PoSummary = { id: "po2", reference: null, status: "ordered", date: "2026-12-01", lines: [{ id: "z", productId: "p1", name: "Tyre", qtyOrdered: 1, qtyReceived: 0, unitCost: 1 }] };
    const none: PoSummary = { id: "po3", reference: null, status: "ordered", date: "2026-12-05", lines: [{ id: "y", productId: "p9", name: "x", qtyOrdered: 1, qtyReceived: 0, unitCost: 1 }] };
    const ranked = rankPurchaseOrders([line("a", "p1", 8, 3720), line("b", "p2", 4, 100)], [other, none, po]);
    expect(ranked.map((r) => r.po.id)).toEqual(["po1", "po2"]);
  });
});

describe("review fixes", () => {
  it("takes earlier confirmed bills on the order into account", async () => {
    const po: PoSummary = { id: "po", reference: "PO-1", status: "received", date: "2026-11-01", lines: [{ id: "l1", productId: "p1", name: "Tyre", qtyOrdered: 8, qtyReceived: 8, unitCost: 100, qtyBilledBefore: 8 }] };
    const second = matchBillToPo([{ id: "a", productId: "p1", description: "t", qty: 8, unitCost: 100 }], po);
    expect(second.lines[0].issues).toContain("billed_more_than_ordered");
    expect(second.clean).toBe(false);
  });
  it("ranks an order that is already fully billed below one that is not", () => {
    const billed: PoSummary = { id: "a", reference: null, status: "received", date: "2026-11-01", lines: [{ id: "l", productId: "p1", name: "x", qtyOrdered: 4, qtyReceived: 4, unitCost: 1, qtyBilledBefore: 4 }] };
    const open: PoSummary = { id: "b", reference: null, status: "ordered", date: "2026-10-01", lines: [{ id: "m", productId: "p1", name: "x", qtyOrdered: 4, qtyReceived: 0, unitCost: 1, qtyBilledBefore: 0 }] };
    const ranked = rankPurchaseOrders([{ id: "z", productId: "p1", description: "x", qty: 4, unitCost: 1 }], [billed, open]);
    expect(ranked[0].po.id).toBe("b");
  });
  it("tests the price tolerance on the unrounded percentage", () => {
    const po: PoSummary = { id: "po", reference: null, status: "ordered", date: null, lines: [{ id: "l1", productId: "p1", name: "x", qtyOrdered: 1, qtyReceived: 1, unitCost: 1000 }] };
    const just = matchBillToPo([{ id: "a", productId: "p1", description: "", qty: 1, unitCost: 1010.04 }], po).lines[0];
    expect(just.pricePct).toBe(1);
    expect(just.issues).toContain("price_up"); // +1.004% is over 1%, even though it displays as 1.00%
  });
  it("finds a payment for the newest of many unpaid bills, and ignores typed-in expenses with no supplier", () => {
    const many = Array.from({ length: 20 }, (_, i) =>
      bill({ id: `b${i}`, date: `2026-10-${String(i + 1).padStart(2, "0")}`, totalCents: 10_000 + i * 137 }),
    );
    const target = many[17];
    const r = suggestBillsForBankLine({ amountCents: target.totalCents, date: "2026-11-30", text: "" }, many);
    expect(r[0].billIds).toEqual([target.id]);
    const noSupplier = [bill({ id: "r1", supplierId: null, supplierName: "x", totalCents: 5_000 }), bill({ id: "r2", supplierId: null, supplierName: "y", totalCents: 7_000 })];
    expect(suggestBillsForBankLine({ amountCents: 12_000, date: "2026-11-30", text: "" }, noSupplier)).toEqual([]);
  });
  it("can use a credit note to bring a payment to the right figure", () => {
    const r = suggestBillsForBankLine(
      { amountCents: 90_000, date: "2026-11-30", text: "" },
      [bill({ id: "a", totalCents: 100_000 }), bill({ id: "c", totalCents: -10_000 })],
    );
    expect(r[0].billIds.sort()).toEqual(["a", "c"]);
  });
  it("dates ageing correctly across a month and a year end", () => {
    expect(ageDays("2025-12-31", "2026-01-30")).toBe(30);
    expect(bucketOf(ageDays("2025-12-31", "2026-01-30"))).toBe("d30");
    expect(bucketOf(ageDays("2026-03-02", "2026-06-01"))).toBe("d90");
  });
  it("shows a supplier's oldest DEBT, not an old credit note", () => {
    const r = agedPayables([bill({ id: "c", date: "2026-08-01", totalCents: -1_000 }), bill({ id: "a", date: "2026-12-05", totalCents: 5_000 })], "2026-12-11");
    expect(r.suppliers[0].oldestDays).toBe(6);
  });
});
