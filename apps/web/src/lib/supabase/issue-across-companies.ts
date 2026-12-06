import type { SupabaseClient } from "@supabase/supabase-js";
import * as rpc from "@/lib/supabase/rpc";
import { discountsForIssue, keepsQuoteTogether, readCompanyDiscounts } from "@/lib/documents/company-split";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Client = SupabaseClient<any>;

/** How many issuing companies this shop runs (RLS: the caller's own shop). */
export async function activeCompanyCount(sb: Client): Promise<number> {
  const { count, error } = await sb.from("legal_entities").select("id", { count: "exact", head: true }).eq("is_active", true);
  if (error) throw new Error(error.message);
  return count ?? 0;
}

export interface IssueOptions {
  stockLocationId?: string | null;
  idempotencyKey?: string | null;
  /** The till that rang it. A quote passes none on purpose (a stale till must not refuse a quote). */
  sessionId?: string | null;
}

/**
 * THE way server code issues a draft — quote or invoice, web or tablet (the tablet reaches it
 * through /api/documents/[id]/send, which issues a draft quotation on the way out).
 *
 *  - A one-company shop (Carfectionist): issue_document, exactly as before.
 *  - A two-company shop (tyre centre): issue_checkout. A draft whose lines are sold by both
 *    companies becomes ONE DOCUMENT PER COMPANY, each numbered in its own company's series; the
 *    first company's keeps this draft's id. A draft for one company is issue_document under the
 *    same key. Each company's discount (stored on the draft, see company-split.ts) goes with it.
 *
 * Returns every document issued, in company order. [0] is always this draft's own id.
 */
export async function issueAcrossCompanies(sb: Client, documentId: string, o: IssueOptions = {}): Promise<rpc.CheckoutDocumentRow[]> {
  const stock = o.stockLocationId ?? null;
  const key = o.idempotencyKey ?? null;
  const session = o.sessionId ?? null;

  if ((await activeCompanyCount(sb)) <= 1) {
    const row = await rpc.issueDocument(sb as any, documentId, stock, key, session);
    return [{ ...row, legal_entity_id: (row as any).legal_entity_id ?? null, checkout_group_id: (row as any).checkout_group_id ?? null }];
  }

  const { data: doc, error: docError } = await sb
    .from("documents")
    .select("status, doc_type, template_overrides, checkout_group_id, discount_kind, discount_value")
    .eq("id", documentId)
    .maybeSingle();
  if (docError) throw new Error(docError.message);
  const combinedQuote =
    (doc as any)?.doc_type === "quote" && keepsQuoteTogether((doc as any)?.template_overrides);
  if (combinedQuote && Object.keys(readCompanyDiscounts((doc as any)?.template_overrides)).length > 0) {
    throw new Error("A single quote covering both companies can't carry per-company discounts.");
  }

  if (combinedQuote) {
    const row = await rpc.issueDocument(sb as any, documentId, stock, key, session);
    return [{ ...row, legal_entity_id: (row as any).legal_entity_id ?? null, checkout_group_id: (row as any).checkout_group_id ?? null }];
  }

  // Each company still on the draft takes its own stored discount (discountsForIssue says when);
  // an entry for a company whose lines have since gone is ignored.
  let discounts: rpc.CheckoutDiscount[] | null = null;
  // Already split and issued — by a send whose delivery then failed, or on another device. Only
  // a draft can be split, so issue_checkout would refuse ("only a draft can be split by company
  // (this one is issued)"): hand back what was issued instead, as a replay would.
  if (doc && (doc as any).status !== "draft" && (doc as any).checkout_group_id) {
    return issuedGroup(sb, (doc as any).checkout_group_id as string, (doc as any).doc_type as string);
  }
  if ((doc as any)?.status === "draft") {
    const stored = readCompanyDiscounts((doc as any)?.template_overrides);
    if (Object.keys(stored).length > 0) {
      const plan = await rpc.checkoutDocumentIds(sb as any, documentId);
      const own = (doc as any).discount_kind != null && Number((doc as any).discount_value ?? 0) > 0;
      const list = discountsForIssue(stored, plan.map((p) => p.legal_entity_id), own);
      discounts = list.length > 0 ? list : null;
    }
  }
  return rpc.issueCheckout(sb as any, documentId, stock, key, session, discounts);
}

const ISSUED_COLS =
  "id, doc_type, status, number, subtotal_excl, vat_total, total_incl, amount_paid, revision, customer_id, source_document_id, issued_at, legal_entity_id, checkout_group_id";

/** Every live document of an already-issued split, in company order (sort_order, then id) — the
 *  order issue_checkout returns them in, so [0] is the group's first (the draft's own id). */
async function issuedGroup(sb: Client, groupId: string, docType: string): Promise<rpc.CheckoutDocumentRow[]> {
  const [{ data: docs }, { data: ents }] = await Promise.all([
    sb.from("documents").select(ISSUED_COLS).eq("checkout_group_id", groupId).eq("doc_type", docType).neq("status", "void"),
    sb.from("legal_entities").select("id, sort_order"),
  ]);
  const rank = new Map(((ents ?? []) as any[]).map((e) => [e.id as string, Number(e.sort_order)]));
  const rows = [...((docs ?? []) as rpc.CheckoutDocumentRow[])];
  const key = (r: rpc.CheckoutDocumentRow) => r.legal_entity_id ?? "";
  rows.sort((a, b) =>
    (rank.get(key(a)) ?? Infinity) - (rank.get(key(b)) ?? Infinity) || (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
  return rows;
}
/* eslint-enable @typescript-eslint/no-explicit-any */
