import { describe, expect, it } from "vitest";
import { passwordResetEmail } from "./password-reset-email";
import { shopMailName } from "./email-sender";

const TYRE_CENTRE = "1f060b86-ad63-4dc7-93fb-a1fdfae18b27";
const CARFECTIONIST = "11111111-1111-4111-8111-000000000001";
const base = { to: "staff@example.mu", name: "Ravi", link: "https://app.hazsoftware.com/auth/reset?token_hash=t", minutes: 60 };

describe("passwordResetEmail — the reset mail follows the shop", () => {
  it("says nothing of Carfectionist to another shop's staff", () => {
    const m = passwordResetEmail({ ...base, tenantId: TYRE_CENTRE, shopName: "Garage De L'Est" });
    expect(JSON.stringify(m).toLowerCase()).not.toContain("carfectionist");
    expect(m.from).toEqual({ email: "accounts@app.hazsoftware.com", name: "Garage De L'Est" });
    expect(m.subject).toBe("Reset your Garage De L'Est password");
    expect(m.html).toContain("GARAGE DE L'EST");
    expect(m.text).toContain(base.link);
  });

  it("reads exactly as before for Carfectionist's staff", () => {
    const m = passwordResetEmail({ ...base, tenantId: CARFECTIONIST, shopName: "Carfectionist" });
    expect(m.from).toEqual({ email: "accounts@app-carfectionist.com", name: "Carfectionist" });
    expect(m.subject).toBe("Reset your Carfectionist password");
    expect(m.html).toContain("CARFECTIONIST");
  });

  it("escapes what a person typed", () => {
    const m = passwordResetEmail({ ...base, name: "<b>Ravi</b>", tenantId: TYRE_CENTRE, shopName: "A & <B>" });
    expect(m.html).not.toContain("<b>Ravi</b>");
    expect(m.html).toContain("&lt;b&gt;Ravi&lt;/b&gt;");
    expect(m.html).toContain("A &amp; &lt;B&gt;");
  });
});

describe("shopMailName", () => {
  it("is Carfectionist for Carfectionist's shops, whatever their settings say", () => {
    expect(shopMailName(CARFECTIONIST, "Carfectionist Ltd")).toBe("Carfectionist");
  });
  it("is the shop's own name otherwise, never Carfectionist", () => {
    expect(shopMailName(TYRE_CENTRE, "  Garage De L'Est ")).toBe("Garage De L'Est");
    expect(shopMailName(TYRE_CENTRE, null)).toBe("HAZ Software");
  });
});
