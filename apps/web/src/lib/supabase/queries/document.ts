import { createClient } from "@/lib/supabase/server";
import * as rpc from "@/lib/supabase/rpc";
import { presentLine, presentLineDiscount, type PresentedDiscount } from "@/lib/money";
import { rupeesToCents } from "@/lib/money";
import { signVehiclePhotos } from "@/lib/supabase/storage";
import { parseRichDoc } from "@/lib/rich/schema";
import type { RichDoc } from "@/lib/rich/types";
import type { Marker } from "@/features/intake/damage";

export interface DocIntake {
  markers: Marker[];
  photos: { path: string; url: string; caption: string | null }[];
}

export interface PaymentView {
  id: string;
  method: string;
  amountCents: number;
  tenderedCents: number | null;
  changeCents: number | null;
  externalRef: string | null;
  receivedAt: string;
  /** Who took the money — the payments panel reads as a ledger, not a list of amounts. */
  receivedByName: string | null;
  /** A correction mirror (negative row). */
  isReversal: boolean;
  /** An original that a later mirror undid — shown struck, kept visible. */
  wasReversed: boolean;
}

export interface DocumentDetail {
  id: string;
  docType: "quote" | "invoice" | "credit_note";
  status: string;
  number: string | null;
  issueDate: string | null;
  createdAt: string;
  customerName: string | null;
  customerEmail: string | null;
  customerPhone: string | null;
  /** The account behind the invoice — what a statement of account is FOR. */
  customerId: string | null;
  /** null when there is no REACHABLE customer — the Points tender only ever offers
   *  itself on a bill that names one with a phone or an email. A "Walk-in customer"
   *  bucket row has neither and is not on the programme (20260828000010). */
  customerPointsBalance: number | null;
  /** What one point is worth right now (business_settings.point_value_rupees). */
  pointValueRupees: number;
  /** Whether the shop runs a loyalty programme at all (business_settings.points_enabled,
   *  20260811000090). Off: spend_points refuses, so the tender must not be offered. */
  pointsEnabled: boolean;
  subtotalCents: number;        // ex-VAT taxable base (post-discount)
  grossSubtotalCents: number;   // sum of line amounts (pre-order-discount)
  orderDiscountCents: number;   // whole-sale discount, ex-VAT
  discountKind: "percent" | "amount" | null;
  discountValue: number;
  vatCents: number;
  totalCents: number;
  paidCents: number;
  outstandingCents: number;
  voidReason: string | null;
  voidedAt: string | null;
  /** Set when a human filed this out of the working list (never a delete). */
  archivedAt: string | null;
  comment: string | null;
  sourceId: string | null;
  sourceNumber: string | null;
  /** The revision that replaced this quote, when one has gone out. The superseded
   *  quote leaves the working list, so its page has to say where the work went. */
  revisedById: string | null;
  revisedByNumber: string | null;
  /** The live credit note against this invoice. Its refund is booked on the credit note,
   *  not here — so this is the only thing that says the invoice's money went back. */
  creditedById: string | null;
  creditedByNumber: string | null;
  jobId: string | null;
  /** The job's live status — drives the "hand over on account" action on an open bill. */
  jobStatus: string | null;
  /** For a job invoice: the vehicle worked on + what was done (its ticked checklist).
   *  Mirrors the tablet payment panel's "what service the client took" detail. */
  vehicle: { plate: string | null; make: string | null; model: string | null } | null;
  jobChecklist: { label: string; done: boolean }[];
  intake: DocIntake | null;
  /** Client signature captured on the tablet when the quote was accepted. */
  acceptedSignature: { url: string; name: string | null; at: string | null } | null;
  /** Ex-VAT total taken off by per-LINE discounts (the order discount is separate, above). */
  lineDiscountCents: number;
  /** Is there WORK on this document? A hand-typed line says so itself; a catalogue line
   *  is answered by its product; a line that says neither is read as work — which is what
   *  ad-hoc lines were before the builders asked, and the same fallback the DB uses.
   *  Decides whether accepting a quote leads with "create job" or with a plain sale. */
  hasService: boolean;
  lines: {
    title: string;
    description: string | null;
    rich: RichDoc | null;
    unit: string | null;
    qty: number;
    rateCents: number;
    amountCents: number;
    discount: PresentedDiscount | null;
  }[];
  payments: PaymentView[];
}

/** A live bill left standing on a quote's revision line — see rpc.supersededBills. */
export interface SupersededBill {
  id: string;
  number: string | null;
  status: string;
  totalCents: number;
  paidCents: number;
  /** The superseded quote it was raised from — the reason nothing else shows it. */
  quoteId: string | null;
  quoteNumber: string | null;
}

/**
 * What the screens must not let staff miss. Almost always empty: a row here means a
 * bill for these goods is already out there, counted and owed, and the document being
 * looked at knows nothing about it.
 *
 * Never throws — a warning that can 500 a page is worse than no warning.
 */
export async function getSupersededBills(documentId: string): Promise<SupersededBill[]> {
  const sb = await createClient();
  try {
    const rows = await rpc.supersededBills(sb, documentId);
    return (rows ?? []).map((b) => ({
      id: b.id,
      number: b.number,
      status: b.status,
      totalCents: rupeesToCents(Number(b.total_incl)),
      paidCents: rupeesToCents(Number(b.amount_paid)),
      quoteId: b.quote_id,
      quoteNumber: b.quote_number,
    }));
  } catch {
    return [];
  }
}

export async function getDocumentDetail(id: string): Promise<DocumentDetail | null> {
  const sb = await createClient();
  const { data: doc } = await sb.from("documents").select("*, customers(name, email, phone, points_balance)").eq("id", id).maybeSingle();
  if (!doc) return null;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const d: any = doc;

  // Everything below hangs off `doc` alone, so it is all asked at once. Every query is a network
  // round trip to the database, and nine of them back to back were most of this page's load time.
  // Resolve who took each payment (and which originals a mirror later undid) inside the payments
  // branch, so the second hop never holds the others up.
  const loadPayments = async () => {
    const { data: payments } = await sb.from("payments").select("*").eq("document_id", id).order("received_at");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const payRows = (payments ?? []) as any[];
    const takerIds = [...new Set(payRows.map((p) => p.received_by).filter(Boolean))] as string[];
    const takersRes = takerIds.length ? await sb.from("app_users").select("id, display_name").in("id", takerIds) : { data: [] };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const takerName = new Map(((takersRes.data ?? []) as any[]).map((u) => [u.id as string, u.display_name as string]));
    const reversedIds = new Set(payRows.filter((p) => p.reverses_payment_id).map((p) => p.reverses_payment_id as string));
    return { payments: payRows, takerName, reversedIds };
  };
  const loadSourceNumber = async (): Promise<string | null> => {
    if (!d.source_document_id) return null;
    const { data: src } = await sb.from("documents").select("number").eq("id", d.source_document_id).maybeSingle();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (src as any)?.number ?? null;
  };
  const loadJob = async () => {
    let jobStatus: string | null = null;
    let vehicle: DocumentDetail["vehicle"] = null;
    let jobChecklist: DocumentDetail["jobChecklist"] = [];
    if (d.job_id) {
      const { data: job } = await sb.from("jobs").select("status, checklist, vehicles(plate, make, model)").eq("id", d.job_id).maybeSingle();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const j = job as any;
      jobStatus = j?.status ?? null;
      // A many-to-one embed returns an object, but tolerate an array shape too.
      const v = Array.isArray(j?.vehicles) ? j.vehicles[0] : j?.vehicles;
      vehicle = v ? { plate: v.plate ?? null, make: v.make ?? null, model: v.model ?? null } : null;
      jobChecklist = Array.isArray(j?.checklist)
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        ? j.checklist.map((c: any) => ({ label: String(c?.label ?? ""), done: !!c?.done })).filter((c: { label: string }) => c.label)
        : [];
    }
    return { jobStatus, vehicle, jobChecklist };
  };
  // Where the work went when this quote was revised. Only a live revision counts:
  // a draft one is not the price yet, and a voided one never was.
  const loadRevision = async () => {
    if (d.doc_type !== "quote") return { id: null as string | null, number: null as string | null };
    const { data: rev } = await sb
      .from("documents")
      .select("id, number")
      .eq("revision_of", id)
      .eq("doc_type", "quote")
      .not("status", "in", "(draft,void)")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { id: ((rev as any)?.id ?? null) as string | null, number: ((rev as any)?.number ?? null) as string | null };
  };
  const loadCreditNote = async () => {
    if (d.doc_type !== "invoice") return { id: null as string | null, number: null as string | null };
    const { data: cn } = await sb.from("documents").select("id, number").eq("source_document_id", id).eq("doc_type", "credit_note").neq("status", "void").order("created_at", { ascending: false }).limit(1).maybeSingle();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { id: ((cn as any)?.id ?? null) as string | null, number: ((cn as any)?.number ?? null) as string | null };
  };
  // Intake condition (markers + before-photos stashed on the quote). Sign the
  // private photo paths for display.
  const loadIntake = async (): Promise<DocIntake | null> => {
    if (!(d.intake && (Array.isArray(d.intake.markers) || Array.isArray(d.intake.photos)))) return null;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const rawPhotos = (Array.isArray(d.intake.photos) ? d.intake.photos : []) as any[];
    const signed = await signVehiclePhotos(sb, rawPhotos.map((p) => p.path).filter(Boolean));
    return {
      markers: Array.isArray(d.intake.markers) ? d.intake.markers : [],
      photos: rawPhotos
        .filter((p) => p.path && signed[p.path])
        .map((p) => ({ path: p.path, url: signed[p.path], caption: p.caption ?? null })),
    };
  };
  // Acceptance signature (drawn on the tablet; stamped by convert_quote_to_job).
  const loadSignature = async (): Promise<DocumentDetail["acceptedSignature"]> => {
    if (!d.accepted_signature?.path) return null;
    const signed = await signVehiclePhotos(sb, [d.accepted_signature.path]);
    const url = signed[d.accepted_signature.path];
    return url ? { url, name: d.accepted_signature.name ?? null, at: d.accepted_signature.at ?? null } : null;
  };

  const [{ data: lines }, paid, { data: bs }, sourceNumber, job, revision, credit, intake, acceptedSignature] = await Promise.all([
    // products(kind) rides along so the page can tell WORK from GOODS: a quote with
    // work on it belongs on the jobs board, a products-only one is a straight sale.
    sb.from("document_lines").select("*, products(kind)").eq("document_id", id).order("sort_order"),
    loadPayments(),
    sb.from("business_settings").select("point_value_rupees, points_enabled").limit(1).maybeSingle(),
    loadSourceNumber(),
    loadJob(),
    loadRevision(),
    loadCreditNote(),
    loadIntake(),
    loadSignature(),
  ]);
  const { payments, takerName, reversedIds } = paid;
  const { jobStatus, vehicle, jobChecklist } = job;
  const { id: revisedById, number: revisedByNumber } = revision;
  const { id: creditedById, number: creditedByNumber } = credit;

  const totalCents = rupeesToCents(Number(d.total_incl));
  const paidCents = rupeesToCents(Number(d.amount_paid));
  const subtotalCents = rupeesToCents(Number(d.subtotal_excl));
  // Sum of the (line-discounted) line amounts, before any whole-sale discount.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const grossSubtotalCents = ((lines ?? []) as any[]).reduce((s, l) => s + rupeesToCents(Number(l.line_total_excl)), 0);
  const orderDiscountCents = Math.max(0, grossSubtotalCents - subtotalCents);
  // What per-line discounts took off, ex-VAT — the gap between each line at full price and the
  // line total the DB stored. Kept ex-VAT so the totals block still foots:
  // (Subtotal before discount) − (line discounts) − (order discount) + VAT = Total.
  // A price_includes_vat line stores unit_price as the GROSS, so its full price is backed out
  // at the line's own rate first (same arithmetic as presentLineDiscount) — comparing the gross
  // against the net excl invented a "Discount on items" equal to the VAT on undiscounted bills.
  const lineDiscountCents = ((lines ?? []) as any[]).reduce((s, l) => {
    const listCents = Math.round(Number(l.qty) * rupeesToCents(Number(l.unit_price)));
    const full = l.price_includes_vat === true ? Math.round(listCents / (1 + Number(l.vat_rate) / 100)) : listCents;
    return s + Math.max(0, full - rupeesToCents(Number(l.line_total_excl)));
  }, 0);

  return {
    id: d.id,
    docType: d.doc_type,
    status: d.status,
    number: d.number,
    issueDate: d.issue_date,
    createdAt: d.created_at,
    customerName: d.customers?.name ?? d.bill_to_name ?? null,
    customerEmail: d.customers?.email ?? null,
    customerPhone: d.customers?.phone ?? null,
    customerId: d.customer_id ?? null,
    customerPointsBalance:
      d.customer_id != null &&
      (String(d.customers?.phone ?? "").trim() !== "" || String(d.customers?.email ?? "").trim() !== "")
        ? Number(d.customers?.points_balance ?? 0)
        : null,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    pointValueRupees: Number((bs as any)?.point_value_rupees ?? 1),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    pointsEnabled: (bs as any)?.points_enabled !== false,
    subtotalCents,
    grossSubtotalCents,
    orderDiscountCents,
    lineDiscountCents,
    discountKind: d.discount_kind ?? null,
    discountValue: Number(d.discount_value ?? 0),
    vatCents: rupeesToCents(Number(d.vat_total)),
    totalCents,
    paidCents,
    outstandingCents: totalCents - paidCents,
    voidReason: d.void_reason ?? null,
    voidedAt: d.voided_at ?? null,
    archivedAt: d.archived_at ?? null,
    comment: d.comment ?? null,
    sourceId: d.source_document_id ?? null,
    sourceNumber,
    revisedById,
    revisedByNumber,
    creditedById,
    creditedByNumber,
    jobId: d.job_id ?? null,
    jobStatus,
    vehicle,
    jobChecklist,
    intake,
    acceptedSignature,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    hasService: ((lines ?? []) as any[]).some((l) => (l.line_kind ?? l.products?.kind ?? "service") === "service"),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    lines: (lines ?? []).map((l: any) => ({
      title: l.title,
      description: l.description,
      // Same parse as the PDF path, so this screen and the document it links to
      // can never disagree about what a line says.
      rich: parseRichDoc(l.description_richtext),
      unit: l.unit_label ?? null,
      qty: Number(l.qty),
      // presentLine, not a third hand-rolled derivation: this screen showed NET while its own
      // PDF showed GROSS, so one invoice had two sets of Rate/Amount figures. Ex-VAT basis on
      // every document surface (owner decision, 2026-08-14): the price shows without VAT and
      // the VAT is its own row — the TOTAL is still the typed gross to the cent.
      ...presentLine(l, false),
      // The per-line discount, same helper the PDF uses. Without it a discounted line read as
      // an unexplained gap between its Rate and its Amount.
      discount: presentLineDiscount(l, false),
    })),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    payments: (payments ?? []).map((p: any) => ({
      id: p.id,
      method: p.method,
      amountCents: rupeesToCents(Number(p.amount)),
      tenderedCents: p.tendered != null ? rupeesToCents(Number(p.tendered)) : null,
      changeCents: p.change_given != null ? rupeesToCents(Number(p.change_given)) : null,
      externalRef: p.external_ref,
      receivedAt: p.received_at,
      receivedByName: takerName.get(p.received_by) ?? null,
      isReversal: p.reverses_payment_id != null,
      wasReversed: reversedIds.has(p.id),
    })),
  };
}
