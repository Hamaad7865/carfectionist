import { notFound, redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import Link from "next/link";
import { Printer, FileMinus, FileText, Receipt, ArrowRight, Check, Undo2 } from "lucide-react";
import { getDocumentDetail, getSupersededBills } from "@/lib/supabase/queries/document";
import { getDealFlow } from "@/lib/supabase/queries/flow";
import { FlowStepper } from "@/components/flow/FlowStepper";
import { StatusPill } from "@/components/ui/StatusPill";
import { StatementSendButton } from "@/features/reports/StatementSendButton";
import { getSessionContext, requireRole } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { hasDeviceWhatsAppShare } from "@/lib/auth/roles";
import { getReceipt } from "@/lib/supabase/queries/receipt";
import * as rpc from "@/lib/supabase/rpc";
import { btn } from "@/components/ui/button";
import { RichContent } from "@/lib/rich/render";
import { RecordPaymentForm } from "@/features/documents/RecordPaymentForm";
import { CheckoutBillsPanel } from "@/features/documents/CheckoutBillsPanel";
import { QuoteGroupCards } from "@/features/documents/QuoteGroupCards";
import { getCheckoutBills } from "@/lib/supabase/queries/checkout";
import { getSale } from "@/lib/supabase/queries/document-links";
import { LinkedDocsCard } from "@/features/documents/LinkedDocs";
import { paymentControls } from "@/features/documents/payment-controls";
import { ConvertButton } from "@/features/documents/ConvertButton";
import { ReviseButton } from "@/features/documents/ReviseButton";
import { SupersededBillNotice } from "@/features/documents/SupersededBillNotice";
import { DuplicateButton } from "@/features/documents/DuplicateButton";
import { VoidButton } from "@/features/documents/VoidButton";
import { CreditNoteButton } from "@/features/documents/CreditNoteButton";
import { ArchiveButton } from "@/features/documents/ArchiveButton";
import { HandOverButton } from "@/features/documents/HandOverButton";
import { DocumentShareBar } from "@/features/documents/DocumentShareBar";
import { ScheduledSends } from "@/features/documents/ScheduledSends";
import { paymentTrail } from "@/features/documents/payment-trail";
import { getScheduledSends } from "@/lib/supabase/queries/scheduled-sends";
import { CarDiagram } from "@/features/intake/CarDiagram";
import { StartJobButton } from "@/features/intake/StartJobButton";
import { QuoteAnswerButtons } from "@/features/intake/QuoteAnswerButtons";
import { markerMeta } from "@/features/intake/damage";
import { formatMUR } from "@/lib/money";
import { muDateTime } from "@/lib/mu-date";

const METHOD_LABEL: Record<string, string> = { cash: "Cash", card: "Card", juice: "Juice", bank_transfer: "Bank transfer", cheque: "Cheque", points: "Points" };

// Inline: reverse_payment has no lever anywhere in features/documents yet, so this
// keeps the one correction control and its action next to the only place it's used.
// A credit note is NOT a substitute — it's one-shot, full-invoice and auto-restocking;
// reversing a wrong amount/method needs this negative-mirror + audit path instead.
async function reversePaymentAction(formData: FormData) {
  "use server";
  await requireRole("owner", "manager");
  const paymentId = String(formData.get("paymentId") ?? "").trim();
  const documentId = String(formData.get("documentId") ?? "").trim();
  const reason = String(formData.get("reason") ?? "").trim();
  if (!paymentId || !documentId) return;
  const sb = await createClient();
  try {
    await rpc.reversePayment(sb, paymentId, reason || null);
  } catch (e) {
    redirect(`/sales/${documentId}?reverseError=${encodeURIComponent((e as Error).message)}`);
  }
  revalidatePath(`/sales/${documentId}`);
  revalidatePath("/sales");
  redirect(`/sales/${documentId}`);
}

// Same negative-mirror + new-line correction as reverse_payment, but pinned to
// the SAME amount and bill, so it is cashier-allowed. The card was declined at
// the terminal after it had been recorded; this swaps the method for the one the
// customer actually used. change_payment_method refuses a cash-SOURCE change for
// a non-manager itself.
async function changeMethodAction(formData: FormData) {
  "use server";
  await requireRole("owner", "manager", "cashier");
  const paymentId = String(formData.get("paymentId") ?? "").trim();
  const documentId = String(formData.get("documentId") ?? "").trim();
  const newMethod = String(formData.get("newMethod") ?? "").trim() as
    "cash" | "card" | "juice" | "bank_transfer" | "cheque";
  const ref = String(formData.get("ref") ?? "").trim();
  const tenderedRaw = String(formData.get("tendered") ?? "").trim();
  const tendered = newMethod === "cash" && tenderedRaw ? Number(tenderedRaw) : null;
  if (!paymentId || !documentId || !newMethod) return;
  const sb = await createClient();
  try {
    // A sales-doc payment already has a cash_session_id; let the RPC resolve the
    // open sibling of that till.
    await rpc.changePaymentMethod(sb, {
      paymentId,
      newMethod,
      newExternalRef: ref || null,
      newTendered: tendered != null && Number.isFinite(tendered) ? tendered : null,
      idempotencyKey: `sales-change-method:${paymentId}:${newMethod}`,
    });
  } catch (e) {
    redirect(`/sales/${documentId}?changeError=${encodeURIComponent((e as Error).message)}`);
  }
  revalidatePath(`/sales/${documentId}`);
  revalidatePath("/sales");
  redirect(`/sales/${documentId}`);
}

export default async function DocumentDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ reverseError?: string; changeError?: string }>;
}) {
  const { id } = await params;
  const [doc, session, sp, scheduledSends, supersededBills, checkoutBills, sale, journey] = await Promise.all([
    getDocumentDetail(id), getSessionContext(), searchParams, getScheduledSends(id),
    // A bill raised from a quotation this one replaced, that no job owns. Not
    // reachable from anywhere else on this page: it hangs off the SUPERSEDED
    // quote, so neither the flow stepper nor "Go to invoice" has ever mentioned it.
    getSupersededBills(id),
    // A two-company sale (tyre centre): the other company's bill of the same sale. [] for any
    // document without a checkout group — every Carfectionist document.
    getCheckoutBills(id),
    // The whole sale this document is part of — quote pair, invoices, credit notes. [] unless the
    // shop runs more than one company, so every Carfectionist page is unchanged.
    getSale(id),
    // The car's journey needs only the id, so it is asked with the rest instead of after it (a
    // credit note has none; its answer is dropped below).
    getDealFlow({ documentId: id }),
  ]);
  if (!doc) notFound();
  if (doc.status === "draft") redirect(`/sales/${id}/edit`);
  // Statements are receivables — same floor as Reports (owner/manager/accountant).
  const canStatement = !!session && ["owner", "manager", "accountant"].includes(session.role);
  // reverse_payment is owner/manager only — same floor the RPC itself enforces.
  const canReversePayment = !!session && ["owner", "manager"].includes(session.role);
  // change_payment_method is a pinned-amount correction — a cashier may do it
  // (the RPC still refuses a cash-source change for a non-manager).
  const canChangeMethod = !!session && ["owner", "manager", "cashier"].includes(session.role);

  // A quote split per company (tyre centre): every company's quote, read in full, so the page shows
  // them side by side. Every Carfectionist document has no group and skips this.
  const loadGroupParts = async () =>
    doc.docType === "quote" && checkoutBills.length > 1
      ? (
          await Promise.all(
            checkoutBills.map(async (bill) => ({ bill, doc: bill.id === doc.id ? doc : await getDocumentDetail(bill.id) })),
          )
        ).filter((p): p is { bill: (typeof checkoutBills)[number]; doc: NonNullable<typeof doc> } => !!p.doc)
      : [];
  // The tyre centre's "Send on WhatsApp" names the company that issued THIS bill (a two-company
  // sale has two), the same name its receipt prints. Nobody else reads it, so nobody else pays for it.
  const loadShopName = async () =>
    session && hasDeviceWhatsAppShare(session.tenantId) && doc.docType === "invoice" && doc.number
      ? (await getReceipt(id))?.studioName
      : undefined;
  const [groupParts, shopName] = await Promise.all([loadGroupParts(), loadShopName()]);

  // A visit split per company is ONE agreement (20261126000010): signing either quote accepts
  // both and opens one job, so whether it is work or goods is the visit's, not this half's.
  const visitHasService = groupParts.length > 1 ? groupParts.some((p) => p.doc.hasService) : doc.hasService;

  // The car's journey — quotes and invoices sit inside the same five steps.
  const flow = doc.docType !== "credit_note" ? journey : null;

  const isInvoice = doc.docType === "invoice";
  const canPay = isInvoice && (doc.status === "issued" || doc.status === "partly_paid");
  // An accepted quote is still billable (Archive only hides the row, status stays
  // 'accepted') — void_quote is the real lever, same "no live job / no live invoice"
  // refusals as the tablet. Declined/expired quotes are already dead and archive
  // themselves; issued/accepted are the live, billable ones this is for. The RPC's
  // own job/invoice guards decide the rest — this only narrows to what CAN apply.
  const canVoid =
    (isInvoice && doc.status === "issued" && doc.paidCents === 0) ||
    (doc.docType === "quote" && ["issued", "accepted"].includes(doc.status));
  // Credit notes are full-invoice, one-shot corrections: they refund the whole
  // bill, so they only make sense on a FULLY paid invoice. Offering one on a
  // partly-paid bill — next to a live RecordPaymentForm — lets an operator
  // collect the remainder and refund the whole thing interleaved (money moves
  // twice). Partly-paid corrections go through per-payment reversal instead;
  // unpaid bills void.
  const canCredit = isInvoice && doc.status === "paid" && doc.paidCents > 0 && !doc.creditedByNumber;
  // Already archived by what it IS (void / credited / dead quote)? Then a manual
  // toggle is meaningless. Otherwise owner/manager may file it away by hand.
  const autoArchived =
    doc.status === "void" ||
    doc.docType === "credit_note" ||
    !!doc.creditedByNumber ||
    (doc.docType === "quote" && ["declined", "expired"].includes(doc.status));
  const canArchive = !!session && ["owner", "manager"].includes(session.role) && !autoArchived;
  const title = doc.docType === "quote" ? "Quotation" : doc.docType === "credit_note" ? "Credit note" : "Invoice";

  // Once a quote is BILLED, "Convert to invoice" and "Accept → create job" are
  // finished business — offering them again reads like the app forgot (owner's
  // report: an accepted, PAID quote still shouting "Convert to invoice"). The
  // flow resolver already found the live invoice (voids excluded), so reuse it:
  // the button becomes the way TO that invoice instead.
  const invoiceStep = flow?.find((s) => s.key === "invoice");
  const billedHref = doc.docType === "quote" && invoiceStep?.state === "done" ? invoiceStep.href : null;

  return (
    <div className="p-4 sm:p-6">
      <div className="mx-auto max-w-5xl">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
          <div className="min-w-0">
            <Link href="/sales" className="text-[13px] font-semibold text-muted hover:text-body">← Sales</Link>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
              <h2 className="font-display text-[22px] font-extrabold text-ink-strong">{title}</h2>
              <span className="num text-muted">{doc.number}</span>
              <StatusPill status={doc.status} />
            </div>
            <p className="mt-1 text-[13px] text-muted">
              {doc.customerName ?? "—"} · {doc.issueDate ?? doc.createdAt.slice(0, 10)}
            </p>
          </div>
          {/* flex-wrap: when the row runs out of room, whole buttons move to the
              next line — labels never break mid-text (the screenshotted bug). */}
          <div className="flex flex-wrap items-center gap-2 sm:justify-end">
            {doc.docType === "invoice" && (
              <a href={`/print/receipt/${doc.id}`} target="_blank" rel="noreferrer" className={btn()}>
                <Receipt size={15} /> Receipt
              </a>
            )}
            {/* A draft QUOTE shares too — sending issues it, because the customer has
                to read the price before they can agree to it. */}
            {(doc.number || (doc.docType === "quote" && doc.status === "draft")) && doc.status !== "void" ? (
              <DocumentShareBar documentId={doc.id} number={doc.number} defaultEmail={doc.customerEmail} defaultPhone={doc.customerPhone} shopName={shopName} totalCents={doc.totalCents} />
            ) : (
              <a href={`/print/doc/${doc.id}`} target="_blank" rel="noreferrer" className={btn()}>
                <Printer size={15} /> Print / PDF
              </a>
            )}
            {/* What is still queued to go out. Scheduling a send used to be a one-way trip:
                a toast, then nothing anywhere ever mentioned it again. */}
            <ScheduledSends documentId={doc.id} sends={scheduledSends} />
            {/* Revising is negotiation: it reopens THIS quote in place (same id,
                same number — no fork). A billed quote is past negotiating —
                including one billed through a quotation this one replaced, which
                billedHref cannot see (that bill hangs off the superseded quote).
                revise_quote refuses those cases plus declined/expired/void; this
                stops the button offering what the RPC will only reject. */}
            {doc.docType === "quote" && !billedHref && supersededBills.length === 0 && !["declined", "expired", "void"].includes(doc.status) && (
              <ReviseButton quoteId={doc.id} />
            )}
            {doc.docType === "invoice" && <DuplicateButton documentId={doc.id} />}
            {canVoid && <VoidButton documentId={doc.id} number={doc.number} />}
            {canCredit && <CreditNoteButton invoiceId={doc.id} number={doc.number} />}
            {/* Void / credited / declined / expired documents are archived by
                derivation — offering a button there would imply it could be
                un-archived, which would be a lie. This is for the rest. */}
            {canArchive && <ArchiveButton documentId={doc.id} archived={!!doc.archivedAt} />}
            {doc.docType === "quote" &&
              !["declined", "expired"].includes(doc.status) &&
              (billedHref ? (
                <Link href={billedHref} className={btn("primary")}>
                  Go to invoice <ArrowRight size={15} />
                </Link>
              ) : supersededBills.length > 0 ? (
                // Billing this quote is refused while a bill from the quotation it
                // replaced is still standing — the same goods would be charged twice.
                // The notice above says which bill and what to do about it; the button
                // returns as soon as that bill is voided or credited.
                null
              ) : (
                <ConvertButton quoteId={doc.id} />
              ))}
          </div>
        </div>

        {flow && (
          <div className="mt-4">
            <FlowStepper steps={flow} />
          </div>
        )}

        {/* Above everything the page normally shows: an unretired bill is the one
            thing here that is costing money right now. */}
        <SupersededBillNotice bills={supersededBills} />

        {/* Quote -> job actions must not be trapped behind intake data: a quote
            created via "+ New document" has no markers/photos, yet still needs
            "Accept -> create job" (and, once one exists, the way to its job).
            Once BILLED, the prompt disappears — the deal moved on without a
            job, and asking again after the invoice reads like a step backwards. */}
        {doc.docType === "quote" &&
          !(doc.intake && (doc.intake.markers.length > 0 || doc.intake.photos.length > 0)) &&
          !(billedHref && !doc.jobId) && (
          <div className="mt-4 flex flex-col gap-3 rounded-[13px] border border-line bg-card px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:py-2.5">
            <span className="text-[12.5px] text-muted">
              {doc.jobId
                ? "This quote has a job on the board."
                : doc.status === "accepted"
                ? "Signed — car not here yet. Start the job when it arrives."
                : "Client accepted this quote?"}
            </span>
            {doc.jobId ? (
              <Link href={`/jobs/${doc.jobId}`} className="text-[12.5px] font-bold text-link hover:underline">View job -&gt;</Link>
            ) : ["declined", "expired"].includes(doc.status) ? (
              <span className="text-[12px] font-semibold text-faint">Quote is {doc.status}</span>
            ) : (
              <div className="flex flex-col gap-3">
                <StartJobButton documentId={doc.id} quote alreadyAccepted={doc.status === "accepted"} hasService={visitHasService} />
                {/* Sent and waiting on the customer. Their answer arrives by whatever route the
                    quote went out on, so it has to be recordable without them in the room —
                    and "no" is a lost sale, not a document raised in error. */}
                {doc.status === "issued" && (
                  <QuoteAnswerButtons documentId={doc.id} customerName={doc.customerName} hasService={visitHasService} />
                )}
              </div>
            )}
          </div>
        )}

        {doc.status === "void" && (
          <div className="mt-4 flex items-start gap-3 rounded-[13px] border border-[rgba(214,59,80,0.3)] bg-[rgba(214,59,80,0.06)] px-4 py-3">
            <span className="mt-0.5 rounded-full bg-rose px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">Void</span>
            <div className="text-[12.5px] text-body">
              This {title.toLowerCase()} was voided{doc.voidedAt ? ` on ${doc.voidedAt.slice(0, 10)}` : ""}
              {doc.voidReason ? <> — <span className="font-semibold">{doc.voidReason.replace(/\.\s*$/, "")}</span></> : ""}.{isInvoice ? "Stock movements were reversed; the number is retained." : "The number is retained."}
            </div>
          </div>
        )}

        {/* This quote has been replaced. It keeps its number, its lines and its
            signature, but it is not the price any more — and it has left the working
            list, so this banner is the only thing that can say where the work went. */}
        {doc.revisedById && (
          <div className="mt-4 rounded-[13px] leading-relaxed border border-[rgba(245,166,35,0.3)] bg-[rgba(245,166,35,0.07)] px-4 py-2.5 text-[12.5px] text-body">
            <ArrowRight size={15} className="mr-1.5 inline-block align-[-3px] text-amber-ink" />
            Revised — replaced by{" "}
            <Link href={`/sales/${doc.revisedById}`} className="font-bold text-link hover:underline">{doc.revisedByNumber ?? "the newer quote"}</Link>
            {" "}— this one is filed in the archive.
          </div>
        )}

        {isInvoice && doc.creditedByNumber && (
          <div className="mt-4 rounded-[13px] leading-relaxed border border-[rgba(255,84,104,0.25)] bg-[rgba(255,84,104,0.05)] px-4 py-2.5 text-[12.5px] text-body">
            <FileMinus size={15} className="mr-1.5 inline-block align-[-3px] text-pink" />
            Credited by{" "}
            <Link href={`/sales/${doc.creditedById}`} className="num font-bold text-pink hover:underline">{doc.creditedByNumber}</Link>.
          </div>
        )}

        {doc.acceptedSignature && (
          <div className="mt-4 flex items-center gap-4 rounded-[13px] border border-[rgba(13,167,124,0.25)] bg-[rgba(13,167,124,0.05)] px-4 py-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={doc.acceptedSignature.url} alt="Client signature" className="h-16 rounded-[8px] border border-line bg-white object-contain" />
            <div className="text-[12.5px] text-body">
              <div className="font-semibold text-ink">Accepted — signed by the client{doc.acceptedSignature.name ? ` (${doc.acceptedSignature.name})` : ""}</div>
              {doc.acceptedSignature.at && <div className="text-muted">{new Date(doc.acceptedSignature.at).toLocaleString("en-GB", { timeZone: "Indian/Mauritius", dateStyle: "medium", timeStyle: "short" })}</div>}
            </div>
          </div>
        )}

        {doc.docType === "credit_note" && doc.sourceId && (
          <div className="mt-4 rounded-[13px] leading-relaxed border border-[rgba(255,84,104,0.25)] bg-[rgba(255,84,104,0.05)] px-4 py-2.5 text-[12.5px] text-body">
            <FileMinus size={15} className="mr-1.5 inline-block align-[-3px] text-pink" />
            Credit note against invoice{" "}
            <Link href={`/sales/${doc.sourceId}`} className="font-bold text-link hover:underline">{doc.sourceNumber ?? "—"}</Link>.
          </div>
        )}

        {/* Where this bill came from. The price on it is the price the customer AGREED —
            saying so (and linking the signed quote) is what lets anyone at the desk answer
            "why is this 1,759.99?" without archaeology. Mirrored on the tablet's payment
            panel, which names the same source quote. */}
        {doc.docType === "invoice" && doc.sourceId && (
          <div className="mt-4 rounded-[13px] leading-relaxed border border-[rgba(43,140,255,0.25)] bg-[rgba(43,140,255,0.05)] px-4 py-2.5 text-[12.5px] text-body">
            <FileText size={15} className="mr-1.5 inline-block align-[-3px] text-link" />
            Billed from quote{" "}
            <Link href={`/sales/${doc.sourceId}`} className="font-bold text-link hover:underline">{doc.sourceNumber ?? "—"}</Link>
            {" "}— the prices on it are the ones the customer agreed.
          </div>
        )}

        {/* What service the client took — mirrors the tablet payment panel's job detail. */}
        {doc.jobId && (doc.vehicle?.plate || doc.vehicle?.make || doc.vehicle?.model || doc.jobChecklist.some((c) => c.done)) && (
          <div className="mt-6 rounded-[15px] border border-line bg-card p-5">
            <div className="mb-3 flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-faint">Service</span>
              <Link href={`/jobs/${doc.jobId}`} className="text-[12.5px] font-bold text-link hover:underline">View job →</Link>
            </div>
            {(doc.vehicle?.plate || doc.vehicle?.make || doc.vehicle?.model) && (
              <div className="mb-3 flex items-center gap-2.5">
                {doc.vehicle?.plate && (
                  <span className="rounded-[6px] bg-[#F0C542] px-2.5 py-1 text-[13px] font-bold tracking-[0.05em] text-[#151208]">{doc.vehicle.plate.toUpperCase()}</span>
                )}
                {(doc.vehicle?.make || doc.vehicle?.model) && (
                  <span className="text-[13.5px] font-semibold text-body">{[doc.vehicle?.make, doc.vehicle?.model].filter(Boolean).join(" ")}</span>
                )}
              </div>
            )}
            {doc.jobChecklist.some((c) => c.done) && (
              <div>
                <div className="mb-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-faint">Service performed</div>
                <div className="flex flex-col gap-1.5">
                  {doc.jobChecklist.filter((c) => c.done).map((c, i) => (
                    <div key={i} className="flex items-center gap-2 text-[13px] text-body">
                      <Check size={14} className="shrink-0 text-mint" />
                      {c.label}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {doc.intake && (doc.intake.markers.length > 0 || doc.intake.photos.length > 0) && (
          <div className="mt-6 rounded-[15px] border border-line bg-card p-5">
            <div className="mb-3 flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-faint">Condition &amp; Damage (at intake)</span>
              {doc.jobId ? (
                <Link href={`/jobs/${doc.jobId}`} className="text-[12.5px] font-bold text-link hover:underline">View job →</Link>
              ) : billedHref ? null : (
                <StartJobButton
                  documentId={doc.id}
                  quote={doc.docType === "quote"}
                  alreadyAccepted={doc.docType === "quote" && doc.status === "accepted"}
                  hasService={visitHasService}
                />
              )}
            </div>
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
              <div className="sm:w-[220px] sm:shrink-0">
                <CarDiagram markers={doc.intake.markers} maxWidth={220} />
                {doc.intake.markers.length > 0 && (
                  <div className="mt-2 flex flex-wrap justify-center gap-x-3 gap-y-1">
                    {[...new Set(doc.intake.markers.map((m) => m.type))].map((t) => (
                      <span key={t} className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-muted">
                        <span className="size-2.5 rounded-full" style={{ background: markerMeta(t).color }} />
                        {markerMeta(t).label}
                      </span>
                    ))}
                  </div>
                )}
              </div>
              {doc.intake.photos.length > 0 && (
                <div className="flex-1">
                  <div className="mb-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-faint">Before photos</div>
                  <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                    {doc.intake.photos.map((p) => (
                      <a key={p.path} href={p.url} target="_blank" rel="noreferrer" className="aspect-[4/3] overflow-hidden rounded-[10px] border border-line bg-sub">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={p.url} alt="" className="h-full w-full object-cover" />
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {doc.comment && (
          <div className="mt-4 rounded-[13px] border border-line bg-card px-4 py-3">
            <div className="mb-1 text-[11px] font-bold uppercase tracking-[0.12em] text-faint">Internal comment</div>
            <p className="whitespace-pre-wrap text-[13px] text-body">{doc.comment}</p>
            <p className="mt-1 text-[11px] text-faint">Internal only — not shown on the customer&rsquo;s receipt or invoice.</p>
          </div>
        )}

        {/* Two columns on a full page from lg. In the half-screen drawer (app/(app)/@drawer) the panel
            is 50vw wide, so the side column only fits once the screen is 1600px+. */}
        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[1fr_20rem] [[data-document-drawer]_&]:max-[1599px]:grid-cols-1">
          {groupParts.length > 1 ? (
            <QuoteGroupCards currentId={doc.id} parts={groupParts} />
          ) : (
          /* Lines */
          <div className="overflow-hidden rounded-[15px] border border-line bg-card">
            <div className="hidden grid-cols-[1fr_60px_110px_110px] gap-3 border-b border-line bg-band px-5 py-2.5 text-[10.5px] font-bold uppercase tracking-[0.1em] text-th sm:grid">
              <span>Item</span>
              <span className="text-right">Qty</span>
              <span className="text-right">Rate</span>
              <span className="text-right">Amount</span>
            </div>
            {doc.lines.map((l, i) => (
              <div key={i} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 border-b border-line px-4 py-3 sm:grid-cols-[1fr_60px_110px_110px] sm:gap-3 sm:px-5 sm:py-2.5">
                <div className="min-w-0">
                  <div className="text-[13px] font-semibold text-ink">{l.title}</div>
                  {/* Phones: qty × rate under the name; the two columns are desktop-only. */}
                  <div className="num mt-0.5 text-[12px] text-muted sm:hidden">
                    {l.unit ? `${l.qty} ${l.unit}` : l.qty} × {formatMUR(l.rateCents)}
                  </div>
                  {/* Same renderer the PDF uses. This screen once derived its own
                      figures and disagreed with the document it links to; the
                      description is not going to repeat that. */}
                  {l.rich ? (
                    <div className="text-[12px] text-muted">
                      <RichContent doc={l.rich} />
                    </div>
                  ) : l.description ? (
                    <div className="whitespace-pre-wrap text-[12px] text-muted">{l.description}</div>
                  ) : null}
                  {/* Name the discount on the line that got it. Without this the row read
                      "Rate 660.00 / Amount 626.99" and nothing on the page said why. */}
                  {l.discount && (
                    <div className="mt-0.5 text-[11.5px] font-semibold text-amber-ink">
                      Less {l.discount.label} · saved {formatMUR(l.discount.savedCents)}
                    </div>
                  )}
                </div>
                <span className="num hidden text-right text-[12.5px] text-muted sm:block">{l.unit ? `${l.qty} ${l.unit}` : l.qty}</span>
                <span className="num hidden text-right text-[12.5px] text-body sm:block">{formatMUR(l.rateCents)}</span>
                <span className="num text-right text-[13px] font-semibold text-ink">
                  {l.discount && (
                    <span className="block text-[11.5px] font-normal text-faint line-through">{formatMUR(l.discount.fullAmountCents)}</span>
                  )}
                  {formatMUR(l.amountCents)}
                </span>
              </div>
            ))}
            <div className="flex justify-end px-4 py-3 sm:px-5">
              <div className="w-full text-[13px] sm:w-56">
                {/* Subtotal is the sum BEFORE any discount, so the column foots:
                    subtotal − line discounts − order discount + VAT = Total. On an
                    undiscounted invoice both discount rows are absent and this is the
                    same figure it always showed. */}
                <div className="flex justify-between py-1 text-muted"><span>Subtotal</span><span className="num text-ink">{formatMUR(doc.grossSubtotalCents + doc.lineDiscountCents)}</span></div>
                {doc.lineDiscountCents > 0 && (
                  <div className="flex justify-between py-1 text-amber-ink">
                    <span>Discount on items</span>
                    <span className="num">−{formatMUR(doc.lineDiscountCents)}</span>
                  </div>
                )}
                {doc.orderDiscountCents > 0 && (
                  <div className="flex justify-between py-1 text-amber-ink">
                    <span>Discount{doc.discountKind === "percent" ? ` (${doc.discountValue}%)` : ""} on the bill</span>
                    <span className="num">−{formatMUR(doc.orderDiscountCents)}</span>
                  </div>
                )}
                <div className="flex justify-between py-1 text-muted"><span>VAT</span><span className="num text-ink">{formatMUR(doc.vatCents)}</span></div>
                <div className="mt-1 flex justify-between border-t border-line pt-2 font-bold"><span className="text-ink">Total (MUR)</span><span className="num text-brand">{formatMUR(doc.totalCents)}</span></div>
              </div>
            </div>
          </div>
          )}

          {/* Payments */}
          <div className="space-y-4">
            {checkoutBills.length > 1 && (
              <CheckoutBillsPanel currentId={doc.id} bills={checkoutBills} customerEmail={doc.customerEmail} customerPhone={doc.customerPhone} />
            )}
            <LinkedDocsCard currentId={doc.id} sale={sale} />
            {/* A voided invoice owes nothing — its total_incl stays but paid is 0,
                so an unguarded "Outstanding = total − paid" would read as money due.
                The VOID banner above already tells the story; no payment summary. */}
            {isInvoice && doc.status !== "void" && (
              <div className="rounded-[15px] border border-line bg-card p-4 text-[13px]">
                <div className="flex justify-between py-1 text-muted"><span>Paid</span><span className="num text-ink">{formatMUR(doc.paidCents)}</span></div>
                <div className="flex justify-between py-1">
                  <span className="text-muted">Outstanding</span>
                  <span className={`num font-bold ${doc.outstandingCents <= 0 ? "text-mint" : "text-amber-ink"}`}>{formatMUR(doc.outstandingCents)}</span>
                </div>
                {/* Money is owed → offer the customer's statement of account right
                    here, instead of a detour through Reports. It covers their WHOLE
                    account, not just this invoice — the label says so. Gated to the
                    roles sendStatementEmailAction itself accepts, so a cashier is
                    never shown a button the server would refuse. */}
                {canStatement && doc.outstandingCents > 0 && doc.customerId && (
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2.5">
                    <div className="min-w-0">
                      <div className="text-[12.5px] font-semibold text-body">Statement of account</div>
                      <div className="text-[11px] text-faint">Everything {doc.customerName ?? "this customer"} owes — not just this invoice</div>
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      {/* Instant HTML print page (Save-as-PDF from there), not the
                          Browser-Rendering PDF endpoint that cold-started Chromium
                          on every click and left the tab blank for seconds. */}
                      <a
                        href={`/print/statement/${doc.customerId}`}
                        target="_blank"
                        rel="noreferrer"
                        className="text-[12px] font-semibold text-link hover:underline"
                      >
                        View
                      </a>
                      <StatementSendButton customerId={doc.customerId} customerName={doc.customerName ?? "the customer"} email={doc.customerEmail} />
                    </div>
                  </div>
                )}
              </div>
            )}

            {(sp.reverseError || sp.changeError) && (
              <div className="rounded-[13px] border border-[rgba(214,59,80,0.3)] bg-[rgba(214,59,80,0.06)] px-4 py-2.5 text-[12.5px] text-rose">
                {sp.reverseError || sp.changeError}
              </div>
            )}

            {doc.payments.length > 0 && (
              <div className="overflow-hidden rounded-[15px] border border-line bg-card">
                <div className="border-b border-line px-4 py-2 text-[11px] font-bold uppercase tracking-[0.1em] text-faint">
                  Payments{doc.payments.length > 1 ? ` · ${doc.payments.length}` : ""}
                </div>
                <ul className="divide-y divide-line text-[13px]">
                  {(() => {
                    // The story the owner asked for: a deposit then the balance must READ
                    // that way — each payment dated, attributed, and followed by what was
                    // still owed at that moment.
                    const trail = paymentTrail(doc.docType, doc.totalCents, doc.payments.map((p) => p.amountCents), doc.status === "void");
                    return doc.payments.map((p, i) => {
                      const note = trail[i];
                      const cancelled = p.wasReversed || p.isReversal;
                      const controls = paymentControls(p, {
                        creditedByNumber: doc.creditedByNumber,
                        canReverse: canReversePayment,
                        canChangeMethod,
                      });
                      return (
                        <li key={p.id} className="px-4 py-2.5">
                          <div className="flex items-center justify-between gap-3">
                            <div className="min-w-0">
                              <span className="font-semibold text-ink">{METHOD_LABEL[p.method] ?? p.method}</span>
                              {p.isReversal && <span className="ml-2 rounded-[5px] bg-[rgba(214,59,80,0.12)] px-1.5 py-0.5 text-[9.5px] font-bold uppercase tracking-wide text-rose">Reversal</span>}
                              {p.wasReversed && <span className="ml-2 rounded-[5px] bg-[rgba(214,59,80,0.12)] px-1.5 py-0.5 text-[9.5px] font-bold uppercase tracking-wide text-rose">Reversed</span>}
                              {/* The refund is booked on the credit note, so nothing among this
                                  invoice's own rows shows it. Say it on the payment it undid — the
                                  amount stays unstruck, because the bill still counts it as paid. */}
                              {controls.refundedBy && (
                                <Link
                                  href={`/sales/${doc.creditedById}`}
                                  className="ml-2 rounded-[5px] bg-[rgba(255,84,104,0.1)] px-1.5 py-0.5 text-[9.5px] font-bold uppercase tracking-wide text-pink hover:underline"
                                >
                                  Refunded · {controls.refundedBy}
                                </Link>
                              )}
                              {p.externalRef && <span className="ml-2 text-[11px] text-faint">{p.externalRef}</span>}
                              {/* Cash overpaid → say what the customer handed over, not just the
                                  change: "change Rs 175.00" alone reads as an unexplained gap
                                  under an "Rs 825.00 · paid in full" row. The headline amount
                                  stays the figure applied to the bill (the running total below
                                  depends on it). Matches the slip's "CASH : 1000.00Rs". */}
                              {p.changeCents != null && p.changeCents > 0 && (
                                <span className="ml-2 text-[11px] text-faint">
                                  {p.tenderedCents != null && <>given {formatMUR(p.tenderedCents)} · </>}
                                  change {formatMUR(p.changeCents)}
                                </span>
                              )}
                            </div>
                            <span className={`num font-bold ${cancelled ? "text-faint" : "text-ink"} ${p.wasReversed ? "line-through" : ""}`}>{formatMUR(p.amountCents)}</span>
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center justify-between gap-x-3 text-[11.5px] text-muted">
                            <span>
                              <span className="num">{muDateTime(p.receivedAt)}</span>
                              {p.receivedByName ? ` · ${p.receivedByName}` : ""}
                            </span>
                            {note?.kind === "owed" && <span className="num text-amber-ink">{formatMUR(note.leftCents)} still to pay</span>}
                            {note?.kind === "settled" && <span className="font-semibold text-mint">paid in full</span>}
                            {note?.kind === "refunded" && <span className="font-semibold text-muted">refunded</span>}
                            {note?.kind === "voided" && <span className="font-semibold text-muted">credit note voided</span>}
                          </div>
                          {/* reverse_payment is the only correction path for a wrong amount
                              or method — never an edit-in-place. Hidden once cancelled, and on
                              a credited invoice (the credit note already handed the money back):
                              the RPC itself refuses all of those, paymentControls just keeps the
                              dead-end control out of the way. */}
                          {controls.reverse && (
                            <details className="mt-1">
                              <summary className="cursor-pointer text-[11px] font-semibold text-rose hover:underline">
                                Reverse this payment
                              </summary>
                              <form action={reversePaymentAction} className="mt-1.5 flex items-center gap-2">
                                <input type="hidden" name="paymentId" value={p.id} />
                                <input type="hidden" name="documentId" value={doc.id} />
                                <input
                                  type="text"
                                  name="reason"
                                  required
                                  placeholder="Reason (e.g. wrong amount or method)"
                                  className="min-w-0 flex-1 rounded-[8px] border border-line bg-transparent px-2 py-1 text-[11.5px] text-body placeholder:text-faint"
                                />
                                <button
                                  type="submit"
                                  className="flex shrink-0 items-center gap-1 rounded-[8px] bg-rose px-2.5 py-1 text-[11px] font-bold text-white"
                                >
                                  <Undo2 size={12} /> Confirm
                                </button>
                              </form>
                            </details>
                          )}
                          {/* Card declined at the terminal after it was recorded: swap the
                              method, same amount, same bill. A cashier may do this — the RPC
                              refuses a cash-source change for a non-manager, and any change at
                              all on a credited invoice. */}
                          {controls.methodTargets.length > 0 && (
                            <details className="mt-1">
                              <summary className="cursor-pointer text-[11px] font-semibold text-link hover:underline">
                                Change method
                              </summary>
                              <form action={changeMethodAction} className="mt-1.5 flex flex-wrap items-center gap-2">
                                <input type="hidden" name="paymentId" value={p.id} />
                                <input type="hidden" name="documentId" value={doc.id} />
                                <select
                                  name="newMethod"
                                  required
                                  className="rounded-[8px] border border-line bg-transparent px-2 py-1 text-[11.5px] text-body"
                                >
                                  {controls.methodTargets.map((m) => (
                                    <option key={m} value={m}>{METHOD_LABEL[m] ?? m}</option>
                                  ))}
                                </select>
                                <input
                                  type="text"
                                  name="ref"
                                  placeholder="New reference"
                                  className="min-w-0 flex-1 rounded-[8px] border border-line bg-transparent px-2 py-1 text-[11.5px] text-body placeholder:text-faint"
                                />
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  name="tendered"
                                  placeholder="Cash received (if cash)"
                                  className="w-32 rounded-[8px] border border-line bg-transparent px-2 py-1 text-[11.5px] text-body placeholder:text-faint"
                                />
                                <button
                                  type="submit"
                                  className="flex shrink-0 items-center gap-1 rounded-[8px] bg-link px-2.5 py-1 text-[11px] font-bold text-white"
                                >
                                  Confirm
                                </button>
                              </form>
                              <p className="mt-1 text-[10.5px] text-faint">
                                Same amount, same bill. Run the new tender first; enter its reference, or for cash what the customer handed over.
                              </p>
                            </details>
                          )}
                        </li>
                      );
                    });
                  })()}
                </ul>
              </div>
            )}

            {canPay && (
              <RecordPaymentForm
                invoiceId={doc.id}
                outstandingCents={doc.outstandingCents}
                customerId={doc.customerId}
                pointsEnabled={doc.pointsEnabled}
                pointsBalance={doc.customerPointsBalance ?? 0}
                pointValueRupees={doc.pointValueRupees}
              />
            )}
            {/* Open bill + READY job: the customer can take the car on account — the
                balance stays owed (statement + TO COLLECT), the job delivers. */}
            {canPay && doc.jobStatus === "ready" && doc.customerName && (
              <div className="mt-3">
                <HandOverButton
                  invoiceId={doc.id}
                  number={doc.number}
                  customerName={doc.customerName}
                  outstanding={formatMUR(doc.outstandingCents)}
                />
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
