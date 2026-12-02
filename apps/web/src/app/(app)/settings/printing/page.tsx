import { getSessionContext } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { STATION_ONLINE_MS } from "@/lib/print-jobs";
import { SettingsNav } from "@/features/settings/SettingsNav";
import { PrintingPanel, type StationRow } from "@/features/settings/PrintingPanel";
import { PrintJobLog } from "@/features/settings/PrintJobLog";
import { PRINT_JOB_KEEP_DAYS, type PrintJobRow } from "@/lib/print-job-log";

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
  const canPrint = ["owner", "manager", "cashier"].includes(session?.role ?? "");

  // The last 30 days — the same window the nightly cleanup keeps.
  const since = new Date(now - PRINT_JOB_KEEP_DAYS * 86_400_000).toISOString();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: jobRows } = await (sb as any)
    .from("print_jobs")
    .select(
      "id, document_id, status, copies, attempts, error, created_at, finished_at, device_code, document:documents(number, doc_type), requester:app_users(display_name), station:print_stations(name)",
    )
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(300);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const jobs: PrintJobRow[] = ((jobRows ?? []) as any[]).map((r) => ({
    id: r.id,
    documentId: r.document_id,
    number: r.document?.number ?? null,
    docType: r.document?.doc_type ?? null,
    status: r.status,
    copies: r.copies,
    attempts: r.attempts,
    error: r.error,
    createdAt: r.created_at,
    finishedAt: r.finished_at,
    requestedBy: r.requester?.display_name ?? null,
    deviceCode: r.device_code,
    stationName: r.station?.name ?? null,
  }));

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
        <div className="mt-8">
          <PrintJobLog jobs={jobs} canAct={canPrint} />
        </div>
      </div>
    </div>
  );
}
