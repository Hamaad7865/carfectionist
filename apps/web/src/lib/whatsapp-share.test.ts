import { describe, it, expect } from "vitest";
import { shareCaption, waMeUrl } from "./whatsapp-share";

// The tablet's ShareCaptionTest.kt uses these same three fixtures — change both together.
describe("shareCaption", () => {
  it("one invoice: shop, number, total", () => {
    expect(shareCaption({ shopName: "Garage De L'Est", invoices: [{ number: "INV-0012" }], totalCents: 3_200_000 }))
      .toBe("Garage De L'Est — Invoice INV-0012 — Total Rs 32,000.00");
  });
  it("two companies: both numbers", () => {
    expect(shareCaption({ shopName: "Garage De L'Est", invoices: [{ number: "INV-0012" }, { number: "SRV-0003" }], totalCents: 3_245_050 }))
      .toBe("Garage De L'Est — Invoices INV-0012, SRV-0003 — Total Rs 32,450.50");
  });
  it("no number yet is left out, not printed blank", () => {
    expect(shareCaption({ shopName: " Garage De L'Est ", invoices: [{ number: null }], totalCents: 5_000 }))
      .toBe("Garage De L'Est — Total Rs 50.00");
  });
});

describe("waMeUrl", () => {
  it("a local mobile gets the 230 prefix and an encoded text", () => {
    expect(waMeUrl("5712 3456", "Total Rs 1.00 — thanks")).toBe(
      `https://wa.me/23057123456?text=${encodeURIComponent("Total Rs 1.00 — thanks")}`,
    );
  });
  it("an international number passes through", () => {
    expect(waMeUrl("+33 6 12 34 56 78", "hi")).toBe("https://wa.me/33612345678?text=hi");
  });
  it("junk or empty is null", () => {
    expect(waMeUrl("12", "hi")).toBeNull();
    expect(waMeUrl("", "hi")).toBeNull();
    expect(waMeUrl(null, "hi")).toBeNull();
  });
});
