import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));

import { hashStationKey, newStationKey, authStation, STATION_KEY_PREFIX } from "./print-station";

describe("print station keys", () => {
  it("mints a prefixed, url-safe, unguessable key — a different one every time", () => {
    const a = newStationKey();
    const b = newStationKey();
    expect(a.startsWith(STATION_KEY_PREFIX)).toBe(true);
    expect(a).toMatch(/^ps_[A-Za-z0-9_-]{43}$/);
    expect(a).not.toBe(b);
  });

  it("stores only a SHA-256 hex digest (matches the column's check)", async () => {
    // sha256("abc")
    expect(await hashStationKey("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(await hashStationKey(newStationKey())).toMatch(/^[0-9a-f]{64}$/);
  });

  it("refuses a missing or malformed key before touching the database", async () => {
    const { createAdminClient } = await import("@/lib/supabase/admin");
    for (const h of [undefined, "Bearer ", "Bearer eyJhbGciOi.staff.jwt", "Basic ps_abc"]) {
      const req = new Request("https://x.test/api/print-station/next", { headers: h ? { authorization: h } : {} });
      expect(await authStation(req)).toBeNull();
    }
    expect(createAdminClient).not.toHaveBeenCalled();
  });
});
