import { createClient as createSupabaseClient, type SupabaseClient } from "@supabase/supabase-js";

/** Roles that may hand a customer a document — the same floor as the send route and
 *  sendDocumentAction. RLS lets every tenant member READ documents, so without this gate a
 *  technician's token could pull any invoice PDF. */
const CAN_SHARE_DOCUMENTS = ["owner", "manager", "cashier"];

export type BearerResult =
  | { ok: true; sb: SupabaseClient }
  | { ok: false; status: 401 | 403 };

/** The tablet's way in: it has no cookie, so it presents its Supabase access token as a Bearer
 *  header. Returns an RLS client bound to that token (queries run AS the operator), after
 *  checking the token is live and the operator may share documents. Returns null when the
 *  request carries no Bearer header at all, so the caller can fall back to the cookie session. */
export async function bearerClient(req: Request): Promise<BearerResult | null> {
  const auth = req.headers.get("authorization") ?? "";
  if (!auth.startsWith("Bearer ")) return null;
  const token = auth.slice(7);
  if (!token) return { ok: false, status: 401 };

  const sb = createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false, autoRefreshToken: false } },
  );
  const { data: me } = await sb.auth.getUser(token);
  if (!me?.user) return { ok: false, status: 401 };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: appUser } = await (sb as any).from("app_users").select("role").eq("auth_user_id", me.user.id).eq("is_active", true).maybeSingle();
  const role = appUser?.role as string | undefined;
  if (!role || !CAN_SHARE_DOCUMENTS.includes(role)) return { ok: false, status: 403 };
  return { ok: true, sb };
}
