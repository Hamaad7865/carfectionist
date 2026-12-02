import { getSessionContext } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { STATION_ONLINE_MS } from "@/lib/print-jobs";
import { SettingsNav } from "@/features/settings/SettingsNav";
import { PrintingPanel, type StationRow } from "@/features/settings/PrintingPanel";

export default async function PrintingSettingsPage() {
  const session = await getSessionContext();
  const sb = await createClient();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data } = await (sb as any)
    .from("print_stations")
    .select("id, name, printer_name, last_seen_at, created_at")
    .is("revoked_at", null)
    .order("created_at", { ascending: true });
  // eslint-disable-next-line react-hooks/purity -- a server render reads the clock once
  const now = Date.now();
  const stations: StationRow[] = ((data ?? []) as Record<string, string | null>[]).map((r) => ({
    id: r.id as string,
    name: r.name as string,
    printerName: r.printer_name,
    lastSeenAt: r.last_seen_at,
    createdAt: r.created_at as string,
    online: !!r.last_seen_at && now - new Date(r.last_seen_at).getTime() < STATION_ONLINE_MS,
  }));
  const canManage = session?.role === "owner";

  return (
    <div className="p-4 sm:p-6">
      <div className="mx-auto max-w-3xl">
        <SettingsNav active="printing" />
        <h2 className="font-display text-[20px] font-extrabold text-ink-strong">Printing</h2>
        <p className="mt-1 text-[13px] text-muted">
          {canManage
            ? "The laptop the printer is plugged into. Once it is added and its printing program is running, “Print on laptop” on the tablet prints there — even while the laptop is locked. It must stay switched on and awake."
            : "The laptop the printer is plugged into. Only the owner can add or switch one off."}
        </p>
        <div className="mt-6">
          <PrintingPanel stations={stations} canManage={canManage} />
        </div>
      </div>
    </div>
  );
}
