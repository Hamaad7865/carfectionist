import { getSessionContext } from "@/lib/auth/session";
import { getReceipt } from "@/lib/supabase/queries/receipt";

// The receipt slip as JSON, for the hover/long-press peek on bill links
// (components/ReceiptPeek). Same data as /print/receipt/[id]; RLS scopes it.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) return new Response("Not found", { status: 404 });

  const session = await getSessionContext();
  if (!session) return new Response("Unauthorized", { status: 401 });

  const receipt = await getReceipt(id);
  if (!receipt) return new Response("Not found", { status: 404 });

  // Short private cache: a later payment changes the slip, so don't hold it long.
  return Response.json(receipt, { headers: { "Cache-Control": "private, max-age=30" } });
}
