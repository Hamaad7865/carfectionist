import { createClient } from "@/lib/supabase/server";
import { rupeesToCents } from "@/lib/money";
import { jobMargin, type JobInvoice, type JobMargin, type JobMovement } from "@/lib/purchasing/job-margin";

/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * A job's true margin: its issued invoices (minus credit notes) against the cost recorded when its goods left
 * stock, estimating unrecorded lines from the latest cost a supplier bill set. Read through the signed-in
 * person's session; the card is only shown to roles that may see costs.
 */
export async function getJobMargin(jobId: string): Promise<JobMargin | null> {
  const sb = await createClient();
  const { data: docs, error } = await sb
    .from("documents")
    .select("id, doc_type, subtotal_excl, lines:document_lines(id, product_id, title, qty, line_total_excl, products(kind, is_stocked))")
    .eq("job_id", jobId)
    .in("doc_type", ["invoice", "credit_note"])
    .in("status", ["issued", "partly_paid", "paid"]);
  if (error) throw new Error(error.message);
  if (!docs?.length) return null;

  const invoices: JobInvoice[] = (docs as any[]).map((d) => ({
    id: d.id,
    kind: d.doc_type === "credit_note" ? "credit_note" : "invoice",
    subtotalCents: rupeesToCents(Number(d.subtotal_excl)),
    lines: (d.lines ?? []).map((l: any) => ({
      id: l.id,
      productId: l.product_id ?? null,
      title: l.title ?? "",
      qty: Number(l.qty),
      netCents: rupeesToCents(Number(l.line_total_excl)),
      isService: l.products?.kind === "service",
      isStocked: l.products?.is_stocked === true,
    })),
  }));
  const ids = invoices.map((i) => i.id);
  const [saleMoves, jobMoves] = await Promise.all([
    sb.from("stock_movements").select("product_id, qty, unit_cost, ref_id, ref_line_id").in("ref_type", ["invoice", "credit_note"]).in("ref_id", ids),
    sb.from("stock_movements").select("product_id, qty, unit_cost, ref_id, ref_line_id").eq("ref_type", "job_card").eq("ref_id", jobId),
  ]);
  if (saleMoves.error) throw new Error(saleMoves.error.message);
  if (jobMoves.error) throw new Error(jobMoves.error.message);
  const movements: JobMovement[] = [...(saleMoves.data ?? []), ...(jobMoves.data ?? [])].map((m: any) => ({
    productId: m.product_id,
    qty: Number(m.qty),
    unitCost: Number(m.unit_cost ?? 0),
    refId: m.ref_id,
    refLineId: m.ref_line_id ?? null,
  }));

  // latest cost a CONFIRMED supplier bill set for each product on these invoices
  const productIds = [...new Set(invoices.flatMap((i) => i.lines.map((l) => l.productId)).filter((p): p is string => !!p))];
  const latestBillCost: Record<string, number> = {};
  if (productIds.length) {
    const { data: hist } = await sb
      .from("product_cost_history")
      .select("product_id, new_cost, changed_at")
      .eq("source_type", "supplier_invoice")
      .in("product_id", productIds)
      .order("changed_at", { ascending: false })
      .limit(500);
    for (const h of (hist ?? []) as any[]) if (!(h.product_id in latestBillCost)) latestBillCost[h.product_id] = Number(h.new_cost);
  }
  return jobMargin(invoices, movements, latestBillCost);
}
