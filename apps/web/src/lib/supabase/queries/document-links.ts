import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { deriveLinks, saleOf, type LinkableDoc, type LinkedDoc, type ShopCompany } from "@/lib/documents/links";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Client = SupabaseClient<any>;
type Row = any;

/** The columns the link derivation reads — select these wherever documents seed a link lookup. */
export const LINK_COLUMNS = "id, number, doc_type, status, checkout_group_id, source_document_id, legal_entity_id";

export interface ShopCompanies {
  /** Every company in the shop's sort order — the same order that colours `CheckoutBillsPanel`. */
  list: ShopCompany[];
  defaultId: string | null;
  /** More than one active company: the only shops whose sales split into linked documents. */
  multi: boolean;
}

export async function loadCompanies(sb: Client): Promise<ShopCompanies> {
  const { data } = await sb
    .from("legal_entities")
    .select("id, legal_name, trading_name, is_default, is_active, sort_order")
    .order("sort_order")
    .order("id");
  const rows = (data ?? []) as Row[];
  return {
    list: rows.map((r) => ({ id: r.id as string, name: (r.trading_name || r.legal_name || "") as string })),
    defaultId: (rows.find((r) => r.is_default)?.id as string | undefined) ?? null,
    multi: rows.filter((r) => r.is_active).length > 1,
  };
}

export function toLinkable(r: Row, companies: ShopCompanies): LinkableDoc {
  return {
    id: r.id,
    number: r.number ?? null,
    docType: r.doc_type,
    status: r.status,
    checkoutGroupId: r.checkout_group_id ?? null,
    sourceDocumentId: r.source_document_id ?? null,
    legalEntityId: r.legal_entity_id ?? companies.defaultId,
  };
}

// A UUID list rides in the URL; keep each request comfortably short.
const CHUNK = 100;
const MAX_ROUNDS = 4;

const chunks = <T>(xs: T[]): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += CHUNK) out.push(xs.slice(i, i + CHUNK));
  return out;
};

/**
 * Every document chained to the seeds (quote pair, the invoices made from it, credit notes). Walks
 * the links outward — a credit note needs its invoice, which needs its pair, which needs its
 * quote — until nothing new turns up. A shop with one company has no split sales: no reads at all.
 */
async function loadPool(sb: Client, seeds: Row[], companies: ShopCompanies): Promise<LinkableDoc[]> {
  if (!companies.multi || seeds.length === 0) return [];

  const pool = new Map<string, Row>(seeds.map((r) => [r.id as string, r]));
  const askedGroups = new Set<string>();
  const askedAsSource = new Set<string>();
  const askedAsParent = new Set<string>();

  for (let round = 0; round < MAX_ROUNDS; round++) {
    const groups: string[] = [];
    const parents: string[] = [];
    const children: string[] = [];
    for (const r of pool.values()) {
      const g = r.checkout_group_id as string | null;
      if (g && !askedGroups.has(g)) {
        askedGroups.add(g);
        groups.push(g);
      }
      const s = r.source_document_id as string | null;
      if (s && !pool.has(s) && !askedAsSource.has(s)) {
        askedAsSource.add(s);
        parents.push(s);
      }
      if (!askedAsParent.has(r.id)) {
        askedAsParent.add(r.id);
        children.push(r.id);
      }
    }
    if (groups.length + parents.length + children.length === 0) break;

    const base = () => sb.from("documents").select(LINK_COLUMNS).neq("status", "void");
    const reads = [
      ...chunks(groups).map((c) => base().in("checkout_group_id", c)),
      ...chunks(parents).map((c) => base().in("id", c)),
      ...chunks(children).map((c) => base().in("source_document_id", c)),
    ];
    const results = await Promise.all(reads);

    let grew = false;
    for (const res of results) {
      if (res.error) throw new Error(res.error.message);
      for (const r of (res.data ?? []) as Row[]) {
        if (!pool.has(r.id)) {
          pool.set(r.id, r);
          grew = true;
        }
      }
    }
    if (!grew) break;
  }

  return [...pool.values()].map((r) => toLinkable(r, companies));
}

/** For each seed document, the other documents of its sale. RLS-scoped; unlinked documents are absent. */
export async function loadDocumentLinks(sb: Client, seeds: Row[], companies: ShopCompanies): Promise<Map<string, LinkedDoc[]>> {
  return deriveLinks(await loadPool(sb, seeds, companies), companies.list);
}

/** The whole sale one document belongs to, itself included — [] when it stands alone. */
export async function loadSale(sb: Client, documentId: string): Promise<LinkedDoc[]> {
  // Asked together: they do not depend on each other, and each is a round trip.
  const [companies, { data }] = await Promise.all([
    loadCompanies(sb),
    sb.from("documents").select(LINK_COLUMNS).eq("id", documentId).maybeSingle(),
  ]);
  if (!companies.multi || !data) return [];
  return saleOf(await loadPool(sb, [data], companies), companies.list, documentId);
}

export async function getSale(documentId: string): Promise<LinkedDoc[]> {
  return loadSale(await createClient(), documentId);
}
