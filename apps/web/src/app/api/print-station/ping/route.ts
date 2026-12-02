import { authStation } from "@/lib/print-station";
import { isTyreShop } from "@/lib/auth/roles";

// Setup check for the print station: "does this key work, and whose shop is it?" — answered
// without claiming a job, so running the installer never eats a queued print.
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const who = await authStation(req);
  if (!who) return new Response(JSON.stringify({ ok: false }), { status: 401, headers: { "content-type": "application/json" } });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: shop } = await (who.admin as any)
    .from("business_settings")
    .select("trading_name, legal_name")
    .eq("id", who.station.tenant_id)
    .maybeSingle();
  const s = shop as { trading_name?: string | null; legal_name?: string | null } | null;
  // The shop's own back-office address, so the installer can settle on it whatever was typed
  // (the tyre centre lives on its own host; every route here answers on either).
  const webUrl = isTyreShop(who.station.tenant_id) ? "https://tyrecentre.hazsoftware.com" : new URL(req.url).origin;
  return new Response(
    JSON.stringify({ ok: true, station: who.station.name, shop: s?.trading_name || s?.legal_name || null, webUrl }),
    { headers: { "content-type": "application/json", "cache-control": "no-store" } },
  );
}
