import { z } from "zod";
import { authStation } from "@/lib/print-station";

// The print station reports how a job it claimed went. Only the station that claimed the job,
// and only while it is still claimed — a late report after the stale sweep re-queued it is
// ignored rather than marking someone else's print.
export const dynamic = "force-dynamic";

const body = z.object({
  status: z.enum(["printed", "failed"]),
  error: z.string().max(300).optional(),
});

function json(b: unknown, status = 200): Response {
  return new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const who = await authStation(req);
  if (!who) return json({ ok: false, error: "unauthorized" }, 401);
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) return json({ ok: false, error: "bad id" }, 400);

  let parsed;
  try {
    parsed = body.safeParse(await req.json());
  } catch {
    return json({ ok: false, error: "bad request" }, 400);
  }
  if (!parsed.success) return json({ ok: false, error: "bad request" }, 400);

  const patch = {
    status: parsed.data.status,
    error: parsed.data.status === "failed" ? (parsed.data.error ?? "The printer refused the job.") : null,
    finished_at: new Date().toISOString(),
    station_id: who.station.id,
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const admin = who.admin as any;
  const { data } = await admin
    .from("print_jobs")
    .update(patch)
    .eq("id", id)
    .eq("tenant_id", who.station.tenant_id)
    .eq("station_id", who.station.id)
    .eq("status", "claimed")
    .select("id")
    .maybeSingle();
  if (data) return json({ ok: true });

  // A LATE "printed" (the laptop lost the network after printing, and the stale sweep put the
  // job back on the queue): it did print, so record that — otherwise it would print twice.
  if (parsed.data.status === "printed") {
    const { data: late } = await admin
      .from("print_jobs")
      .update(patch)
      .eq("id", id)
      .eq("tenant_id", who.station.tenant_id)
      .eq("status", "queued")
      .select("id")
      .maybeSingle();
    if (late) return json({ ok: true, late: true });
  }
  return json({ ok: false });
}
