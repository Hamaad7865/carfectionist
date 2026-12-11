import "server-only";

import { logAudit } from "@/lib/supabase/audit";
import { createClient } from "@/lib/supabase/server";
import * as rpc from "@/lib/supabase/rpc";
import { returnMarker } from "./stock-markers";

type Sb = Awaited<ReturnType<typeof createClient>>;

export interface StockOutcome {
  ok: boolean;
  /** One plain sentence for the person. */
  message: string;
}

interface BillLine {
  product_id: string | null;
  qty: number | string;
  unit_cost: number | string;
  products: { is_stocked: boolean | null; name: string } | null;
}

/** Stocked product lines of a bill, one entry per product (quantities added, cost averaged by quantity). */
function stockedLines(lines: BillLine[]): { productId: string; name: string; qty: number; unitCost: number }[] {
  const by = new Map<string, { name: string; qty: number; value: number }>();
  for (const l of lines) {
    if (!l.product_id || !l.products?.is_stocked) continue;
    const qty = Number(l.qty);
    if (!(qty > 0)) continue;
    const cur = by.get(l.product_id) ?? { name: l.products.name, qty: 0, value: 0 };
    cur.qty += qty;
    cur.value += qty * Number(l.unit_cost);
    by.set(l.product_id, cur);
  }
  return [...by.entries()].map(([productId, v]) => ({ productId, name: v.name, qty: Math.round(v.qty * 1000) / 1000, unitCost: Math.round((v.value / v.qty) * 10_000) / 10_000 }));
}

async function loadBill(sb: Sb, tenantId: string, invoiceId: string) {
  const { data, error } = await sb
    .from("supplier_invoices")
    .select("id, status, document_type, supplier_id, invoice_number, invoice_date, lines:supplier_invoice_lines(product_id, qty, unit_cost, products(is_stocked, name))")
    .eq("id", invoiceId)
    .eq("tenant_id", tenantId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data as unknown as {
    id: string; status: string; document_type: string | null; supplier_id: string | null; invoice_number: string | null; invoice_date: string | null; lines: BillLine[];
  } | null;
}

/**
 * Stock IN for a confirmed supplier invoice, through the existing purchase-order receive path (insert-only
 * stock movements, ref_type purchase_order). A "receipt" purchase order named after the bill is created with the
 * stocked lines and received at the chosen location. The order is tied to the bill (purchase_orders.supplier_invoice_id,
 * unique), so it is claimed once: pressing again, or a retry after a failure, RESUMES that order and receives only
 * what is still outstanding. Receiving also sets the catalogue cost of those products to the bill's (quantity-averaged)
 * cost, as every purchase-order receipt already does.
 */
export async function receiveBillStock(sb: Sb, args: { tenantId: string; actorId: string | null; invoiceId: string; locationId: string }): Promise<StockOutcome> {
  const bill = await loadBill(sb, args.tenantId, args.invoiceId);
  if (!bill || bill.status !== "confirmed") return { ok: false, message: "Confirm the bill first, then receive its stock." };
  if (bill.document_type === "credit_note") return { ok: false, message: "A credit note takes stock out; it does not receive any." };

  // A bill matched to a purchase order is received on THAT order (Purchase orders → Receive), never twice.
  const { data: matched } = await sb.from("supplier_invoices").select("purchase_order_id").eq("id", args.invoiceId).maybeSingle();
  if ((matched as { purchase_order_id?: string | null } | null)?.purchase_order_id) {
    return { ok: false, message: "This bill is matched to a purchase order. Receive the stock from Purchase orders, so it is not counted twice." };
  }

  const lines = stockedLines(bill.lines);
  if (!lines.length) return { ok: true, message: "No stocked product on this bill, so there is no stock to receive." };
  const { data: location } = await sb.from("stock_locations").select("id, name").eq("id", args.locationId).eq("tenant_id", args.tenantId).maybeSingle();
  if (!location) return { ok: false, message: "Choose where the stock goes." };

  // Claim: one receipt order per bill. The unique index makes a second create fail, and we resume the first.
  const existing = await sb.from("purchase_orders").select("id, status").eq("supplier_invoice_id", args.invoiceId).eq("tenant_id", args.tenantId).maybeSingle();
  if (existing.error) return { ok: false, message: "Receiving stock from a bill needs the latest database update, which has not been applied yet. Ask the owner to run it." };
  let poId = (existing.data?.id as string | undefined) ?? null;
  if (existing.data?.status === "received") return { ok: false, message: "This bill's stock was already received." };

  if (!poId) {
    const created = await sb
      .from("purchase_orders")
      .insert({
        tenant_id: args.tenantId,
        supplier_id: bill.supplier_id,
        status: "ordered",
        reference: `Bill ${bill.invoice_number ?? args.invoiceId.slice(0, 8)}`,
        order_date: bill.invoice_date,
        supplier_invoice_id: args.invoiceId,
      })
      .select("id")
      .single();
    if (created.error || !created.data) {
      // lost the race to another click: pick up the order it made
      const again = await sb.from("purchase_orders").select("id, status").eq("supplier_invoice_id", args.invoiceId).eq("tenant_id", args.tenantId).maybeSingle();
      if (!again.data) return { ok: false, message: `Could not start the stock receipt: ${created.error?.message ?? "unknown error"}` };
      if (again.data.status === "received") return { ok: false, message: "This bill's stock was already received." };
      poId = again.data.id as string;
    } else {
      poId = created.data.id as string;
      const made = await sb
        .from("purchase_order_lines")
        .insert(lines.map((l) => ({ tenant_id: args.tenantId, purchase_order_id: poId, product_id: l.productId, qty_ordered: l.qty, unit_cost: l.unitCost })));
      if (made.error) {
        await sb.from("purchase_orders").delete().eq("id", poId); // nothing was received: release the claim
        return { ok: false, message: `Could not start the stock receipt: ${made.error.message}` };
      }
    }
  }

  // receive only what is still outstanding on the receipt order (all of it the first time)
  const { data: poLines, error: lineError } = await sb.from("purchase_order_lines").select("id, qty_ordered, qty_received").eq("purchase_order_id", poId).eq("tenant_id", args.tenantId);
  if (lineError) return { ok: false, message: `Could not read the receipt order: ${lineError.message}` };
  const todo = (poLines ?? [])
    .map((l) => ({ line_id: l.id as string, qty: Math.round((Number(l.qty_ordered) - Number(l.qty_received)) * 1000) / 1000 }))
    .filter((l) => l.qty > 0);
  if (todo.length) {
    try {
      await rpc.receivePurchaseOrder(sb, poId, args.locationId, todo);
    } catch (error) {
      return { ok: false, message: `The bill is recorded, but the stock was not (fully) received: ${(error as Error).message}. Press "Receive" again to finish: it only receives what is still missing.` };
    }
  }
  await logAudit(sb, {
    tenantId: args.tenantId,
    actorId: args.actorId,
    eventType: "supplier_invoice.stock_received",
    refType: "supplier_invoice",
    refId: args.invoiceId,
    payload: { purchase_order_id: poId, location: location.name, lines: lines.map((l) => ({ product_id: l.productId, qty: l.qty })) },
    deviceId: "back-office",
  });
  const units = lines.reduce((s, l) => s + l.qty, 0);
  return { ok: true, message: `Received ${lines.length} ${lines.length === 1 ? "product" : "products"} (${units} units) into ${location.name}.` };
}

/**
 * Stock OUT for a confirmed supplier CREDIT NOTE (goods sent back): one insert-only reversing stock movement per
 * stocked product through the stock-adjustment path, which only the owner may use. Each movement carries a note that
 * names the credit note, and a product that already has one is skipped, so a retry after a partial failure only does
 * what is missing.
 */
export async function returnBillStock(sb: Sb, args: { tenantId: string; actorId: string | null; invoiceId: string; locationId: string }): Promise<StockOutcome> {
  const bill = await loadBill(sb, args.tenantId, args.invoiceId);
  if (!bill || bill.status !== "confirmed") return { ok: false, message: "Confirm the credit note first." };
  if (bill.document_type !== "credit_note") return { ok: false, message: "Only a credit note takes stock back out." };
  const lines = stockedLines(bill.lines);
  if (!lines.length) return { ok: true, message: "No stocked product on this credit note, so no stock was taken out." };
  const { data: location } = await sb.from("stock_locations").select("id, name").eq("id", args.locationId).eq("tenant_id", args.tenantId).maybeSingle();
  if (!location) return { ok: false, message: "Choose where the stock is taken from." };

  const note = returnMarker(bill.invoice_number, args.invoiceId);
  const { data: already } = await sb.from("stock_movements").select("product_id").eq("tenant_id", args.tenantId).eq("note", note);
  const doneBefore = new Set((already ?? []).map((m) => m.product_id as string));
  const todo = lines.filter((l) => !doneBefore.has(l.productId));
  if (!todo.length) return { ok: false, message: "This credit note's stock was already taken out." };

  const done: typeof lines = [];
  for (const l of todo) {
    try {
      await rpc.recordStockAdjustment(sb, l.productId, args.locationId, -l.qty, note);
      done.push(l);
    } catch (error) {
      const text = (error as Error).message;
      return {
        ok: false,
        message: `${done.length ? `${done.length} products were taken out, then it stopped. ` : ""}Stock was not fully taken out: ${/owner/i.test(text) ? "only the owner can take stock out" : text}. Press the button again to finish: products already taken out are skipped.`,
      };
    }
  }
  await logAudit(sb, {
    tenantId: args.tenantId,
    actorId: args.actorId,
    eventType: "supplier_invoice.stock_returned",
    refType: "supplier_invoice",
    refId: args.invoiceId,
    payload: { location: location.name, lines: done.map((l) => ({ product_id: l.productId, qty: -l.qty })) },
    deviceId: "back-office",
  });
  return { ok: true, message: `Took ${done.length} ${done.length === 1 ? "product" : "products"} out of ${location.name}.` };
}
