import { describe, expect, it } from "vitest";
import { NEUTRAL_MAIL_DOMAIN, senderFor } from "./email-sender";

const TYRE_CENTRE = "1f060b86-ad63-4dc7-93fb-a1fdfae18b27";
const CARFECTIONIST = "11111111-1111-4111-8111-000000000001";

describe("senderFor — the From line a customer sees", () => {
  it("never sends another shop's mail from Carfectionist's address", () => {
    const from = senderFor(TYRE_CENTRE, "documents", "Garage De L'Est");
    expect(from).toEqual({ email: `documents@${NEUTRAL_MAIL_DOMAIN}`, name: "Garage De L'Est" });
    expect(from.email).not.toContain("carfectionist");
  });

  it("keeps Carfectionist's own address for Carfectionist's shops", () => {
    expect(senderFor(CARFECTIONIST, "receipts", "Carfectionist")).toEqual({
      email: "receipts@app-carfectionist.com",
      name: "Carfectionist",
    });
  });

  it("sends from a subdomain, so hazsoftware.com's own mailboxes are untouched", () => {
    expect(NEUTRAL_MAIL_DOMAIN).toBe("app.hazsoftware.com");
  });
});
