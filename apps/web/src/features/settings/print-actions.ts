"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole, requireSession } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { hashStationKey, newStationKey } from "@/lib/print-station";
import { queuePrint, type QueueResult } from "@/lib/print-jobs";

// Settings → Printing: pair the laptop that has the printer, and switch one off.
// Owner only: a station key can print every document the shop has.
//
// Staff have no write grant on print_stations (only a column-limited read), so these
// actions write with the service role AFTER requireRole — and pin every write to the
// owner's own tenant.

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

export async function createStationAction(input: { name: string }): Promise<Result<{ key: string }>> {
  const session = await requireRole("owner");
  const parsed = z.object({ name: z.string().trim().min(1, "Give the laptop a name").max(60, "Keep the name under 60 characters") }).safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the name" };

  const sb = await createClient();
  const { data: me } = await sb.from("app_users").select("id").eq("auth_user_id", session.userId).maybeSingle();

  const key = newStationKey();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error } = await (createAdminClient() as any).from("print_stations").insert({
    tenant_id: session.tenantId,
    name: parsed.data.name,
    key_hash: await hashStationKey(key),
    created_by: (me as { id?: string } | null)?.id ?? null,
  });
  if (error) return { ok: false, error: "Could not add the laptop. Try again." };
  revalidatePath("/settings/printing");
  // Shown ONCE: only its hash is stored, so it cannot be read back later.
  return { ok: true, key };
}

export async function revokeStationAction(input: { id: string }): Promise<Result> {
  const session = await requireRole("owner");
  const parsed = z.object({ id: z.string().uuid() }).safeParse(input);
  if (!parsed.success) return { ok: false, error: "Unknown laptop" };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error } = await (createAdminClient() as any)
    .from("print_stations")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", parsed.data.id)
    .eq("tenant_id", session.tenantId)
    .is("revoked_at", null);
  if (error) return { ok: false, error: "Could not switch it off. Try again." };
  revalidatePath("/settings/printing");
  return { ok: true };
}

const PRINT_ROLES = ["owner", "manager", "cashier"];
const jobSchema = z.object({ id: z.string().uuid() });

/**
 * Settings → Printing: send a failed job to the laptop again. The same row goes back on the
 * queue with a fresh try count, so the tablet that is watching it sees it print.
 * Staff have no update grant on print_jobs, so this writes with the service role after the
 * role check, pinned to the caller's shop.
 */
export async function retryPrintJobAction(input: { id: string }): Promise<Result> {
  const session = await requireSession();
  if (!PRINT_ROLES.includes(session.role)) return { ok: false, error: "You can't print documents." };
  const parsed = jobSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Unknown print job" };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (createAdminClient() as any)
    .from("print_jobs")
    .update({ status: "queued", attempts: 0, error: null, station_id: null, claimed_at: null, finished_at: null })
    .eq("id", parsed.data.id)
    .eq("tenant_id", session.tenantId)
    .eq("status", "failed")
    .select("id")
    .maybeSingle();
  if (error) return { ok: false, error: "Could not send it again. Try again." };
  if (!data) return { ok: false, error: "That job is no longer failed — refresh the list." };
  revalidatePath("/settings/printing");
  return { ok: true };
}

/** Take back a job the laptop has not picked up yet (e.g. it was sent while the laptop was off). */
export async function cancelPrintJobAction(input: { id: string }): Promise<Result> {
  const session = await requireSession();
  if (!PRINT_ROLES.includes(session.role)) return { ok: false, error: "You can't print documents." };
  const parsed = jobSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Unknown print job" };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (createAdminClient() as any)
    .from("print_jobs")
    .delete()
    .eq("id", parsed.data.id)
    .eq("tenant_id", session.tenantId)
    .eq("status", "queued")
    .select("id")
    .maybeSingle();
  if (error) return { ok: false, error: "Could not cancel it. Try again." };
  if (!data) return { ok: false, error: "The laptop has already picked it up." };
  revalidatePath("/settings/printing");
  return { ok: true };
}

const queueSchema = z.object({
  docId: z.string().uuid(),
  requestKey: z.string().min(8).max(60),
  group: z.boolean().optional(),
});

/** Web "Print on laptop" — the same queue the tablet uses, as the signed-in staff member. */
export async function queuePrintAction(input: z.infer<typeof queueSchema>): Promise<QueueResult> {
  const session = await requireSession();
  if (!["owner", "manager", "cashier"].includes(session.role)) return { ok: false, error: "You can't print documents." };
  const parsed = queueSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Unknown document" };
  return queuePrint(await createClient(), parsed.data);
}
