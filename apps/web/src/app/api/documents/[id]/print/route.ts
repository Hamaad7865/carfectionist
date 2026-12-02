import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { queuePrint } from "@/lib/print-jobs";

// Tablet entry point for "Print on laptop": the POS calls this with the operator's Supabase
// access token as a Bearer header (same trust model as /api/documents/{id}/send). The job is
// queued AS the operator through RLS; the laptop's print station picks it up.
export const dynamic = "force-dynamic";

const body = z.object({
  requestKey: z.string().min(8).max(60),
  copies: z.number().int().min(1).max(5).optional(),
  deviceCode: z.string().max(40).nullable().optional(),
  group: z.boolean().optional(),
});

function json(b: unknown, status = 200): Response {
  return new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) return json({ ok: false, error: "Unknown document" }, 400);

  const auth = req.headers.get("authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : null;
  if (!token) return json({ ok: false, error: "unauthorized" }, 401);

  const sb = createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false, autoRefreshToken: false } },
  );
  const { data: me } = await sb.auth.getUser(token);
  if (!me?.user) return json({ ok: false, error: "unauthorized" }, 401);

  // Same people who may send a document to a customer may print it.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: appUser } = await (sb as any).from("app_users").select("role").eq("auth_user_id", me.user.id).eq("is_active", true).maybeSingle();
  const role = appUser?.role as string | undefined;
  if (!role || !["owner", "manager", "cashier"].includes(role)) return json({ ok: false, error: "forbidden" }, 403);

  let parsed;
  try {
    parsed = body.safeParse(await req.json());
  } catch {
    return json({ ok: false, error: "bad request" }, 400);
  }
  if (!parsed.success) return json({ ok: false, error: "bad request" }, 400);

  const r = await queuePrint(sb, { docId: id, ...parsed.data });
  return json(r, r.ok ? 200 : 422);
}
