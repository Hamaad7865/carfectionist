import { authStation } from "@/lib/print-station";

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
  // The address that just answered — the only one known to work from this laptop. Every
  // print-station route answers on any of the Worker's hosts, so there is nothing to switch to.
  // (Until 2026-12-02 a tyre-centre key was sent to tyrecentre.hazsoftware.com, which has no DNS
  // record, and the installed program then failed every request: "Cannot reach the server".)
  const webUrl = new URL(req.url).origin;
  return new Response(
    JSON.stringify({ ok: true, station: who.station.name, shop: s?.trading_name || s?.legal_name || null, webUrl }),
    { headers: { "content-type": "application/json", "cache-control": "no-store" } },
  );
}
