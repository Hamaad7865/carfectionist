import type { SupabaseClient } from "@supabase/supabase-js";

// "Print on the laptop" — the queue half (see migration 20261202000010).
//
// Staff never talk to the printer: they drop a row in print_jobs, and the print station on
// the laptop (tools/print-station/) asks /api/print-station/next for it. This file is the one
// place that decides WHAT may be queued, shared by the tablet route and the web action so
// both refuse the same things in the same words.

/** A station that has not asked for work in this long is treated as switched off. */
export const STATION_ONLINE_MS = 90_000;

/** A claimed job that has not reported back in this long goes back on the queue (once more). */
export const CLAIM_STALE_MS = 3 * 60_000;
/** After this many claims a job stops being retried and is marked failed. */
export const MAX_ATTEMPTS = 2;

export type QueueInput = {
  docId: string;
  /** Same key on a retry or a double tap = the same job, never a second printout. */
  requestKey: string;
  copies?: number;
  deviceCode?: string | null;
  /** Two-company checkout: print every company's bill, not just this one. */
  group?: boolean;
};

export type QueueResult =
  | { ok: true; jobs: { id: string; documentId: string; number: string | null }[]; stationOnline: boolean }
  | { ok: false; error: string };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Sb = SupabaseClient<any, any, any>;

type DocRow = { id: string; tenant_id: string; status: string; number: string | null; checkout_group_id: string | null };

/** Is any of this shop's paired laptops alive right now? */
export async function stationOnline(sb: Sb): Promise<boolean> {
  const { data } = await sb
    .from("print_stations")
    .select("last_seen_at")
    .is("revoked_at", null)
    .order("last_seen_at", { ascending: false, nullsFirst: false })
    .limit(1);
  const seen = (data?.[0] as { last_seen_at?: string | null } | undefined)?.last_seen_at;
  return !!seen && Date.now() - new Date(seen).getTime() < STATION_ONLINE_MS;
}

/**
 * Queue a document (or its whole two-company checkout) for the laptop printer, AS the caller:
 * [sb] must be an RLS client bound to the staff member, so they can only queue their own
 * shop's documents and the row records who asked.
 */
export async function queuePrint(sb: Sb, input: QueueInput): Promise<QueueResult> {
  const copies = Math.min(5, Math.max(1, Math.trunc(input.copies ?? 1)));

  const { data: me } = await sb.rpc("current_app_user");
  const authId = (Array.isArray(me) ? me[0] : me)?.user_id as string | undefined;
  if (!authId) return { ok: false, error: "Not signed in — sign in again and retry." };
  const { data: appUser } = await sb.from("app_users").select("id").eq("auth_user_id", authId).maybeSingle();
  const appUserId = (appUser as { id?: string } | null)?.id;
  if (!appUserId) return { ok: false, error: "Not signed in — sign in again and retry." };

  const { data: self } = await sb
    .from("documents")
    .select("id, tenant_id, status, number, checkout_group_id")
    .eq("id", input.docId)
    .maybeSingle();
  const doc = self as DocRow | null;
  if (!doc) return { ok: false, error: "That document was not found." };

  let docs: DocRow[] = [doc];
  if (input.group && doc.checkout_group_id) {
    const { data: parts } = await sb
      .from("documents")
      .select("id, tenant_id, status, number, checkout_group_id")
      .eq("checkout_group_id", doc.checkout_group_id)
      .order("number", { ascending: true });
    if (parts && parts.length > 0) docs = parts as DocRow[];
  }
  docs = docs.filter((d) => d.status !== "void");
  if (docs.length === 0) return { ok: false, error: "That document was voided — there is nothing to print." };
  // Only what the customer could hold: a draft has no number and is not a document yet.
  if (docs.some((d) => d.status === "draft" || !d.number)) {
    return { ok: false, error: "Issue the document first — a draft cannot be printed." };
  }

  const { count: stations } = await sb
    .from("print_stations")
    .select("id", { count: "exact", head: true })
    .is("revoked_at", null);
  if (!stations) return { ok: false, error: "No laptop printer is set up yet — the owner adds one in Settings → Printing." };

  const rows = docs.map((d) => ({
    tenant_id: d.tenant_id,
    document_id: d.id,
    copies,
    request_key: docs.length > 1 ? `${input.requestKey}:${d.id.slice(0, 8)}` : input.requestKey,
    requested_by: appUserId,
    device_code: input.deviceCode ?? null,
  }));

  const jobs: { id: string; documentId: string; number: string | null }[] = [];
  for (const row of rows) {
    const { data, error } = await sb.from("print_jobs").insert(row).select("id").maybeSingle();
    let id = (data as { id?: string } | null)?.id;
    if (error) {
      // 23505 = this request key was already queued (a retry or a double tap): reuse that job.
      if (error.code !== "23505") return { ok: false, error: "Could not send it to the printer. Try again." };
      const { data: existing } = await sb
        .from("print_jobs")
        .select("id")
        .eq("tenant_id", row.tenant_id)
        .eq("request_key", row.request_key)
        .maybeSingle();
      id = (existing as { id?: string } | null)?.id;
    }
    if (!id) return { ok: false, error: "Could not send it to the printer. Try again." };
    jobs.push({ id, documentId: row.document_id, number: docs.find((d) => d.id === row.document_id)?.number ?? null });
  }

  return { ok: true, jobs, stationOnline: await stationOnline(sb) };
}
