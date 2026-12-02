import { createAdminClient } from "@/lib/supabase/admin";

// The print station's side of "Print on the laptop" (migration 20261202000010).
//
// The program on the laptop has no staff session: it holds a random station key, minted once
// on Settings → Printing, and sends it as a Bearer header. Only the key's SHA-256 lives in the
// database, so a leaked database row cannot be replayed. Once the key checks out, the routes
// use the service role — and EVERY query they make is filtered by the station's tenant_id,
// because the service role bypasses RLS: that filter is the only tenant boundary here.

export const STATION_KEY_PREFIX = "ps_";

export type Station = { id: string; tenant_id: string; name: string };

function hex(buf: ArrayBuffer): string {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function hashStationKey(key: string): Promise<string> {
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key)));
}

/** A fresh station key: 32 random bytes, base64url, with a recognisable prefix. */
export function newStationKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const b64 = btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return STATION_KEY_PREFIX + b64;
}

/**
 * Who is calling? Returns the station and a service-role client, or null for a missing,
 * malformed, unknown or revoked key. Also records that the station is alive (and, when the
 * program says, which printer it prints to) — that is what "Laptop printer: online" reads.
 */
export async function authStation(req: Request): Promise<{ station: Station; admin: ReturnType<typeof createAdminClient> } | null> {
  const auth = req.headers.get("authorization") ?? "";
  const key = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (!key.startsWith(STATION_KEY_PREFIX) || key.length < 20 || key.length > 100) return null;

  const admin = createAdminClient();
  const hash = await hashStationKey(key);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data } = await (admin as any)
    .from("print_stations")
    .select("id, tenant_id, name, key_hash")
    .eq("key_hash", hash)
    .is("revoked_at", null)
    .maybeSingle();
  const row = data as (Station & { key_hash: string }) | null;
  if (!row || row.key_hash !== hash) return null;

  const printer = req.headers.get("x-printer-name")?.slice(0, 120) || undefined;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await (admin as any)
    .from("print_stations")
    .update({ last_seen_at: new Date().toISOString(), ...(printer ? { printer_name: printer } : {}) })
    .eq("id", row.id)
    .eq("tenant_id", row.tenant_id);

  return { station: { id: row.id, tenant_id: row.tenant_id, name: row.name }, admin };
}
