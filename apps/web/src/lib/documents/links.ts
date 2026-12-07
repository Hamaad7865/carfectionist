// Which documents belong to the same visit. A two-company shop (tyre centre) splits one sale into a
// quote per company, then an invoice per company; nothing on the list said they were the same sale.
// The links are derived from columns that already exist — no table of their own:
//   · a company pair shares `checkout_group_id` (same doc type),
//   · an invoice made from a quote points at it with `source_document_id`,
//   · a credit note points at the invoice it reverses with `source_document_id`.
// `source_document_id` on an invoice that points at another invoice is a DUPLICATE, not a link.

export interface LinkableDoc {
  id: string;
  number: string | null;
  docType: string;
  status: string;
  checkoutGroupId: string | null;
  sourceDocumentId: string | null;
  legalEntityId: string | null;
}

export interface LinkedDoc {
  id: string;
  number: string | null;
  docType: string;
  status: string;
  /** The issuing company's place in the shop's sort order — its colour. */
  companyIndex: number;
  companyName: string | null;
}

/** Whether `source_document_id` of `doc` is a real link to `source` (quote → invoice, invoice → credit note). */
export function isSourceLink(doc: Pick<LinkableDoc, "docType">, source: Pick<LinkableDoc, "docType">): boolean {
  return (
    (doc.docType === "invoice" && source.docType === "quote") ||
    (doc.docType === "credit_note" && source.docType === "invoice")
  );
}

const TYPE_ORDER: Record<string, number> = { quote: 0, invoice: 1, credit_note: 2 };

export interface ShopCompany {
  id: string;
  name: string;
}

/** Voided documents are out of the sale; everything chained to a document is in it. */
function deriveSales(docs: LinkableDoc[], companies: ShopCompany[]): LinkedDoc[][] {
  const live = docs.filter((d) => d.status !== "void");
  const byId = new Map(live.map((d) => [d.id, d]));

  const parent = new Map<string, string>(live.map((d) => [d.id, d.id]));
  const find = (id: string): string => {
    let root = id;
    while (parent.get(root) !== root) root = parent.get(root)!;
    for (let cur = id; cur !== root; ) {
      const next = parent.get(cur)!;
      parent.set(cur, root);
      cur = next;
    }
    return root;
  };
  const union = (a: string, b: string) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(ra, rb);
  };

  const groupFirst = new Map<string, string>();
  for (const d of live) {
    if (d.checkoutGroupId) {
      const key = `${d.docType}:${d.checkoutGroupId}`;
      const first = groupFirst.get(key);
      if (first) union(first, d.id);
      else groupFirst.set(key, d.id);
    }
    const src = d.sourceDocumentId ? byId.get(d.sourceDocumentId) : undefined;
    if (src && isSourceLink(d, src)) union(d.id, src.id);
  }

  const members = new Map<string, LinkableDoc[]>();
  for (const d of live) {
    const root = find(d.id);
    const list = members.get(root);
    if (list) list.push(d);
    else members.set(root, [d]);
  }

  const indexOf = (d: LinkableDoc) => {
    const at = d.legalEntityId ? companies.findIndex((c) => c.id === d.legalEntityId) : -1;
    return Math.max(0, at);
  };
  const order = (a: LinkableDoc, b: LinkableDoc) =>
    (TYPE_ORDER[a.docType] ?? 9) - (TYPE_ORDER[b.docType] ?? 9) ||
    indexOf(a) - indexOf(b) ||
    (a.number ?? "").localeCompare(b.number ?? "") ||
    a.id.localeCompare(b.id);

  const sales: LinkedDoc[][] = [];
  for (const group of members.values()) {
    if (group.length < 2) continue;
    sales.push(
      [...group].sort(order).map((o) => ({
        id: o.id,
        number: o.number,
        docType: o.docType,
        status: o.status,
        companyIndex: indexOf(o),
        companyName: companies[indexOf(o)]?.name ?? null,
      })),
    );
  }
  return sales;
}

/** For every document that shares a sale with others, those others. */
export function deriveLinks(docs: LinkableDoc[], companies: ShopCompany[]): Map<string, LinkedDoc[]> {
  const out = new Map<string, LinkedDoc[]>();
  for (const sale of deriveSales(docs, companies)) {
    for (const d of sale) out.set(d.id, sale.filter((o) => o.id !== d.id));
  }
  return out;
}

/** The whole sale `id` belongs to, itself included, quotes then invoices then credit notes — or []. */
export function saleOf(docs: LinkableDoc[], companies: ShopCompany[], id: string): LinkedDoc[] {
  return deriveSales(docs, companies).find((sale) => sale.some((d) => d.id === id)) ?? [];
}

/** What a linked document is to this one, for a tooltip or a section heading. */
export function relationLabel(selfType: string, otherType: string): string {
  if (selfType === otherType) return otherType === "quote" ? "Paired quote" : otherType === "invoice" ? "Paired bill" : "Paired credit note";
  if (otherType === "quote") return "From quote";
  if (otherType === "invoice") return selfType === "quote" ? "Billed as" : "Credits";
  return "Credited by";
}
