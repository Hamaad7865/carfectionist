import { getSessionContext } from "@/lib/auth/session";
import { canViewReconciliation } from "@/lib/auth/roles";
import { getOwedReport } from "@/lib/supabase/queries/owed-report";
import { getTradingName } from "@/lib/supabase/queries/sales-journal";
import { renderOwedPdf, toOwedPdfProps } from "@/lib/pdf/owed-pdf";
import { PdfConfigError } from "@/lib/pdf/render";

// Never cache: this is who owes the shop right now.
export const dynamic = "force-dynamic";

/** "Who owes what" as a filed A4 report. `?q=` narrows it by customer name exactly as the
 *  Reconciliation search does, so the sheet matches the list it was printed from. */
export async function GET(req: Request) {
  // Auth (defense in depth; RLS is the real boundary on the queries below).
  const session = await getSessionContext();
  if (!session) return new Response("Unauthorized", { status: 401 });
  // Same gate as Reconciliation: the role floor plus the owner's per-user module override — a
  // link to this endpoint must not route around either.
  if (!canViewReconciliation(session.role, session.modules, session.tenantId)) {
    return new Response("Forbidden", { status: 403 });
  }

  const url = new URL(req.url);
  const q = (url.searchParams.get("q") ?? "").slice(0, 80);

  const [report, businessName] = await Promise.all([getOwedReport(q), getTradingName()]);
  const nowIso = new Date().toISOString();

  try {
    const pdf = await renderOwedPdf(toOwedPdfProps(report, businessName), nowIso, url.origin);
    return new Response(pdf, {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="who-owes-what-${report.asAt}.pdf"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    if (e instanceof PdfConfigError) {
      return new Response(`PDF generation is not configured yet. ${e.message}`, { status: 503, headers: { "Content-Type": "text/plain" } });
    }
    return new Response(`PDF error: ${(e as Error).message}`, { status: 500 });
  }
}
