import { getSessionContext } from "@/lib/auth/session";
import { bearerClient } from "@/lib/auth/bearer";
import { createClient } from "@/lib/supabase/server";
import { docToken } from "@/lib/receipt-token";
import { publicOrigin } from "@/lib/public-origin";

// The short public link (/d/<token>) to a document's PDF, as JSON. The tablet's "Send on WhatsApp"
// puts it in the message so WhatsApp opens straight on the customer's number (a wa.me chat) —
// a shared PDF file can't pick a chat for a number that isn't saved in the phone's contacts.
export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return Response.json({ error: "Invalid document." }, { status: 400 });

  const bearer = await bearerClient(req);
  if (bearer && !bearer.ok) return Response.json({ error: bearer.status === 403 ? "Forbidden" : "Unauthorized" }, { status: bearer.status });
  if (!bearer && !(await getSessionContext())) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const sb = bearer?.sb ?? (await createClient());
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data } = await (sb as any).from("documents").select("tenant_id").eq("id", id).maybeSingle();
  if (!data) return Response.json({ error: "Not found" }, { status: 404 });

  const origin = publicOrigin(new URL(req.url).origin, data.tenant_id);
  return Response.json({ url: `${origin}/d/${encodeURIComponent(await docToken(id))}` });
}
