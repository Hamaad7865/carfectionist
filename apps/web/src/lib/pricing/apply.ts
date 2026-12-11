import "server-only";

import { logAudit } from "@/lib/supabase/audit";
import { createClient } from "@/lib/supabase/server";
import { shelfFromStored, storedPrice } from "./suggest";

type Sb = Awaited<ReturnType<typeof createClient>>;

export interface PriceChange {
  productId: string;
  /** The new VAT-exclusive selling price in rupees. */
  newPriceExVat: number;
  /** For a product that stores a VAT-inclusive (shelf) price: the exact shelf price to store, in rupees. */
  newStored?: number;
}

export interface AppliedPrices {
  applied: number;
  queued: number;
  skipped: { productId: string; reason: string }[];
}

/**
 * Write the chosen selling prices, queue a price tag for each, and leave an audit trail. Called by the
 * confirm action AFTER the bill is recorded, so a price problem never blocks a bill. Each product is its
 * own small write: one failing is reported and the others still go through.
 */
export async function applyPriceChanges(
  sb: Sb,
  args: { tenantId: string; actorId: string | null; sourceId: string; changes: PriceChange[] },
): Promise<AppliedPrices> {
  const out: AppliedPrices = { applied: 0, queued: 0, skipped: [] };
  if (!args.changes.length) return out;

  const [{ data: products, error }, { data: shop }] = await Promise.all([
    sb.from("products").select("id, name, selling_price, vat_rate, price_includes_vat").eq("tenant_id", args.tenantId).in("id", args.changes.map((c) => c.productId)),
    sb.from("business_settings").select("vat_rate, prices_vat_exclusive").maybeSingle(),
  ]);
  if (error) throw new Error(error.message);
  const defaultVat = Number(shop?.vat_rate ?? 15);
  const shopQuotesInclusive = shop?.prices_vat_exclusive === false;
  const byId = new Map((products ?? []).map((p) => [p.id as string, p]));

  for (const change of args.changes) {
    const p = byId.get(change.productId);
    if (!p) {
      out.skipped.push({ productId: change.productId, reason: "Product not found in this shop." });
      continue;
    }
    if (!(change.newPriceExVat > 0)) {
      out.skipped.push({ productId: change.productId, reason: "The new price must be above zero." });
      continue;
    }
    const vat = p.vat_rate == null ? defaultVat : Number(p.vat_rate);
    const includes = p.price_includes_vat === true;
    const oldStored = Number(p.selling_price);
    const newStored = includes && change.newStored && change.newStored > 0 ? Math.round(change.newStored * 100) / 100 : storedPrice(change.newPriceExVat, includes, vat);
    const { data: updated, error: updateError } = await sb
      .from("products")
      .update({ selling_price: newStored })
      .eq("id", p.id)
      .eq("tenant_id", args.tenantId)
      .select("id");
    if (updateError || !updated?.length) {
      out.skipped.push({ productId: change.productId, reason: updateError?.message ?? "The product could not be updated." });
      continue;
    }
    out.applied += 1;

    const oldShelf = shelfFromStored(oldStored, includes, shopQuotesInclusive, vat);
    const newShelf = shelfFromStored(newStored, includes, shopQuotesInclusive, vat);
    // one WAITING tag per product: a later change updates it and keeps the first "was" price
    const { data: waiting } = await sb
      .from("price_tag_queue")
      .select("id")
      .eq("tenant_id", args.tenantId)
      .eq("product_id", p.id)
      .is("printed_at", null)
      .maybeSingle();
    const refresh = (id: string) => sb.from("price_tag_queue").update({ new_price: newShelf, source_id: args.sourceId, queued_at: new Date().toISOString() }).eq("id", id);
    let queueError = waiting
      ? (await refresh(waiting.id as string)).error
      : (await sb.from("price_tag_queue").insert({ tenant_id: args.tenantId, product_id: p.id, old_price: oldShelf, new_price: newShelf, source_type: "supplier_invoice", source_id: args.sourceId, queued_by: args.actorId })).error;
    if (queueError && !waiting) {
      // two bills raced to queue the same product: the other one made the waiting row, update it
      const { data: winner } = await sb.from("price_tag_queue").select("id").eq("tenant_id", args.tenantId).eq("product_id", p.id).is("printed_at", null).maybeSingle();
      if (winner) queueError = (await refresh(winner.id as string)).error;
    }
    if (!queueError) out.queued += 1;
    else out.skipped.push({ productId: change.productId, reason: `Price saved, but the price tag could not be queued: ${queueError.message}` });

    await logAudit(sb, {
      tenantId: args.tenantId,
      actorId: args.actorId,
      eventType: "product.price_changed",
      refType: "product",
      refId: p.id,
      payload: { product: p.name, old_stored: oldStored, new_stored: newStored, source: "supplier_invoice", source_id: args.sourceId },
      deviceId: "back-office",
    });
  }
  return out;
}
