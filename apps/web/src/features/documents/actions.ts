"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/auth/session";
import { resolveShopLocationId } from "@/lib/supabase/locations";
import { backOfficeTillId } from "@/lib/supabase/till";
import { issueAcrossCompanies } from "@/lib/supabase/issue-across-companies";
import * as rpc from "@/lib/supabase/rpc";
import { saveDraftInputSchema, toRpcDoc, toRpcLines, type SaveDraftInput } from "./payload";
import { formatMUR } from "@/lib/money";
import { pointsValueCents } from "@/lib/points";
import { getSettleableInvoices, getCustomerPointsContext } from "@/lib/supabase/queries/reports";
import { planSettlement } from "./account-settlement";

export type ActionResult<T> = { ok: true; data: T } | { ok: false; error: string };

const WRITE_ROLES = ["owner", "manager", "cashier"] as const;

export async function saveDraftAction(input: SaveDraftInput): Promise<ActionResult<rpc.DocumentRow>> {
  await requireRole(...WRITE_ROLES);
  const parsed = saveDraftInputSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "Invalid draft: " + parsed.error.issues.map((i) => i.message).join("; ") };
  }
  const sb = await createClient();
  try {
    const doc = await rpc.saveDraft(
      sb,
      toRpcDoc(parsed.data.doc),
      toRpcLines(parsed.data.lines),
      parsed.data.expectedRev ?? null,
    );
    revalidatePath("/sales");
    return { ok: true, data: doc };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

const issueSchema = z.object({
  documentId: z.string(),
  stockLocationId: z.string().nullable().optional(),
  idempotencyKey: z.string().nullable().optional(),
});

/** One document an issue produced — a two-company quote or bill produces one per company. */
export interface IssuedPart {
  id: string;
  number: string | null;
  legalEntityId: string | null;
}

export async function issueDocumentAction(
  input: z.infer<typeof issueSchema>,
): Promise<ActionResult<rpc.DocumentRow & { parts: IssuedPart[] }>> {
  await requireRole(...WRITE_ROLES);
  const parsed = issueSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid input" };
  const sb = await createClient();
  try {
    // The desk's till: a ticket issued here belongs to the desk's service on the cash-up.
    const sessionId = await backOfficeTillId(sb);
    // A two-company shop (tyre centre): a quote or bill whose lines both companies sell becomes
    // one document per company, each numbered in its own series; the first keeps this id.
    // One-company shops keep issue_document exactly (issue-across-companies.ts).
    const rows = await issueAcrossCompanies(sb, parsed.data.documentId, {
      stockLocationId: parsed.data.stockLocationId ?? null,
      idempotencyKey: parsed.data.idempotencyKey ?? null,
      sessionId,
    });
    revalidatePath("/sales");
    for (const r of rows) revalidatePath(`/sales/${r.id}`);
    const parts = rows.map((r) => ({ id: r.id, number: r.number, legalEntityId: r.legal_entity_id ?? null }));
    return { ok: true, data: { ...rows[0], parts } };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

const recordPaymentSchema = z.object({
  invoiceId: z.string(),
  method: z.enum(["cash", "card", "juice", "bank_transfer", "cheque", "points"]),
  amountCents: z.number().int().positive(),
  tenderedCents: z.number().int().nullable().optional(),
  externalRef: z.string().nullable().optional(),
  idempotencyKey: z.string().nullable().optional(),
});

export async function recordPaymentAction(
  input: z.infer<typeof recordPaymentSchema>,
): Promise<ActionResult<rpc.PaymentRow>> {
  await requireRole(...WRITE_ROLES);
  const parsed = recordPaymentSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid payment" };
  const sb = await createClient();

  // Link EVERY payment to the open till session — cash so the end-of-day
  // cash-up reconciles, card/Juice/bank so the sale is traceable to a device
  // (Point of Sale module). Drawer math is untouched: close_cash_session only
  // sums method='cash'.
  // The DESK's till — never "any open till". Picking the first open session put a
  // back-office payment into a tablet's drawer and corrupted both cash-ups.
  const cashSessionId: string = await backOfficeTillId(sb);

  try {
    const pay = await rpc.recordPayment(sb, {
      invoiceId: parsed.data.invoiceId,
      method: parsed.data.method,
      amount: parsed.data.amountCents / 100,
      tendered: parsed.data.tenderedCents != null ? parsed.data.tenderedCents / 100 : null,
      externalRef: parsed.data.externalRef ?? null,
      cashSessionId,
      idempotencyKey: parsed.data.idempotencyKey ?? null,
    });
    revalidatePath(`/sales/${parsed.data.invoiceId}`);
    revalidatePath("/sales"); // list status pill / method / amount-paid go stale otherwise
    return { ok: true, data: pay };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

/** The customer takes the car ON ACCOUNT: delivers the bill's READY job, collects
 *  nothing — the invoice stays outstanding on their statement (same RPC as the tablet). */
export async function deliverOnAccountAction(invoiceId: string): Promise<ActionResult<boolean>> {
  await requireRole(...WRITE_ROLES);
  const sb = await createClient();
  try {
    const moved = await rpc.deliverOnAccount(sb, invoiceId);
    revalidatePath(`/sales/${invoiceId}`);
    revalidatePath("/jobs"); // the job just moved to DELIVERED
    return { ok: true, data: moved };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

/** Walk back a mistaken on-account handover: the job returns to READY, the bill stays open. */
export async function undoOnAccountAction(invoiceId: string): Promise<ActionResult<boolean>> {
  await requireRole(...WRITE_ROLES);
  const sb = await createClient();
  try {
    const moved = await rpc.undoOnAccount(sb, invoiceId);
    revalidatePath(`/sales/${invoiceId}`);
    revalidatePath("/jobs");
    return { ok: true, data: moved };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

export async function convertQuoteToInvoiceAction(quoteId: string): Promise<ActionResult<rpc.DocumentRow>> {
  await requireRole(...WRITE_ROLES);
  const sb = await createClient();
  try {
    const inv = await rpc.convertQuoteToInvoice(sb, quoteId);
    revalidatePath("/sales");
    return { ok: true, data: inv };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

export async function reviseQuoteAction(quoteId: string): Promise<ActionResult<rpc.DocumentRow>> {
  await requireRole(...WRITE_ROLES);
  const sb = await createClient();
  try {
    const rev = await rpc.reviseQuote(sb, quoteId);
    revalidatePath("/sales");
    return { ok: true, data: rev };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

export async function createCreditNoteAction(invoiceId: string, restock: boolean): Promise<ActionResult<rpc.DocumentRow>> {
  await requireRole("owner", "manager");
  const sb = await createClient();
  try {
    // Restocked units return to the Shop — the same on-hand the counter sale drew
    // from — matching the Android POS refund path (PosApi.issueCreditNote).
    const location = restock ? await resolveShopLocationId(sb) : null;
    // A paid invoice's refund is booked to the desk till (negative mirrors on the
    // CN) so the drawer and the Z see the money leave — same rule as the tablet.
    const sessionId = await backOfficeTillId(sb);
    const cn = await rpc.createCreditNote(sb, invoiceId, restock, location, sessionId);
    revalidatePath("/sales");
    revalidatePath(`/sales/${invoiceId}`);
    return { ok: true, data: cn };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

export async function voidDocumentAction(id: string, reason: string): Promise<ActionResult<rpc.DocumentRow>> {
  await requireRole("owner", "manager");
  const clean = reason.trim();
  if (!clean) return { ok: false, error: "A void reason is required." };
  const sb = await createClient();
  try {
    const doc = await rpc.voidDocument(sb, id, clean);
    revalidatePath("/sales");
    revalidatePath(`/sales/${id}`);
    // The void succeeded — the document itself is now safe. A send that's still
    // pending for it is not: left alone, the customer gets a payable-looking PDF
    // for a sale we just cancelled. Best-effort: the void already landed, so a
    // failure here shouldn't be reported back as the void having failed. Routed
    // through cancel_scheduled_send (not a table write) because scheduled_sends
    // has no authenticated update policy — only that definer RPC can flip status.
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data: pending } = await (sb as any)
        .from("scheduled_sends")
        .select("id")
        .eq("document_id", id)
        .eq("status", "pending");
      for (const row of (pending ?? []) as { id: string }[]) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await (sb as any).rpc("cancel_scheduled_send", { p_id: row.id });
      }
    } catch {
      /* the void stands regardless — the cron's own void check is the backstop */
    }
    return { ok: true, data: doc };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

/** Postgres refused the delete because another document still points at this one through
 *  documents.source_document_id — a bill raised from it, a revision, or a copy. The raw
 *  message ("violates foreign key constraint documents_source_document_id_fkey") reached
 *  the operator's confirm dialog verbatim, which says nothing about what to do. Name the
 *  document that is holding on instead: it is the thing they have to look at. */
async function explainDeleteRefusal(sb: Awaited<ReturnType<typeof createClient>>, id: string): Promise<string> {
  const { data: child } = await sb
    .from("documents")
    .select("doc_type, number, status")
    .eq("source_document_id", id)
    .order("created_at")
    .limit(1)
    .maybeSingle();
  if (!child) return "Another document was raised from this draft, so it can't be deleted.";
  const kind = child.doc_type === "invoice" ? "Invoice" : child.doc_type === "credit_note" ? "Credit note" : "Quotation";
  const named = child.number ? `${kind} ${child.number}` : `A ${kind.toLowerCase()} draft`;
  const voided = child.status === "void" ? " (now voided)" : "";
  return `${named}${voided} was raised from this one and still refers back to it, so this draft can't be deleted.`;
}

/** Discards one draft and returns why it refused, or null when it is gone.
 *
 *  Via the discard_draft RPC, not a direct delete: PostgREST's delete plan locks the doomed
 *  rows with SELECT … FOR UPDATE, which needs the UPDATE privilege that 20260711000001
 *  revoked from documents — a direct delete has failed with "permission denied" ever since.
 *  The RPC carries the same guards (draft only, own tenant, WRITE_ROLES) and writes an audit
 *  row. It raises on anything still referring to the draft (revision, job, bill).
 *
 *  The server client hands the failure back as `error` rather than throwing — reading only
 *  the awaited value reported success for a draft that was still there. */
async function discardOne(sb: Awaited<ReturnType<typeof createClient>>, id: string): Promise<string | null> {
  const { error } = await sb.rpc("discard_draft", { p_document_id: id });
  if (!error) return null;
  const msg = error.message;
  if (msg.includes("document not found")) {
    return "This document can no longer be deleted — it may have been issued or already removed.";
  }
  if (msg.includes("only a draft")) return "Only a draft can be deleted — this one has been issued.";
  if (msg.includes("foreign key")) return explainDeleteRefusal(sb, id);
  return msg;
}

export async function deleteDraftAction(id: string): Promise<ActionResult<{ id: string }>> {
  await requireRole(...WRITE_ROLES);
  const sb = await createClient();
  const refused = await discardOne(sb, id);
  if (refused) return { ok: false, error: refused };
  revalidatePath("/sales");
  return { ok: true, data: { id } };
}

const deleteDraftsSchema = z.array(z.string().uuid()).min(1).max(200);

/** Delete several drafts from the list. Each one goes through the same guarded RPC, so an
 *  issued document in the batch is refused rather than touched. One that is still referred
 *  to by another draft in the batch is retried once the rest are gone. */
export async function deleteDraftsAction(
  ids: string[],
): Promise<ActionResult<{ deleted: string[]; failed: { id: string; error: string }[] }>> {
  await requireRole(...WRITE_ROLES);
  const parsed = deleteDraftsSchema.safeParse(ids);
  if (!parsed.success) return { ok: false, error: "Select between 1 and 200 drafts." };
  const sb = await createClient();

  const deleted: string[] = [];
  let pending = [...new Set(parsed.data)];
  let failed: { id: string; error: string }[] = [];
  for (let pass = 0; pass < 2 && pending.length > 0; pass++) {
    failed = [];
    for (const id of pending) {
      const refused = await discardOne(sb, id);
      if (refused) failed.push({ id, error: refused });
      else deleted.push(id);
    }
    if (deleted.length === 0 || failed.length === 0) break;
    pending = failed.map((f) => f.id);
  }
  if (deleted.length > 0) revalidatePath("/sales");
  return { ok: true, data: { deleted, failed } };
}

export async function duplicateDocumentAction(id: string): Promise<ActionResult<rpc.DocumentRow>> {
  await requireRole(...WRITE_ROLES);
  const sb = await createClient();
  try {
    const dup = await rpc.duplicateDocument(sb, id);
    revalidatePath("/sales");
    return { ok: true, data: dup };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

const sendDocSchema = z.object({
  documentId: z.string().min(1),
  channel: z.enum(["email", "whatsapp"]),
  to: z.string().min(1).max(200),
  note: z.string().max(300).optional(),
});

/** Email / WhatsApp the document PDF to the customer (same engine as the tablet). */
export async function sendDocumentAction(
  input: z.infer<typeof sendDocSchema>,
): Promise<{ ok: true; issued?: { number: string; status: string; parts?: number } } | { ok: false; error: string; issued?: { number: string; status: string; parts?: number } }> {
  await requireRole(...WRITE_ROLES);
  const p = sendDocSchema.safeParse(input);
  if (!p.success) return { ok: false, error: "Invalid input" };
  const sb = await createClient();
  const { sendDocument } = await import("@/lib/send-document");
  const { headers } = await import("next/headers");
  const host = (await headers()).get("host") ?? "app-carfectionist.com";
  const proto = host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https";
  return sendDocument({ sb, docId: p.data.documentId, channel: p.data.channel, to: p.data.to, note: p.data.note, origin: `${proto}://${host}` });
}

const deliverSchema = z.object({
  documentId: z.string().uuid(),
  channel: z.enum(["email", "whatsapp"]),
  to: z.string().min(1).max(200),
  note: z.string().max(300).optional(),
  scheduleAt: z.string().min(1).optional(), // datetime-local (Mauritius time), e.g. "2026-07-16T14:30"
  autoReminders: z.boolean().optional(),
});

const REMINDER_DAYS = [3, 7]; // after the due date
const REMINDER_NOTE = "A friendly reminder that this invoice is still outstanding. Please let us know if you have any questions.";

/** The web send sheet's one entry point: send now, or schedule for later, plus
 *  optional auto-reminders on an unpaid invoice. */
export async function deliverDocumentAction(
  input: z.infer<typeof deliverSchema>,
): Promise<{ ok: true; scheduled: boolean; reminders: number; issued?: { number: string; status: string; parts?: number } } | { ok: false; error: string; issued?: { number: string; status: string; parts?: number } }> {
  await requireRole(...WRITE_ROLES);
  const p = deliverSchema.safeParse(input);
  if (!p.success) return { ok: false, error: "Invalid input" };
  const { documentId, channel, to, note, scheduleAt, autoReminders } = p.data;

  const sb = await createClient();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: doc } = await (sb as any)
    .from("documents")
    .select("id, tenant_id, doc_type, status, number, due_date, issue_date")
    .eq("id", documentId)
    .maybeSingle();
  if (!doc) return { ok: false, error: "Document not found." };
  if (!doc.number && doc.doc_type !== "quote") {
    return { ok: false, error: "This invoice is still a draft — issue it at the till first." };
  }
  if (!doc.number && doc.status !== "draft") {
    return { ok: false, error: `This quotation is ${doc.status} and can no longer be sent.` };
  }

  // Normalise / validate the recipient the same way an immediate send would, so
  // a scheduled row can never hold an unsendable address.
  let toAddr = to.trim();
  if (channel === "whatsapp") {
    const { normalizePhoneMU } = await import("@/lib/phone");
    const n = normalizePhoneMU(toAddr);
    if (!n) return { ok: false, error: "That phone number doesn't look right." };
    toAddr = n;
  } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(toAddr)) {
    return { ok: false, error: "That email address doesn't look right." };
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: me } = await sb.auth.getUser();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: appUser } = me?.user
    ? await (sb as any).from("app_users").select("id").eq("auth_user_id", me.user.id).maybeSingle()
    : { data: null };
  const createdBy = appUser?.id ?? null;

  // ── the primary action: schedule for later, or send now ──
  let scheduled = false;
  let issued: { number: string; status: string; parts?: number } | undefined;
  if (scheduleAt) {
    // Interpret the naive datetime-local as Mauritius time (UTC+4, no DST).
    const when = new Date(`${scheduleAt}:00+04:00`);
    if (isNaN(when.getTime())) return { ok: false, error: "That date and time isn't valid." };
    if (when.getTime() <= Date.now() + 30_000) return { ok: false, error: "Pick a time at least a minute in the future." };
    // A draft quote is issued NOW, not when the send fires: the document the customer
    // eventually receives must be the one that was locked when this was queued, and
    // nobody should be able to edit a quote out from under a send already promised.
    // A quote both companies sell splits here into one quote per company (same key and seam as
    // an immediate send), and every one of them is queued.
    let sendIds = [documentId];
    if (!doc.number) {
      try {
        const rows = await issueAcrossCompanies(sb, documentId, { idempotencyKey: `quote-send:${documentId}` });
        issued = { number: rows.map((r) => r.number ?? "").join(" + "), status: rows[0].status, parts: rows.length };
        sendIds = rows.map((r) => r.id);
      } catch (e) {
        return { ok: false, error: `Couldn't issue this quotation to schedule it: ${(e as Error).message}` };
      }
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error } = await (sb as any).from("scheduled_sends").insert(sendIds.map((id) => ({
      tenant_id: doc.tenant_id, document_id: id, channel, to_addr: toAddr,
      note: note ?? null, kind: "send", scheduled_at: when.toISOString(), created_by: createdBy,
    })));
    // Already issued above: say so with the failure, or the builder keeps treating it as a draft.
    if (error) return { ok: false, error: `Couldn't schedule: ${error.message}`, issued };
    scheduled = true;
  } else {
    const { sendDocument } = await import("@/lib/send-document");
    const { headers } = await import("next/headers");
    const host = (await headers()).get("host") ?? "app-carfectionist.com";
    const proto = host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https";
    const r = await sendDocument({ sb, docId: documentId, channel, to, note, origin: `${proto}://${host}` });
    if (!r.ok) return r;
    issued = r.issued;
  }

  // ── optional: auto-reminders on an unpaid invoice ──
  let reminders = 0;
  if (autoReminders && doc.doc_type === "invoice") {
    const baseIso = doc.due_date ?? doc.issue_date;
    const base = baseIso ? new Date(`${baseIso}T09:00:00+04:00`) : null; // 9am Mauritius
    if (base && !isNaN(base.getTime())) {
      const rows = REMINDER_DAYS
        .map((d) => new Date(base.getTime() + d * 86_400_000))
        .filter((when) => when.getTime() > Date.now() + 60_000)
        .map((when) => ({
          tenant_id: doc.tenant_id, document_id: documentId, channel, to_addr: toAddr,
          note: REMINDER_NOTE, kind: "reminder", scheduled_at: when.toISOString(),
          only_if_unpaid: true, created_by: createdBy,
        }));
      if (rows.length > 0) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { error } = await (sb as any).from("scheduled_sends").insert(rows);
        if (!error) reminders = rows.length;
      }
    }
  }

  revalidatePath("/sales");
  revalidatePath(`/sales/${documentId}`);
  return { ok: true, scheduled, reminders, issued };
}

/** Cancel a still-pending scheduled send. */
export async function cancelScheduledSendAction(id: string): Promise<{ ok: true } | { ok: false; error: string }> {
  await requireRole(...WRITE_ROLES);
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { ok: false, error: "Invalid id." };
  const sb = await createClient();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error } = await (sb as any).rpc("cancel_scheduled_send", { p_id: id });
  return error ? { ok: false, error: error.message } : { ok: true };
}

export interface SendContext {
  number: string | null;
  status: string; // draft → the sheet warns that sending issues and locks the quotation
  kind: "quotation" | "invoice" | "credit note" | "document";
  customerName: string;
  customerPhone: string | null;
  customerEmail: string | null;
  replyToNumber: string | null; // the studio's own WhatsApp number (where replies land)
  connected: boolean;
}

const KIND_MAP: Record<string, SendContext["kind"]> = { quote: "quotation", invoice: "invoice", credit_note: "credit note" };

/** Everything the "Send to customer" sheet needs, for a document reached from
 *  anywhere — a list row, the builder, the detail page. */
export async function getSendContextAction(documentId: string): Promise<{ ok: true; ctx: SendContext } | { ok: false; error: string }> {
  await requireRole(...WRITE_ROLES);
  if (!/^[0-9a-f-]{36}$/i.test(documentId)) return { ok: false, error: "Invalid document." };
  const sb = await createClient();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data } = await (sb as any)
    .from("documents")
    .select("doc_type, number, status, customers(name, phone, email)")
    .eq("id", documentId)
    .maybeSingle();
  if (!data) return { ok: false, error: "Document not found." };

  const { isConfigured, probeConnection } = await import("@/lib/whatsapp");
  const connected = isConfigured();
  let replyToNumber: string | null = null;
  if (connected) {
    try {
      const probe = await probeConnection();
      replyToNumber = probe?.phone.ok ? probe.phone.number ?? null : null;
    } catch {
      /* best-effort — the sheet still works without it */
    }
  }

  return {
    ok: true,
    ctx: {
      number: data.number ?? null,
      status: data.status ?? "draft",
      kind: KIND_MAP[data.doc_type] ?? "document",
      customerName: data.customers?.name ?? "",
      customerPhone: data.customers?.phone ?? null,
      customerEmail: data.customers?.email ?? null,
      replyToNumber,
      connected,
    },
  };
}

/** A public, unguessable link to this document's PDF — for the "Share" action
 *  (copy and paste anywhere). Possession of the token is the authorisation. */
export async function publicDocLinkAction(documentId: string): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const ctx = await requireRole(...WRITE_ROLES);
  if (!/^[0-9a-f-]{36}$/i.test(documentId)) return { ok: false, error: "Invalid document." };
  const { docToken } = await import("@/lib/receipt-token");
  const { publicOrigin } = await import("@/lib/public-origin");
  const { headers } = await import("next/headers");
  const host = (await headers()).get("host") ?? "app-carfectionist.com";
  const proto = host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https";
  const origin = publicOrigin(`${proto}://${host}`, ctx.tenantId);
  return { ok: true, url: `${origin}/api/public/doc/${encodeURIComponent(await docToken(documentId))}/pdf` };
}

// ── Archive ───────────────────────────────────────────────────────────────────
// Filing a document away hides it from the working list ONLY. An issued invoice
// is a fiscal record — it keeps its number and still answers to the VAT report,
// the P&L and the statements. Void / credited / declined / expired documents
// archive themselves by derivation; this is for everything else the owner wants
// out of the way.

const ARCHIVE_ROLES = ["owner", "manager"] as const;

async function setArchived(documentId: string, archived: boolean): Promise<ActionResult<null>> {
  await requireRole(...ARCHIVE_ROLES);
  if (!/^[0-9a-f-]{36}$/i.test(documentId)) return { ok: false, error: "Invalid document." };
  const sb = await createClient();

  // Through the RPC, not a table write: `authenticated` holds no update grant on
  // documents (the fiscal lock), and the "don't hide a bill that's still owed"
  // rule lives next to the data where it can't be bypassed.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error } = await (sb as any).rpc("set_document_archived", {
    p_document_id: documentId,
    p_archived: archived,
  });
  if (error) return { ok: false, error: error.message.replace(/^.*?:\s*/, "") };

  revalidatePath("/sales");
  revalidatePath(`/sales/${documentId}`);
  return { ok: true, data: null };
}

// Every export in a "use server" module must be an async function — an arrow
// alias compiles, but Next rejects the module at runtime.
export async function archiveDocumentAction(documentId: string): Promise<ActionResult<null>> {
  return setArchived(documentId, true);
}

export async function restoreDocumentAction(documentId: string): Promise<ActionResult<null>> {
  return setArchived(documentId, false);
}

// ── Owner override ───────────────────────────────────────────────────────────
// The "Ask the owner" dialog's picker. Unlike /api/pos/roster (device-key
// gated, for the tablet's login screen, which has no session yet), a web
// caller already has one — au_select's RLS policy scopes app_users reads to
// the caller's own tenant, so a plain authenticated read is enough.
//
// Cannot filter by pin_hash the way /api/pos/roster does: that route runs on
// the service-role client, which bypasses column grants entirely. `authenticated`
// has INSERT/UPDATE on pin_hash (set_staff_pin needs it) but deliberately no
// SELECT on it at all — confirmed live: `.not("pin_hash","is",null)` here made
// the WHOLE query fail with "permission denied for table app_users", because
// Postgres requires SELECT on any column a query so much as filters by, not
// just ones it projects. So an owner with no PIN set can still appear in this
// list; picking them just surfaces a clean "no_pin" refusal from the RPC
// instead of a wrong PIN — see OwnerOverrideDialog's pinErrorCopy().

export interface ApprovingOwner {
  appUserId: string;
  displayName: string;
}

export async function getApprovingOwnersAction(): Promise<ActionResult<ApprovingOwner[]>> {
  await requireRole(...WRITE_ROLES);
  const sb = await createClient();
  const { data, error } = await sb
    .from("app_users")
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    .select("id, display_name" as any)
    .eq("role", "owner")
    .eq("is_active", true)
    .order("display_name");
  if (error) return { ok: false, error: error.message };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { ok: true, data: ((data ?? []) as any[]).map((o) => ({ appUserId: o.id, displayName: o.display_name })) };
}

// ── Account settlement ───────────────────────────────────────────────────────
// Pays off several of a customer's open invoices in one action: points (if any)
// then a chosen method, walked oldest-first by planSettlement, one record_payment
// call per leg — no new RPC. See docs/superpowers/specs/2026-08-22-account-settlement-design.md.

const settleAccountSchema = z.object({
  customerId: z.string(),
  invoiceIds: z.array(z.string()).min(1),
  pointsAppliedCents: z.number().int().min(0),
  method: z.enum(["cash", "card", "juice", "bank_transfer", "cheque"]),
  tenderedCents: z.number().int().nullable().optional(),
  externalRef: z.string().nullable().optional(),
  settleKey: z.string().min(1),
});

export type SettleAccountResult =
  | { ok: true; settledCount: number; settledCents: number }
  | { ok: false; error: string; settledCount: number; settledCents: number };

export async function settleAccountAction(
  input: z.infer<typeof settleAccountSchema>,
): Promise<SettleAccountResult> {
  await requireRole(...WRITE_ROLES);
  const parsed = settleAccountSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid settlement request.", settledCount: 0, settledCents: 0 };
  const { customerId, invoiceIds, pointsAppliedCents, method, settleKey } = parsed.data;
  const externalRef = parsed.data.externalRef ?? null;
  const sb = await createClient();

  // Never trust the client's copy of what's owed — re-fetch server-side.
  const [open, points] = await Promise.all([getSettleableInvoices(customerId), getCustomerPointsContext(customerId)]);
  const byId = new Map(open.map((inv) => [inv.id, inv]));
  const selected = invoiceIds.map((id) => byId.get(id)).filter((inv): inv is NonNullable<typeof inv> => inv != null);
  if (selected.length !== invoiceIds.length) {
    return { ok: false, error: "One or more selected invoices are no longer open — refresh and try again.", settledCount: 0, settledCents: 0 };
  }

  const totalDueCents = selected.reduce((s, inv) => s + inv.outstandingCents, 0);
  const pointsCapCents = points.pointsEnabled ? Math.min(totalDueCents, pointsValueCents(points.pointsBalance, points.pointValueRupees)) : 0;
  if (pointsAppliedCents > pointsCapCents) {
    return { ok: false, error: "The points applied exceed what's available for this settlement.", settledCount: 0, settledCents: 0 };
  }

  const methodDueCents = totalDueCents - pointsAppliedCents;
  let tenderedCents = parsed.data.tenderedCents ?? null;
  if (methodDueCents > 0) {
    if (method === "cash") {
      tenderedCents = tenderedCents ?? methodDueCents;
      if (tenderedCents < methodDueCents) return { ok: false, error: "Tendered is less than the amount due.", settledCount: 0, settledCents: 0 };
    } else if (method !== "cheque" && !externalRef?.trim()) {
      // A cheque number is optional — card / Juice / bank still cite something outside the till.
      return { ok: false, error: "A card / Juice / bank payment needs a reference.", settledCount: 0, settledCents: 0 };
    }
  }

  const legs = planSettlement(
    selected.map((inv) => ({ id: inv.id, issueDate: inv.issueDate, outstandingCents: inv.outstandingCents })),
    pointsAppliedCents,
    method,
    methodDueCents > 0 ? tenderedCents : null,
  );

  // planSettlement always emits one invoice's legs (points, then method) consecutively —
  // re-group them so a whole invoice's legs succeed together before the next one starts.
  const groups: { invoiceId: string; legs: typeof legs }[] = [];
  for (const leg of legs) {
    const g = groups[groups.length - 1];
    if (g && g.invoiceId === leg.invoiceId) g.legs.push(leg);
    else groups.push({ invoiceId: leg.invoiceId, legs: [leg] });
  }

  // The DESK's till, same as every other web payment — never "any open till".
  const cashSessionId = await backOfficeTillId(sb);
  let settledCount = 0;
  let settledCents = 0;

  for (const group of groups) {
    let groupCents = 0;
    try {
      for (const leg of group.legs) {
        await rpc.recordPayment(sb, {
          invoiceId: leg.invoiceId,
          method: leg.method,
          amount: leg.amountCents / 100,
          tendered: leg.tenderedCents != null ? leg.tenderedCents / 100 : null,
          externalRef: leg.method === "cash" || leg.method === "points" ? null : externalRef?.trim() || null,
          cashSessionId,
          idempotencyKey: `${settleKey}-${leg.invoiceId}-${leg.method}`,
        });
        groupCents += leg.amountCents;
      }
      settledCount += 1;
      settledCents += groupCents;
    } catch (e) {
      const number = byId.get(group.invoiceId)?.number ?? group.invoiceId;
      const partialNote = groupCents > 0 ? ` (${formatMUR(groupCents)} of it already applied to that invoice)` : "";
      revalidatePath("/sales");
      revalidatePath("/contacts");
      revalidatePath("/reports");
      for (const g of groups.slice(0, groups.indexOf(group) + 1)) revalidatePath(`/sales/${g.invoiceId}`);
      return {
        ok: false,
        error: `Settled ${settledCount} of ${selected.length} invoice${selected.length === 1 ? "" : "s"} (${formatMUR(settledCents)}). Failed on ${number}${partialNote}: ${(e as Error).message}`,
        settledCount,
        settledCents,
      };
    }
  }

  revalidatePath("/sales");
  revalidatePath("/contacts");
  revalidatePath("/reports");
  for (const inv of selected) revalidatePath(`/sales/${inv.id}`);
  return { ok: true, settledCount, settledCents };
}

// ── A two-company sale (tyre centre): one payment across its bills ────────────────────────────
const checkoutPaymentSchema = z.object({
  invoiceIds: z.array(z.string().uuid()).min(2).max(6),
  method: z.enum(["cash", "card", "juice", "bank_transfer", "cheque"]),
  amountCents: z.number().int().positive(),
  tenderedCents: z.number().int().nullable().optional(),
  externalRef: z.string().max(120).nullable().optional(),
  // "proportional", or the company whose bill is filled first (owner's rule for part payments).
  allocation: z.union([z.literal("proportional"), z.string().uuid()]),
  idempotencyKey: z.string().max(80).nullable().optional(),
});

/** Collect for the whole sale: record_checkout_payment spreads one payment across every
 *  company's open bill in one transaction, on the desk's till (never "any open till"). */
export async function recordCheckoutPaymentAction(
  input: z.infer<typeof checkoutPaymentSchema>,
): Promise<ActionResult<rpc.PaymentGroupRow>> {
  await requireRole(...WRITE_ROLES);
  const p = checkoutPaymentSchema.safeParse(input);
  if (!p.success) return { ok: false, error: "Invalid payment" };
  const sb = await createClient();
  const cashSessionId: string = await backOfficeTillId(sb);
  try {
    const group = await rpc.recordCheckoutPayment(sb, {
      invoiceIds: p.data.invoiceIds,
      method: p.data.method,
      amount: p.data.amountCents / 100,
      tendered: p.data.method === "cash" && p.data.tenderedCents != null ? p.data.tenderedCents / 100 : null,
      externalRef: p.data.externalRef?.trim() || null,
      cashSessionId,
      allocation: p.data.allocation,
      idempotencyKey: p.data.idempotencyKey ?? null,
    });
    for (const id of p.data.invoiceIds) revalidatePath(`/sales/${id}`);
    revalidatePath("/sales");
    return { ok: true, data: group };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

/** Send every bill of a two-company sale to the customer, one after the other (each company's
 *  own PDF). Stops at the first failure and says which bill it was. */
export async function sendCheckoutBillsAction(input: {
  documentIds: string[];
  channel: "email" | "whatsapp";
  to: string;
}): Promise<{ ok: true; sent: number } | { ok: false; error: string; sent: number }> {
  await requireRole(...WRITE_ROLES);
  const ids = z.array(z.string().uuid()).min(1).max(6).safeParse(input.documentIds);
  if (!ids.success) return { ok: false, error: "Invalid input", sent: 0 };
  let sent = 0;
  for (const documentId of ids.data) {
    const r = await sendDocumentAction({ documentId, channel: input.channel, to: input.to });
    if (!r.ok) return { ok: false, error: r.error, sent };
    sent += 1;
  }
  return { ok: true, sent };
}
