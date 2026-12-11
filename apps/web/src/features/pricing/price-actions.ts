"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";

const printed = z.array(z.object({ id: z.string().uuid(), queuedPrice: z.number().nonnegative() })).min(1).max(500);
const ids = z.array(z.string().uuid()).min(1).max(500);
type Result = { ok: true; count: number; skipped: number } | { ok: false; error: string };

/**
 * The tags have been printed: they leave the waiting list (kept as a record via printed_at). A tag is only marked if
 * it is still queued at the price the person printed: one whose price changed since (another bill) stays on the list.
 */
export async function markPriceTagsPrintedAction(input: { id: string; queuedPrice: number }[]): Promise<Result> {
  const ctx = await requireRole("owner", "manager");
  const parsed = printed.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Pick at least one tag." };
  const sb = await createClient();
  let count = 0;
  for (const tag of parsed.data) {
    const { data, error } = await sb
      .from("price_tag_queue")
      .update({ printed_at: new Date().toISOString() })
      .eq("id", tag.id)
      .eq("tenant_id", ctx.tenantId)
      .eq("new_price", tag.queuedPrice)
      .is("printed_at", null)
      .select("id");
    if (error) return { ok: false, error: error.message };
    count += data?.length ?? 0;
  }
  revalidatePath("/products/price-tags");
  return { ok: true, count, skipped: parsed.data.length - count };
}

/** Drop waiting tags that are no longer needed (the price was changed back, or the product is gone). */
export async function discardPriceTagsAction(input: string[]): Promise<Result> {
  const ctx = await requireRole("owner", "manager");
  const parsed = ids.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Pick at least one tag." };
  const sb = await createClient();
  const { data, error } = await sb
    .from("price_tag_queue")
    .delete()
    .in("id", parsed.data)
    .eq("tenant_id", ctx.tenantId)
    .is("printed_at", null)
    .select("id");
  if (error) return { ok: false, error: error.message };
  revalidatePath("/products/price-tags");
  return { ok: true, count: data?.length ?? 0, skipped: 0 };
}
