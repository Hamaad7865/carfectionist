import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/paginate";
import { rupeesToCents } from "@/lib/money";
import { muToday } from "@/lib/mu-date";
import {
  cheaperElsewhere,
  onTimeDelivery,
  priceDrift,
  priceIncreaseAlerts,
  spendByMonth,
  type CheaperOption,
  type CostEvent,
  type LatestCost,
  type MonthSpend,
  type OnTime,
  type PriceAlert,
  type PriceDrift,
} from "@/lib/purchasing/supplier-profile";

/* eslint-disable @typescript-eslint/no-explicit-any */

export interface SupplierProfile {
  supplier: { id: string; name: string; email: string | null; phone: string | null; vatNumber: string | null; address: string | null };
  spend: MonthSpend[];
  spend12MonthsCents: number;
  billCount: number;
  owedCents: number;
  drift: PriceDrift[];
  alerts: PriceAlert[];
  onTime: OnTime;
  cheaper: CheaperOption[];
  openOrders: number;
}

export async function getSupplierProfile(supplierId: string): Promise<SupplierProfile | null> {
  const sb = await createClient();
  const { data: supplier, error } = await sb.from("suppliers").select("id, name, email, phone, vat_number, address").eq("id", supplierId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!supplier) return null;
  const today = muToday();

  const [bills, history, orders] = await Promise.all([
    fetchAllRows<any>(() => sb.from("expenses").select("id, amount, vat_amount, status, expense_date").eq("supplier_id", supplierId)),
    fetchAllRows<any>(() => sb.from("product_cost_history").select("id, product_id, old_cost, new_cost, changed_at, products(name)").eq("supplier_id", supplierId)),
    fetchAllRows<any>(() => sb.from("purchase_orders").select("id, status, expected_date, received_at").eq("supplier_id", supplierId)),

  ]);

  const billRows = bills.map((b) => ({ date: b.expense_date as string, totalCents: rupeesToCents(Number(b.amount)) + rupeesToCents(Number(b.vat_amount)), due: b.status === "due" }));
  const spend = spendByMonth(billRows, today.slice(0, 7), 12);

  const events: CostEvent[] = history.map((h) => ({
    productId: h.product_id,
    productName: h.products?.name ?? "Product",
    supplierId,
    oldCost: Number(h.old_cost),
    newCost: Number(h.new_cost),
    at: String(h.changed_at),
  }));
  const since = new Date(Date.parse(`${today}T00:00:00Z`) - 90 * 86_400_000).toISOString();

  // the same products from other suppliers: each one's latest recorded cost
  const productIds = [...new Set(events.map((e) => e.productId))];
  const others: LatestCost[] = [];
  // small batches, paged: a busy product can have many history rows and a silent 1000-row cut would hide
  // another supplier's latest cost
  for (let i = 0; i < productIds.length; i += 20) {
    const rows = await fetchAllRows<any>(() =>
      sb
        .from("product_cost_history")
        .select("id, product_id, new_cost, changed_at, supplier_id, products(name), suppliers(name)")
        .in("product_id", productIds.slice(i, i + 20))
        .not("supplier_id", "is", null),
    );
    for (const r of rows) {
      others.push({ productId: r.product_id, productName: r.products?.name ?? "Product", supplierId: r.supplier_id, supplierName: r.suppliers?.name ?? "Supplier", cost: Number(r.new_cost), at: String(r.changed_at) });
    }
  }

  return {
    supplier: { id: supplier.id, name: supplier.name, email: supplier.email ?? null, phone: supplier.phone ?? null, vatNumber: supplier.vat_number ?? null, address: supplier.address ?? null },
    spend,
    spend12MonthsCents: spend.reduce((s, m) => s + m.cents, 0),
    billCount: bills.length,
    owedCents: billRows.filter((b) => b.due).reduce((s, b) => s + b.totalCents, 0),
    drift: priceDrift(events),
    alerts: priceIncreaseAlerts(events, since),
    // received_at is overwritten by every receipt, so only a FULLY received order has a real "delivered" date
    onTime: onTimeDelivery(orders.filter((o) => o.status === "received").map((o) => ({ expected: o.expected_date ?? null, receivedAt: o.received_at ?? null }))),
    cheaper: cheaperElsewhere(supplierId, others, `${today}T00:00:00Z`),
    openOrders: orders.filter((o) => ["ordered", "partially_received"].includes(o.status)).length,
  };
}
