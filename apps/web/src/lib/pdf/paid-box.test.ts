import { describe, it, expect } from "vitest";
import { paidSummary } from "./paid-box";

describe("paidSummary", () => {
  it("names the method and stamps the time in Mauritius", () => {
    const s = paidSummary([{ id: "a", method: "card", amount: "1400.00", received_at: "2026-11-27T10:51:00Z" }]);
    expect(s.rows).toEqual([{ method: "Card", at: "Nov 27, 2026 14:51", amountCents: 140000, reversal: false }]);
    expect(s.changeCents).toBe(0);
  });

  it("lists split legs oldest first and keeps the change said once", () => {
    const s = paidSummary([
      { id: "b", method: "cash", amount: 825, change_given: 175, received_at: "2026-11-27T12:00:00Z" },
      { id: "a", method: "juice", amount: 1000, received_at: "2026-11-27T06:00:00Z" },
    ]);
    expect(s.rows.map((r) => r.method)).toEqual(["Juice", "Cash"]);
    expect(s.rows.map((r) => r.amountCents)).toEqual([100000, 82500]);
    expect(s.changeCents).toBe(17500);
  });

  it("shows a reversal as its own negative row and drops the reversed leg's change", () => {
    const s = paidSummary([
      { id: "a", method: "cash", amount: 800, change_given: 200, received_at: "2026-11-27T06:00:00Z" },
      { id: "r", method: "cash", amount: -800, reverses_payment_id: "a", received_at: "2026-11-27T06:05:00Z" },
      { id: "c", method: "card", amount: 800, received_at: "2026-11-27T06:06:00Z" },
    ]);
    expect(s.rows.map((r) => `${r.method} ${r.amountCents}`)).toEqual(["Cash 80000", "Cash (reversed) -80000", "Card 80000"]);
    expect(s.rows.reduce((t, r) => t + r.amountCents, 0)).toBe(80000);
    expect(s.changeCents).toBe(0);
  });

  it("keeps an unknown method's own name and a row with no time", () => {
    const s = paidSummary([{ method: "voucher", amount: 50, received_at: null }]);
    expect(s.rows[0]).toMatchObject({ method: "voucher", at: null, amountCents: 5000 });
  });
});
