import { authStation } from "@/lib/print-station";
import { CLAIM_STALE_MS, MAX_ATTEMPTS } from "@/lib/print-jobs";
import { getDocumentProps } from "@/lib/supabase/queries/render";
import { renderDocumentPdf } from "@/lib/pdf/document-pdf";

// The print station asks "anything for me?" every few seconds.
//   204          nothing queued
//   200 + PDF    one job, claimed for this station; headers say which job and how many copies
//   401          unknown or revoked station key
// The station then reports printed/failed on /api/print-station/jobs/{id}.
export const dynamic = "force-dynamic";

type JobRow = { id: string; document_id: string; copies: number; attempts: number; claimed_at: string | null };

export async function GET(req: Request) {
  const who = await authStation(req);
  if (!who) return new Response("Unauthorized", { status: 401 });
  const { station } = who;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const admin = who.admin as any;
  const now = new Date();

  // 1. Claims that never reported back (the laptop crashed or lost the network mid-print):
  //    one more try, then give up loudly rather than reprint forever.
  const staleBefore = new Date(now.getTime() - CLAIM_STALE_MS).toISOString();
  const { data: stale } = await admin
    .from("print_jobs")
    .select("id, attempts")
    .eq("tenant_id", station.tenant_id)
    .eq("status", "claimed")
    .lt("claimed_at", staleBefore)
    .limit(20);
  for (const s of (stale ?? []) as { id: string; attempts: number }[]) {
    const giveUp = s.attempts >= MAX_ATTEMPTS;
    await admin
      .from("print_jobs")
      .update(
        giveUp
          ? { status: "failed", error: "The laptop did not confirm the print.", finished_at: now.toISOString() }
          : { status: "queued", station_id: null, claimed_at: null },
      )
      .eq("id", s.id)
      .eq("tenant_id", station.tenant_id)
      .eq("status", "claimed");
  }

  // 2. The oldest queued job — claimed only if nobody else got it first.
  const { data: next } = await admin
    .from("print_jobs")
    .select("id, document_id, copies, attempts, claimed_at")
    .eq("tenant_id", station.tenant_id)
    .eq("status", "queued")
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  const job = next as JobRow | null;
  if (!job) return new Response(null, { status: 204 });

  const { data: claimed } = await admin
    .from("print_jobs")
    .update({ status: "claimed", station_id: station.id, claimed_at: now.toISOString(), attempts: job.attempts + 1, error: null })
    .eq("id", job.id)
    .eq("tenant_id", station.tenant_id)
    .eq("status", "queued")
    .select("id")
    .maybeSingle();
  if (!claimed) return new Response(null, { status: 204 }); // another station took it; ask again

  const fail = async (error: string) => {
    await admin
      .from("print_jobs")
      .update({ status: "failed", error, finished_at: new Date().toISOString() })
      .eq("id", job.id)
      .eq("tenant_id", station.tenant_id);
  };

  // 3. The same PDF the customer gets by email. getDocumentProps runs on the service role, so
  //    pin the document to the station's shop before rendering anything.
  const { data: doc } = await admin
    .from("documents")
    .select("id, number, status")
    .eq("id", job.document_id)
    .eq("tenant_id", station.tenant_id)
    .maybeSingle();
  if (!doc || !doc.number || doc.status === "draft") {
    await fail("That document is not issued, so it cannot be printed.");
    return new Response(null, { status: 204 });
  }
  const props = await getDocumentProps(job.document_id, who.admin);
  if (!props) {
    await fail("That document was not found.");
    return new Response(null, { status: 204 });
  }

  let pdf: Uint8Array | ArrayBuffer;
  try {
    pdf = await renderDocumentPdf(props, new URL(req.url).origin);
  } catch (e) {
    // Back on the queue straight away (or failed after the last try), so the tablet hears
    // about a broken render within seconds rather than after the 3-minute sweep.
    const giveUp = job.attempts + 1 >= MAX_ATTEMPTS;
    await admin
      .from("print_jobs")
      .update(
        giveUp
          ? { status: "failed", error: "The document could not be turned into a PDF. Try again later.", finished_at: new Date().toISOString() }
          : { status: "queued", station_id: null, claimed_at: null },
      )
      .eq("id", job.id)
      .eq("tenant_id", station.tenant_id)
      .eq("status", "claimed");
    return new Response(`PDF error: ${(e as Error).message}`, { status: 503 });
  }

  return new Response(pdf as BodyInit, {
    headers: {
      "Content-Type": "application/pdf",
      "Cache-Control": "no-store",
      "X-Print-Job-Id": job.id,
      "X-Print-Copies": String(job.copies),
      "X-Document-Number": String(doc.number),
    },
  });
}
