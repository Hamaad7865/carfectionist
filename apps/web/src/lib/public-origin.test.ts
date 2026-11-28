import { describe, expect, it } from "vitest";
import { NEUTRAL_ORIGIN, publicOrigin } from "./public-origin";

const TYRE_CENTRE = "1f060b86-ad63-4dc7-93fb-a1fdfae18b27";
const CARFECTIONIST = "11111111-1111-4111-8111-000000000001";

describe("publicOrigin — the address a customer sees in a link we send", () => {
  it("never gives another shop's customer Carfectionist's address (the tyre tablet talks to it)", () => {
    expect(publicOrigin("https://app-carfectionist.com", TYRE_CENTRE)).toBe(NEUTRAL_ORIGIN);
    expect(NEUTRAL_ORIGIN).not.toContain("carfectionist");
  });

  it("keeps Carfectionist's own address for Carfectionist's shops", () => {
    expect(publicOrigin("https://app-carfectionist.com", CARFECTIONIST)).toBe("https://app-carfectionist.com");
  });

  it("keeps any address that is not Carfectionist's", () => {
    expect(publicOrigin("https://app.hazsoftware.com", TYRE_CENTRE)).toBe("https://app.hazsoftware.com");
    expect(publicOrigin("https://tyrecentre.hazsoftware.com", TYRE_CENTRE)).toBe("https://tyrecentre.hazsoftware.com");
  });

  it("leaves a developer's machine alone", () => {
    expect(publicOrigin("http://localhost:3000", TYRE_CENTRE)).toBe("http://localhost:3000");
    expect(publicOrigin("http://10.0.2.2:3000", TYRE_CENTRE)).toBe("http://10.0.2.2:3000");
  });
});
