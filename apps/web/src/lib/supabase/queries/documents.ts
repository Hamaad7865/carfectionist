import { createClient } from "@/lib/supabase/server";
import { fetchAllRows, fetchAllResult } from "@/lib/supabase/paginate";
import { methodLabelFor } from "@/lib/method-label";
import type { LinkedDoc } from "@/lib/documents/links";
import { LINK_COLUMNS, loadCompanies, loadDocumentLinks } from "@/lib/supabase/queries/document-links";

// Mauritius is UTC+4 (no DST). Build day bounds so timestamptz filters don't
// misassign transactions recorded near local midnight.
const MU = "+04:00";
const dayStart = (d: string) => `${d}T00:00:00${MU}`;
const dayEnd = (d: string) => `${d}T23:59:59.999${MU}`;

export interface DocFilters {
  type?: string;
  status?: string;
  from?: string;
  to?: string;
  customer?: string;
  /** "archived" shows only the tidied-away paperwork; anything else = the working list. */
  view?: string;
}

export interface DocListRow {
  id: string;
  doc_type: string;
  status: string;
  number: string | null;
  issue_date: string | null;
  created_at: string;
  total_incl: string;
  amount_paid: string;
  customerName: string | null;
  methodLabel: string;
  hasDiscount: boolean;
  comment: string | null;
  voidReason: string | null;
  /** Why this row is in the archive — shown as a chip in the archived view. */
  archivedReason: string | null;
  /** The human sentence behind it (the cancel reason), when there is one. */
  archivedNote: string | null;
  /** The other documents of the same sale — a two-company shop's quote pair, its invoices, credit notes. */
  links?: LinkedDoc[];
}

export interface DocList {
  rows: DocListRow[]; // display slice (capped)
  count: number; // total matching, uncapped
  totalCents: number; // grand total over ALL matching, uncapped
}

/** Documents list (quotes + invoices + credit notes), RLS-scoped, filtered. The
 *  displayed rows are capped, but count + totalCents are computed uncapped so the
 *  footer figures are correct beyond the display cap. */
export async function listDocuments(f: DocFilters): Promise<DocList> {
  const sb = await createClient();
  const hasCustomer = !!f.customer?.trim();
  const rel = hasCustomer ? "customers!inner(name)" : "customers(name)";
  const archivedView = f.view === "archived";

  // The three archive sets are independent reads, so they go out together —
  // sequential awaits here cost three network round-trips on every list view
  // for no reason (each hop is ~100ms+ to the hosted DB).
  const [{ data: cnRows }, { data: jobRows }, { data: revRows }] = await Promise.all([
    // An invoice reversed by a LIVE credit note is finished business. Resolved
    // here because PostgREST can't express "id in (subquery)"; it's one small
    // column and credit notes are rare.
    sb
      .from("documents")
      .select("source_document_id")
      .eq("doc_type", "credit_note")
      .neq("status", "void")
      .not("source_document_id", "is", null),
    // A quote whose car never got worked on is dead too. cancel_job resolves the
    // BILL (void / credit note) but leaves the quote sitting there "Accepted",
    // which is how a cancelled job kept a live-looking row in the working list.
    // A quote counts as dead only when every job it produced was cancelled — one
    // re-booked after a cancellation is live business again.
    fetchAllResult(() => sb.from("jobs").select("id, status, source_quote_id, cancel_reason")),
    // A quote that has been REVISED is last week's price. The revision carries the
    // work now, so the original drops out of the working list the moment that
    // revision stops being a draft — and comes back on its own if the revision is
    // voided, because this is derived, not stamped.
    //
    // revision_of, never source_document_id: duplicate_document writes that column
    // for a plain copy, and a copy retires nothing.
    sb
      .from("documents")
      .select("number, revision_of")
      .eq("doc_type", "quote")
      .not("revision_of", "is", null)
      .not("status", "in", "(draft,void)"),
  ]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const creditedSet = new Set(((cnRows ?? []) as any[]).map((r) => r.source_document_id as string));

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const jobs = (jobRows ?? []) as any[];
  const cancelledJobIds = jobs.filter((j) => j.status === "cancelled").map((j) => j.id as string);
  const liveQuoteIds = new Set(
    jobs.filter((j) => j.status !== "cancelled" && j.source_quote_id).map((j) => j.source_quote_id as string),
  );
  // Two ways a quote reaches its job: the job points back (source_quote_id), or
  // the quote points forward (documents.job_id). Honour both.
  const { data: byJobId } = cancelledJobIds.length
    ? await sb.from("documents").select("id, job_id").eq("doc_type", "quote").in("job_id", cancelledJobIds)
    : { data: [] };
  const deadQuoteSet = new Set(
    [
      ...jobs.filter((j) => j.status === "cancelled" && j.source_quote_id).map((j) => j.source_quote_id as string),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ...((byJobId ?? []) as any[]).map((d) => d.id as string),
    ].filter((id) => !liveQuoteIds.has(id)),
  );

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const supersededBy = new Map<string, string | null>(((revRows ?? []) as any[]).map((r) => [r.revision_of as string, (r.number as string) ?? null]));

  // WHY the car was dropped — straight off jobs.cancel_reason now that a
  // cancellation records itself on the job (it used to live only in the audit
  // event, which is why the quote could never explain itself).
  const noteByQuote = new Map<string, string>();
  if (archivedView) {
    const reasonByJob = new Map<string, string>();
    for (const j of jobs) {
      const r = typeof j.cancel_reason === "string" ? j.cancel_reason.trim() : "";
      if (r) reasonByJob.set(j.id as string, r);
    }
    for (const j of jobs) {
      if (j.status !== "cancelled" || !j.source_quote_id) continue;
      const r = reasonByJob.get(j.id as string);
      if (r) noteByQuote.set(j.source_quote_id as string, r);
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    for (const d of ((byJobId ?? []) as any[])) {
      const r = reasonByJob.get(d.job_id as string);
      if (r) noteByQuote.set(d.id as string, r);
    }
  }

  // All three sets end up as one "id in (…)" filter; kept apart for the reason chip.
  const archivedIds = [...new Set([...creditedSet, ...deadQuoteSet, ...supersededBy.keys()])];

  // A document is archived when it is dead paperwork — void, the credit note
  // that killed a bill, the invoice that credit note reversed, a quote the
  // customer declined, that expired, or that a revision has replaced — or when a
  // human filed it away. Derived rather than stamped, so a status change tidies
  // itself with no backfill.
  const DEAD_QUOTE = "and(doc_type.eq.quote,status.in.(declined,expired))";
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const applyScope = (q: any) => {
    if (archivedView) {
      const ors = ["archived_at.not.is.null", "status.eq.void", "doc_type.eq.credit_note", DEAD_QUOTE];
      if (archivedIds.length) ors.push(`id.in.(${archivedIds.join(",")})`);
      return q.or(ors.join(","));
    }
    q = q
      .is("archived_at", null)
      .neq("status", "void")
      .neq("doc_type", "credit_note")
      .or("doc_type.neq.quote,status.not.in.(declined,expired)");
    if (archivedIds.length) q = q.not("id", "in", `(${archivedIds.join(",")})`);
    return q;
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const applyFilters = (q: any) => {
    q = applyScope(q);
    if (f.type) q = q.eq("doc_type", f.type);
    if (f.status) q = q.eq("status", f.status);
    if (f.from) q = q.gte("created_at", dayStart(f.from));
    if (f.to) q = q.lte("created_at", dayEnd(f.to));
    if (hasCustomer) q = q.ilike("customers.name", `%${f.customer!.trim()}%`);
    return q;
  };

  const listQ = applyFilters(
    sb
      .from("documents")
      .select(`${LINK_COLUMNS}, issue_date, created_at, total_incl, amount_paid, discount_kind, discount_value, comment, void_reason, archived_at, payments(method, amount), ${rel}`)
      .order("created_at", { ascending: false })
      .limit(200),
  );
  // Uncapped footer aggregation — one numeric column, paged past the PostgREST
  // 1000-row cap (+ inner join only when filtering by customer).
  const makeTotQ = () => applyFilters(sb.from("documents").select(hasCustomer ? "total_incl, customers!inner(name)" : "total_incl"));

  const [listRes, totArr, companies] = await Promise.all([listQ, fetchAllRows(makeTotQ), loadCompanies(sb)]);
  if (listRes.error) throw new Error(listRes.error.message);

  // The other documents of each row's sale (a two-company shop only). It decorates the list, so a
  // failed lookup must not take the list down with it.
  const links = await loadDocumentLinks(sb, (listRes.data ?? []) as unknown[], companies).catch(() => new Map<string, LinkedDoc[]>());

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const rows = ((listRes.data ?? []) as any[]).map((d) => {
    const methodLabel = methodLabelFor((d.payments ?? []) as { method: string; amount?: number | string }[]);
    return {
      id: d.id,
      doc_type: d.doc_type,
      status: d.status,
      number: d.number,
      issue_date: d.issue_date,
      created_at: d.created_at,
      total_incl: d.total_incl,
      amount_paid: d.amount_paid,
      customerName: d.customers?.name ?? null,
      methodLabel,
      links: links.get(d.id) ?? [],
      hasDiscount: d.discount_kind != null && Number(d.discount_value) > 0,
      comment: d.comment ?? null,
      voidReason: d.status === "void" ? (d.void_reason ?? null) : null,
      archivedReason: !archivedView
        ? null
        : d.status === "void"
          ? "Voided"
          : d.doc_type === "credit_note"
            ? "Credit note"
            : creditedSet.has(d.id)
              ? "Credited"
              : deadQuoteSet.has(d.id)
                ? "Job cancelled"
                : supersededBy.has(d.id)
                ? "Revised"
                : d.doc_type === "quote" && d.status === "declined"
                ? "Declined"
                : d.doc_type === "quote" && d.status === "expired"
                  ? "Expired"
                  : "Archived",
      archivedNote: !archivedView
        ? null
        : supersededBy.has(d.id)
          ? (supersededBy.get(d.id) ? `Replaced by ${supersededBy.get(d.id)}` : "Replaced by a newer revision")
          : (noteByQuote.get(d.id) ?? null),
    };
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const totalCents = (totArr as any[]).reduce((s, d) => s + Math.round(Number(d.total_incl) * 100), 0);
  return { rows, count: totArr.length, totalCents };
}
