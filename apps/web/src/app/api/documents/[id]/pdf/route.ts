import { getDocumentProps } from "@/lib/supabase/queries/render";
import { getSessionContext } from "@/lib/auth/session";
import { renderDocumentPdf } from "@/lib/pdf/document-pdf";
import { PdfConfigError, lastPdfTiming } from "@/lib/pdf/render";
import { bearerClient } from "@/lib/auth/bearer";

// Two ways in: the browser's cookie session, or the tablet's Supabase token as a Bearer header
// (the tablet saves this PDF and hands it to the WhatsApp app on the device — lib/whatsapp-share.ts).
export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  // Auth (defense in depth; RLS is the real boundary on the query below).
  const bearer = await bearerClient(req);
  if (bearer && !bearer.ok) return new Response(bearer.status === 403 ? "Forbidden" : "Unauthorized", { status: bearer.status });
  if (!bearer) {
    const session = await getSessionContext();
    if (!session) return new Response("Unauthorized", { status: 401 });
  }

  const tProps = Date.now();
  const props = await getDocumentProps(id, bearer?.sb);
  const propsMs = Date.now() - tProps;
  if (!props) return new Response("Not found", { status: 404 });

  try {
    const pdf = await renderDocumentPdf(props, new URL(req.url).origin);
    return new Response(pdf, {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${props.number ?? "document"}.pdf"`,
        // Where a slow PDF's time went (render.ts lastPdfTiming).
        "Server-Timing": `props;dur=${propsMs}, ${lastPdfTiming}`,
      },
    });
  } catch (e) {
    if (e instanceof PdfConfigError) {
      return new Response(
        `PDF generation is not configured yet. ${e.message}\n\n` +
          `A faithful printable view is available at /print/doc/${id} (use the browser's Print → Save as PDF).`,
        { status: 503, headers: { "Content-Type": "text/plain" } },
      );
    }
    return new Response(`PDF error: ${(e as Error).message}`, { status: 500 });
  }
}
