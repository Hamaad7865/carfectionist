import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./database.types";
import type { RichDoc } from "@/lib/rich/types";

/**
 * The numbering / MRA seam. Every money-path write flows through one of these
 * typed wrappers; callers never format numbers or touch the RPC names directly.
 * Money crosses this boundary in rupees (DB numeric(12,2)); the client keeps
 * integer cents above it.
 */
type Client = SupabaseClient<Database>;

export interface RpcDraftLine {
  product_id: string | null;
  /** Which car this charge is for; null on a line that is not about a car. */
  vehicle_id: string | null;
  title: string;
  description: string | null;          // flat-text mirror of description_richtext
  description_richtext: RichDoc | null;
  unit_label: string | null;           // free word beside qty, e.g. "panels"
  qty: number;
  unit_price: number; // rupees
  discount_pct: number;
  discount_kind: "percent" | "amount";
  discount_amount: number; // rupees, VAT-inclusive
  vat_rate: number; // percent
  sort_order: number;
  line_kind: "service" | "product" | null; // stated on an ad-hoc line; null defers to products.kind
  price_includes_vat: boolean; // unit_price IS the typed gross; the DB extracts the VAT (20260812000020)
  /** A hand-typed line's company, as picked (20261130000010). Ignored on a catalogue line. */
  legal_entity_id?: string | null;
}

export interface RpcDraftDoc {
  id?: string | null;
  doc_type: "quote" | "invoice";
  customer_id: string | null;
  vehicle_id: string | null;
  template_id: string | null;
  template_overrides: Record<string, unknown>;
  valid_until: string | null;
  due_date: string | null;
  origin: "standalone" | "from_job";
  comment?: string | null;
  discount_kind: "percent" | "amount" | null;
  discount_value: number; // percent 0..100, or rupees (VAT-inclusive) for 'amount'
  discount_reason: string | null; // why a discount reaching a service/carwash allowance was given
}

export interface DocumentRow {
  id: string;
  doc_type: string;
  status: string;
  number: string | null;
  subtotal_excl: string;
  vat_total: string;
  total_incl: string;
  amount_paid: string;
  revision: number;
  customer_id: string | null;
  source_document_id: string | null;
  issued_at: string | null;
  /** The issuing company (legal_entities). A draft follows its lines (app.draft_follows_lines). */
  legal_entity_id?: string | null;
}

export interface PaymentRow {
  id: string;
  document_id: string;
  method: string;
  amount: string;
  tendered: string | null;
  change_given: string | null;
  external_ref: string | null;
}

async function callRpc<T>(sb: Client, fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await sb.rpc(fn as never, args as never);
  if (error) throw new Error(error.message);
  return data as T;
}

export const saveDraft = (sb: Client, doc: RpcDraftDoc, lines: RpcDraftLine[], expectedRev: number | null) =>
  callRpc<DocumentRow>(sb, "save_draft", { p_doc: doc, p_lines: lines, p_expected_rev: expectedRev });

export const issueDocument = (
  sb: Client,
  documentId: string,
  stockLocationId: string | null = null,
  idempotencyKey: string | null = null,
  // The service that rang this ticket. Without it the sale is money with no till, and the
  // cash-up cannot say which service it belongs to.
  sessionId: string | null = null,
) =>
  callRpc<DocumentRow>(sb, "issue_document", {
    p_document_id: documentId,
    p_stock_location_id: stockLocationId,
    p_idempotency_key: idempotencyKey,
    p_session_id: sessionId,
  });

/** One company's own bill discount at a two-company checkout (owner rule: discounts are per
 *  company only). Amount is VAT-inclusive rupees, as save_draft takes it. */
export interface CheckoutDiscount {
  legal_entity_id: string;
  discount_kind: "percent" | "amount" | null;
  discount_value: number;
  discount_reason: string | null;
}

/** Issue a draft as ONE invoice per issuing company (20261123000010). A one-company draft is
 *  exactly issue_document under the same key; a two-company one returns the tyre bill (which
 *  keeps the draft's id) then the others in company order, linked by checkout_group_id. */
export const issueCheckout = (
  sb: Client,
  documentId: string,
  stockLocationId: string | null = null,
  idempotencyKey: string | null = null,
  sessionId: string | null = null,
  discounts: CheckoutDiscount[] | null = null,
) =>
  callRpc<CheckoutDocumentRow[]>(sb, "issue_checkout", {
    p_document_id: documentId,
    p_stock_location_id: stockLocationId,
    p_idempotency_key: idempotencyKey,
    p_session_id: sessionId,
    p_discounts: discounts,
  });

export interface CheckoutDocumentRow extends DocumentRow {
  legal_entity_id: string | null;
  checkout_group_id: string | null;
}

/** What issue_checkout WOULD produce for this draft, changing nothing: one row per company on its
 *  lines, with the id its document has (or will have). One row = nothing to split. */
export const checkoutDocumentIds = (sb: Client, documentId: string) =>
  callRpc<{ legal_entity_id: string; document_id: string }[]>(sb, "checkout_document_ids", { p_document_id: documentId });

/** "Two quotes": a draft spanning companies becomes one draft per company (nothing issued). */
export const splitDocumentByCompany = (sb: Client, documentId: string) =>
  callRpc<CheckoutDocumentRow[]>(sb, "split_document_by_company", { p_document_id: documentId });

export interface PaymentGroupRow {
  id: string;
  invoice_ids: string[];
  payment_ids: string[];
  method: string;
  amount: string;
  tendered: string | null;
  change_given: string | null;
  allocation: string;
}

export interface RecordCheckoutPaymentArgs {
  invoiceIds: string[];
  method: "cash" | "card" | "juice" | "bank_transfer" | "cheque" | "points";
  amount: number; // rupees
  tendered?: number | null; // cash only: what was handed over, for the whole payment
  externalRef?: string | null;
  cashSessionId: string;
  /** "proportional", or the id of the company whose bill is filled first. Paying everything
   *  owed needs no choice. */
  allocation?: string;
  idempotencyKey?: string | null;
}

/** One payment across a customer's open invoices (one per company), in one transaction. */
export const recordCheckoutPayment = (sb: Client, a: RecordCheckoutPaymentArgs) =>
  callRpc<PaymentGroupRow>(sb, "record_checkout_payment", {
    p_invoice_ids: a.invoiceIds,
    p_method: a.method,
    p_amount: a.amount,
    p_tendered: a.tendered ?? null,
    p_external_ref: a.externalRef ?? null,
    p_cash_session_id: a.cashSessionId,
    p_allocation: a.allocation ?? "proportional",
    p_idempotency_key: a.idempotencyKey ?? null,
  });

/** Walk back every part of one checkout payment, all or nothing (owner/manager). */
export const reverseCheckoutPayment = (sb: Client, paymentGroupId: string, reason: string, sessionId: string | null = null) =>
  callRpc<PaymentRow[]>(sb, "reverse_checkout_payment", {
    p_payment_group_id: paymentGroupId,
    p_reason: reason,
    p_session_id: sessionId,
  });

/** An issuing company's editable fields, named as the legal_entities columns (Settings → Companies). */
export interface LegalEntityInput {
  id?: string | null;
  legal_name: string;
  trading_name?: string | null;
  brn?: string | null;
  vat_registered: boolean;
  vat_number?: string | null;
  vat_rate?: number | null;
  address?: string | null;
  phone?: string | null;
  email?: string | null;
  bank_account_name?: string | null;
  bank_account_number?: string | null;
  bank_name?: string | null;
  receipt_header_text?: string | null;
  receipt_footer_text?: string | null;
  quote_prefix: string;
  invoice_prefix: string;
  credit_note_prefix: string;
  quote_next_number?: number | null;
  invoice_next_number?: number | null;
  credit_note_next_number?: number | null;
  is_active?: boolean | null;
}

/** Add or edit a non-default company (owner). The database fixes numbering and VAT status once
 *  the company has issued anything, and refuses the default company (Business profile edits it). */
export const saveLegalEntity = (sb: Client, input: LegalEntityInput) =>
  callRpc<{ id: string }>(sb, "save_legal_entity", { p: input });

export const convertQuoteToInvoice = (sb: Client, quoteId: string) =>
  callRpc<DocumentRow>(sb, "convert_quote_to_invoice", { p_quote_id: quoteId });

export const reviseQuote = (sb: Client, quoteId: string) =>
  callRpc<DocumentRow>(sb, "revise_quote", { p_quote_id: quoteId });

/**
 * Bills raised somewhere on this document's REVISION LINE that no job owns.
 *
 * A quote accepted at the counter is billed and issued on the spot; revise it and
 * that bill hangs off the superseded quote, where neither the revision's page nor
 * the job can see it — still counted as revenue, still an open receivable, its
 * stock already off the shelf. The RPC walks source_document_id all the way back,
 * because a revision can itself be revised (migration 20260909000010).
 *
 * Empty for almost every document; a row means something needs voiding or crediting.
 */
export interface SupersededBillRow {
  id: string;
  number: string | null;
  status: string;
  total_incl: number | string;
  amount_paid: number | string;
  issued_at: string | null;
  quote_id: string | null;
  quote_number: string | null;
}

export const supersededBills = (sb: Client, documentId: string) =>
  callRpc<SupersededBillRow[]>(sb, "superseded_bills", { p_document_id: documentId });

export const duplicateDocument = (sb: Client, id: string) =>
  callRpc<DocumentRow>(sb, "duplicate_document", { p_id: id });

export const createDocumentFromJob = (sb: Client, jobId: string, docType: "quote" | "invoice") =>
  callRpc<DocumentRow>(sb, "create_document_from_job", { p_job_id: jobId, p_doc_type: docType });

export interface CreateJobArgs {
  customerId?: string | null;
  newCustomerName?: string | null;
  newCustomerPhone?: string | null;
  vehicleId?: string | null;
  newVehiclePlate?: string | null;
  newVehicleMake?: string | null;
  service?: string | null;
  technicianId?: string | null;
  department?: string | null;
  checklist: unknown;
}
export interface CreateIntakeQuoteArgs {
  customerId?: string | null;
  newCustomerName?: string | null;
  newCustomerPhone?: string | null;
  vehicleId?: string | null;
  newVehiclePlate?: string | null;
  newVehicleMake?: string | null;
  service?: string | null;
  markers: unknown;
  photos: unknown;
}
export const createIntakeQuote = (sb: Client, a: CreateIntakeQuoteArgs) =>
  callRpc<DocumentRow>(sb, "create_intake_quote", {
    p_customer_id: a.customerId ?? null,
    p_new_customer_name: a.newCustomerName ?? null,
    p_new_customer_phone: a.newCustomerPhone ?? null,
    p_vehicle_id: a.vehicleId ?? null,
    p_new_vehicle_plate: a.newVehiclePlate ?? null,
    p_new_vehicle_make: a.newVehicleMake ?? null,
    p_service: a.service ?? null,
    p_markers: a.markers,
    p_photos: a.photos,
  });
export const createJobFromDocument = (sb: Client, documentId: string) =>
  callRpc<{ id: string }>(sb, "create_job_from_document", { p_document_id: documentId });

/** Accept a quote → issue+accept it and spawn the linked job in one txn.
 *  Idempotent: a re-click returns the same job (same RPC the Android POS uses). */
export const convertQuoteToJob = (sb: Client, quoteId: string) =>
  callRpc<{ id: string }>(sb, "convert_quote_to_job", { p_quote_id: quoteId, p_technician_id: null, p_scheduled_at: null });

export interface ImportReport {
  inserted: number;
  updated: number;
  skipped: number;
  stock_adjusted?: number;
  /** Products whose brand / tyre size the import set (set by the web action, not the RPC). */
  attrs_set?: number;
  errors: { name?: string; sku?: string; error: string }[];
}
export const importCustomers = (sb: Client, rows: unknown[], dryRun: boolean) =>
  callRpc<ImportReport>(sb, "import_customers", { p_rows: rows, p_dry_run: dryRun });
/** `pricesInclVat`: true = the sheet's prices include VAT (stored net), false = they are net (stored as
 *  typed), omitted/null = the shop's own setting (business_settings.prices_vat_exclusive). */
export const importProducts = (sb: Client, rows: unknown[], dryRun: boolean, pricesInclVat?: boolean | null) =>
  callRpc<ImportReport>(sb, "import_products", {
    p_rows: rows,
    p_dry_run: dryRun,
    ...(typeof pricesInclVat === "boolean" ? { p_prices_incl_vat: pricesInclVat } : {}),
  });

export const createJob = (sb: Client, a: CreateJobArgs) =>
  callRpc<{ id: string }>(sb, "create_job", {
    p_customer_id: a.customerId ?? null,
    p_new_customer_name: a.newCustomerName ?? null,
    p_new_customer_phone: a.newCustomerPhone ?? null,
    p_vehicle_id: a.vehicleId ?? null,
    p_new_vehicle_plate: a.newVehiclePlate ?? null,
    p_new_vehicle_make: a.newVehicleMake ?? null,
    p_service: a.service ?? null,
    p_technician_id: a.technicianId ?? null,
    p_department: a.department ?? null,
    p_checklist: a.checklist,
  });

export const convertAppointmentToJob = (
  sb: Client,
  appointmentId: string,
  startNow: boolean,
  checklist: unknown,
) =>
  callRpc<{ id: string }>(sb, "convert_appointment_to_job", {
    p_appointment_id: appointmentId,
    p_start_now: startNow,
    p_checklist: checklist,
  });

export interface RecordPaymentArgs {
  invoiceId: string;
  method: "cash" | "card" | "juice" | "bank_transfer" | "cheque" | "points";
  amount: number; // rupees
  tendered?: number | null;
  externalRef?: string | null;
  cashSessionId?: string | null;
  idempotencyKey?: string | null;
}

export const recordPayment = (sb: Client, a: RecordPaymentArgs) =>
  callRpc<PaymentRow>(sb, "record_payment", {
    p_invoice_id: a.invoiceId,
    p_method: a.method,
    p_amount: a.amount,
    p_tendered: a.tendered ?? null,
    p_external_ref: a.externalRef ?? null,
    p_cash_session_id: a.cashSessionId ?? null,
    p_idempotency_key: a.idempotencyKey ?? null,
  });

/** The car leaves ON ACCOUNT: delivers the bill's READY job, records no money — the
 *  invoice stays outstanding (the customer's receivable). Same RPC the tablet uses. */
export const deliverOnAccount = (sb: Client, invoiceId: string) =>
  callRpc<boolean>(sb, "deliver_on_account", { p_invoice_id: invoiceId });

/** Walk back a mistaken on-account handover: job returns to READY, the bill stays open. */
export const undoOnAccount = (sb: Client, invoiceId: string) =>
  callRpc<boolean>(sb, "undo_on_account", { p_invoice_id: invoiceId });

export const voidQuote = (sb: Client, id: string, reason: string) =>
  callRpc<DocumentRow>(sb, "void_quote", { p_quote_id: id, p_reason: reason });

/** void_document() refuses anything that isn't an invoice — an accepted quote
 *  voids through its sibling void_quote instead (same "no live job / no live
 *  invoice" refusals). Routing on doc_type here means the ONE void button on
 *  the sales page works for either document type without knowing which RPC to call. */
export const voidDocument = async (sb: Client, id: string, reason: string) => {
  const { data } = await sb.from("documents").select("doc_type").eq("id", id).maybeSingle();
  if (data?.doc_type === "quote") return voidQuote(sb, id, reason);
  return callRpc<DocumentRow>(sb, "void_document", { p_id: id, p_reason: reason });
};

/** The only correction path for a mis-recorded amount or method: a negative
 *  mirror payment + audit entry, never an edit-in-place (owner/manager only,
 *  same RPC the tablet uses). A credit note is NOT a substitute — it is
 *  one-shot, full-invoice and auto-restocking. */
export const reversePayment = (sb: Client, paymentId: string, reason: string | null = null) =>
  callRpc<PaymentRow>(sb, "reverse_payment", { p_payment_id: paymentId, p_reason: reason });

export interface ChangePaymentMethodArgs {
  paymentId: string;
  newMethod: "cash" | "card" | "juice" | "bank_transfer" | "cheque";
  newExternalRef?: string | null;
  /** Cash target only: what the customer handed over (rupees). Null ⇒ exact. */
  newTendered?: number | null;
  cashSessionId?: string | null;
  idempotencyKey?: string | null;
}

/** Correct a recorded payment's METHOD for the same amount on the same bill:
 *  one transaction inserts the negative mirror + the new line, nets to zero.
 *  Cashier-allowed; the server enforces owner/manager only when changing AWAY
 *  from cash. Not for `points`/`credit`, not for changing the amount. */
export const changePaymentMethod = (sb: Client, a: ChangePaymentMethodArgs) =>
  callRpc<PaymentRow>(sb, "change_payment_method", {
    p_payment_id: a.paymentId,
    p_new_method: a.newMethod,
    p_new_external_ref: a.newExternalRef ?? null,
    p_new_tendered: a.newTendered ?? null,
    p_session_id: a.cashSessionId ?? null,
    p_idempotency_key: a.idempotencyKey ?? null,
  });

/** Sign off the price WITHOUT putting a car on the board — same accept_quote
 *  RPC as the tablet's "signed, come back later" choice. Use convertQuoteToJob
 *  when the work starts today. */
/** [agreedVia] records a customer who agreed without the pad — the quote was sent to
 *  them, so the answer comes back by the same route. The acceptance record carries the
 *  channel and their name in place of a drawn signature. */
export const acceptQuote = (sb: Client, quoteId: string, agreedVia: string | null = null, name: string | null = null) =>
  callRpc<DocumentRow>(sb, "accept_quote", {
    p_quote_id: quoteId,
    p_signature: agreedVia ? { via: agreedVia, ...(name ? { name } : {}) } : null,
  });

/** The customer turned it down. A lost sale, countable — not cancelled paperwork. */
export const declineQuote = (sb: Client, quoteId: string, reason: string | null = null) =>
  callRpc<DocumentRow>(sb, "decline_quote", { p_quote_id: quoteId, p_reason: reason });

export const createCreditNote = (sb: Client, invoiceId: string, restock: boolean, location: string | null = null, sessionId: string | null = null) =>
  // sessionId = the till the refund is booked to: a paid invoice's credit note writes
  // negative payment mirrors there so the drawer count and the Z see the money leave.
  callRpc<DocumentRow>(sb, "create_and_issue_credit_note", { p_invoice_id: invoiceId, p_stock_location_id: location, p_restock: restock, p_session_id: sessionId });

// ── Operations (migration 0004) ──────────────────────────────────────────────
export const completeJob = (sb: Client, jobId: string, consumptions: { product_id: string; qty: number }[], location: string | null = null) =>
  callRpc<unknown>(sb, "complete_job", { p_job_id: jobId, p_location: location, p_consumptions: consumptions });

export const openCashSession = (sb: Client, deviceId: string, openingFloat: number) =>
  callRpc<{ id: string }>(sb, "open_cash_session", { p_device_id: deviceId, p_opening_float: openingFloat });

/** The desk's till, always on today: reuses the open back-office session, or rolls a
 *  stale one forward (quiet close + fresh open) so a back-office sale never trips the
 *  stale-till guard. See migration 20260814000010. */
export const backOfficeTill = (sb: Client) =>
  callRpc<{ id: string }>(sb, "back_office_till", {});

export const closeCashSession = (sb: Client, id: string, closingCount: number) =>
  callRpc<{ id: string; variance: string }>(sb, "close_cash_session", { p_id: id, p_closing_count: closingCount });

/**
 * Close a till the Cashmag way: counts the drawer, freezes the Z (which now lists
 * EVERY session of the day, open ones marked provisional) and banks the ticked
 * methods. The web desk has no remit tick UI, so it banks nothing — everything
 * carries on to the next service, exactly like the old close path did.
 */
export const closeService = (sb: Client, sessionId: string, countedCash: number, remit: string[] = [], note: string | null = null) =>
  callRpc<{ id: string; number: string }>(sb, "close_service", {
    p_session_id: sessionId,
    p_counted_cash: countedCash,
    p_remit: remit,
    p_note: note,
  });

/**
 * Unseals today's trading day so a late customer can still be served. Owner/manager only,
 * and the reason lands on the day's audit trail.
 *
 * Takes no day id on purpose: the server resolves "today" from the Mauritius calendar, so
 * neither a browser's clock nor the DB's UTC date can pick yesterday and quietly bring a
 * sealed Z back to life.
 */
export const reopenToday = (sb: Client, reason: string) =>
  callRpc<{ id: string; business_date: string; status: string; reopened_count: number }>(
    sb, "reopen_today", { p_reason: reason },
  );

export const dispatchTransfer = (sb: Client, id: string) =>
  callRpc<{ id: string }>(sb, "dispatch_transfer", { p_id: id });

export const receiveTransfer = (sb: Client, id: string, lines: { line_id: string; qty_received: number }[]) =>
  callRpc<{ id: string }>(sb, "receive_transfer", { p_id: id, p_lines: lines });

export const receivePurchaseOrder = (sb: Client, id: string, location: string | null, lines: { line_id: string; qty: number }[]) =>
  callRpc<{ id: string }>(sb, "receive_purchase_order", { p_id: id, p_location: location, p_lines: lines });

/** A manual stock movement (INSERT-only ledger). Owner only unless an owner approval is attached. */
export const recordStockAdjustment = (sb: Client, productId: string, locationId: string, qty: number, note: string) =>
  callRpc<string>(sb, "record_stock_adjustment", { p_product_id: productId, p_location_id: locationId, p_qty: qty, p_note: note });

export interface SupplierInvoiceConfirmationLine {
  line_id: string;
  product_id: string | null;
  apply_cost: boolean;
}

export interface ConfirmedSupplierInvoice {
  id: string;
  supplier_id: string;
  expense_id: string;
  status: "confirmed";
  document_type: string | null;
  confirmed_at: string;
}

/** Review is durable before this seam is crossed. The RPC re-reads every cost and
 * performs aliases, history, product costs, and the due expense in one transaction. */
export const confirmSupplierInvoice = (
  sb: Client,
  invoiceId: string,
  supplierId: string,
  lines: SupplierInvoiceConfirmationLine[],
) =>
  callRpc<ConfirmedSupplierInvoice>(sb, "confirm_supplier_invoice", {
    p_invoice_id: invoiceId,
    p_supplier_id: supplierId,
    p_lines: lines,
  });

// ── Point of Sale module (migration 20260711000004) ──────────────────────────
export interface DeviceRow {
  id: string;
  device_code: string;
  display_name: string | null;
  model: string | null;
  app_version: string | null;
  is_active: boolean;
  takes_payments: boolean;
  first_seen: string;
  last_seen: string;
}

export const renameDevice = (sb: Client, deviceId: string, name: string) =>
  callRpc<DeviceRow>(sb, "rename_device", { p_device_id: deviceId, p_name: name });

export const setDeviceActive = (sb: Client, deviceId: string, active: boolean) =>
  callRpc<DeviceRow>(sb, "set_device_active", { p_device_id: deviceId, p_active: active });

export const setDeviceTakesPayments = (sb: Client, deviceId: string, takes: boolean) =>
  callRpc<DeviceRow>(sb, "set_device_takes_payments", { p_device_id: deviceId, p_takes: takes });

/** Make `oldDeviceId` an earlier code of `deviceId` (same tablet, new code). */
export const linkDevice = (sb: Client, oldDeviceId: string, deviceId: string) =>
  callRpc<DeviceRow>(sb, "link_device", { p_old_device_id: oldDeviceId, p_device_id: deviceId });

/** Undo a wrong link: the earlier code stands as its own (inactive) device again. */
export const unlinkDevice = (sb: Client, deviceId: string) =>
  callRpc<DeviceRow>(sb, "unlink_device", { p_device_id: deviceId });

export const closePeriod = (sb: Client, period: string) =>
  callRpc<{ id: string; period: string; totals: unknown }>(sb, "close_period", { p_period: period });

export interface TillMovementRow {
  id: string;
  cash_session_id: string;
  amount: string; // negative = cash out
  reason: string;
  created_at: string;
}

export const recordTillCashOut = (sb: Client, sessionId: string, amount: number, reason: string, idempotencyKey: string | null = null) =>
  callRpc<TillMovementRow>(sb, "record_till_cash_out", {
    p_session_id: sessionId,
    p_amount: amount,
    p_reason: reason,
    p_idempotency_key: idempotencyKey,
  });

export interface StockLocationRow {
  id: string;
  name: string;
  is_default: boolean;
  is_sales_floor: boolean;
  is_active: boolean;
}

/** Create (id null) or update a location. Null flags mean "leave alone", so a
 *  rename can't accidentally hand over the default. The RPC owns the rules —
 *  one default, one sales floor, no switching off stock that's still there. */
export const saveStockLocation = (
  sb: Client,
  input: { id?: string | null; name: string; isDefault?: boolean | null; isSalesFloor?: boolean | null; isActive?: boolean | null },
) =>
  callRpc<StockLocationRow>(sb, "save_stock_location", {
    p_id: input.id ?? null,
    p_name: input.name,
    p_is_default: input.isDefault ?? null,
    p_is_sales_floor: input.isSalesFloor ?? null,
    p_is_active: input.isActive ?? null,
  });

export const deleteStockLocation = (sb: Client, id: string) =>
  callRpc<void>(sb, "delete_stock_location", { p_id: id });

export interface WorkPlaceRow {
  id: string;
  tenant_id: string;
  name: string;
  sort_order: number;
}

export const saveWorkPlace = (sb: Client, input: { id?: string | null; name: string }) =>
  callRpc<WorkPlaceRow>(sb, "save_work_place", {
    p_id: input.id ?? null,
    p_name: input.name,
  });

export const deleteWorkPlace = (sb: Client, id: string) =>
  callRpc<boolean>(sb, "delete_work_place", { p_id: id });
