import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { OwedA4 } from "./OwedA4";
import { ageLabel, shortDate, toOwedPdfProps } from "@/lib/pdf/owed-pdf";
import { buildOwedReport } from "@/lib/supabase/queries/owed-report";

// The PDF is rendered by a headless browser we cannot run in a unit test, so the closest useful
// check is the markup it is handed: it renders, and the figures the owner reads are in it.

const bill = (id: string, customerId: string, number: string | null, issueDate: string | null, cents: number) => ({
  id, number, customerId, customerName: "", issueDate, totalCents: cents, paidCents: 0, outstandingCents: cents,
});

const report = buildOwedReport(
  [
    { id: "c1", name: "Yash Motors", balanceCents: 250_00, carriedCents: 0 },
    { id: "c2", name: "Priya Ramdin", balanceCents: 290_00, carriedCents: -50_00 },
    { id: "c3", name: "Zed Autos", balanceCents: 80_00, carriedCents: 80_00 },
  ],
  [
    bill("a", "c1", "INV-1", "2026-09-01", 100_00),
    bill("b", "c1", "INV-2", "2026-07-01", 150_00),
    bill("c", "c2", "INV-3", "2026-09-09", 300_00),
    bill("d", "c2", null, null, 40_00),
  ],
  "2026-09-10",
);

describe("OwedA4", () => {
  const props = toOwedPdfProps(report, "GARAGE DE L'EST");
  const html = renderToStaticMarkup(<OwedA4 {...props} />);

  it("heads the sheet with the shop and the day it is as at", () => {
    expect(html).toContain("GARAGE DE L&#x27;EST");
    expect(html).toContain("Who owes what");
    expect(html).toContain("As at Thursday 10 September 2026");
  });

  it("prints every customer, their bills and the grand total", () => {
    for (const s of ["Yash Motors", "Priya Ramdin", "Zed Autos", "INV-1", "INV-2", "INV-3", "1 Jul 2026", "71 days", "Rs 620.00"]) {
      expect(html).toContain(s);
    }
    expect(props.customerCount).toBe(3);
    expect(props.overdueLabel).toBe("Rs 150.00");
  });

  it("shows carried money on its own line — a debt as owed, a store credit as negative", () => {
    expect(html).toContain("Carried forward from the previous system");
    expect(html).toContain("Store credit carried forward");
    expect(html).toContain("Rs -50.00");
  });

  it("says so when the search matches nobody", () => {
    const none = buildOwedReport([], [], "2026-09-10", "nobody");
    const out = renderToStaticMarkup(<OwedA4 {...toOwedPdfProps(none, "X")} />);
    expect(out).toContain("Customers matching “nobody”");
    expect(out).toContain("Nobody owing matches this search.");
  });
});

describe("owed PDF labels", () => {
  it("formats dates without Intl", () => {
    expect(shortDate("2026-03-17")).toBe("17 Mar 2026");
    expect(shortDate(null)).toBe("—");
  });
  it("words an age in days", () => {
    expect([0, 1, 12, null].map(ageLabel)).toEqual(["today", "1 day", "12 days", "—"]);
  });
});
