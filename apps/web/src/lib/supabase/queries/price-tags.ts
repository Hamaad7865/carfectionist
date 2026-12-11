import { createClient } from "@/lib/supabase/server";
import { shelfFromStored } from "@/lib/pricing/suggest";

export interface PriceTagRow {
  id: string;
  productId: string;
  name: string;
  sku: string | null;
  barcode: string | null;
  oldPrice: number | null;
  /** The shelf price TODAY (read from the product now, so a later price change is what prints). */
  newPrice: number;
  /** The price the tag was queued with: "mark as printed" only applies when this is still what is queued. */
  queuedPrice: number;
  queuedAt: string;
}

/** Tags waiting to be printed, newest first. Prices are the shelf price the customer sees. */
export async function getWaitingPriceTags(): Promise<PriceTagRow[]> {
  const sb = await createClient();
  const [{ data, error }, { data: shop }] = await Promise.all([
    sb
      .from("price_tag_queue")
      .select("id, product_id, old_price, new_price, queued_at, products(name, sku, barcode, selling_price, vat_rate, price_includes_vat)")
      .is("printed_at", null)
      .order("queued_at", { ascending: false })
      .limit(500),
    sb.from("business_settings").select("vat_rate, prices_vat_exclusive").maybeSingle(),
  ]);
  if (error) throw new Error(error.message);
  const defaultVat = Number(shop?.vat_rate ?? 15);
  const quotesInclusive = shop?.prices_vat_exclusive === false;
  /* eslint-disable-next-line @typescript-eslint/no-explicit-any */
  return ((data ?? []) as any[]).map((r) => {
    const p = r.products;
    const vat = p?.vat_rate == null ? defaultVat : Number(p.vat_rate);
    const now = p ? shelfFromStored(Number(p.selling_price), p.price_includes_vat === true, quotesInclusive, vat) : Number(r.new_price);
    return {
      id: r.id,
      productId: r.product_id,
      name: p?.name ?? "Product",
      sku: p?.sku ?? null,
      barcode: p?.barcode ?? null,
      oldPrice: r.old_price == null ? null : Number(r.old_price),
      newPrice: now,
      queuedPrice: Number(r.new_price),
      queuedAt: r.queued_at,
    };
  });
}
