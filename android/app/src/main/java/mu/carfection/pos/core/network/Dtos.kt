package mu.carfection.pos.core.network

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement

/**
 * DTOs hand-mirrored from the shared Postgres schema (no Kotlin generator exists;
 * drift is caught in review + the shared VAT test vectors). Numerics arrive as
 * JSON numbers → Double, converted to cents at the repository boundary.
 */

@Serializable
data class ProductDto(
    val id: String,
    val name: String,
    val kind: String,
    @SerialName("selling_price") val sellingPrice: FlexDouble,
    @SerialName("vat_rate") val vatRate: FlexDouble? = null,
    val barcode: String? = null,
    @SerialName("is_stocked") val isStocked: Boolean = false,
    val category: String? = null,
    @SerialName("low_stock_threshold") val lowStockThreshold: FlexDouble? = null,
    // product-photos is a PUBLIC bucket (see the web's productPhotoUrl) — this is a bare object
    // path, and the full URL is built locally so it survives being cached offline unsigned.
    @SerialName("photo_path") val photoPath: String? = null,
    // 'inherit' | 'none' | 'carwash' | 'free' — how much of this line may be discounted.
    // See core/money/Allowance.kt#policyOf, the tablet's mirror of app.document_discount_limits.
    @SerialName("discount_policy") val discountPolicy: String = "inherit",
    // True: selling_price IS the VAT-inclusive shelf price exactly as typed (20260812000030).
    @SerialName("price_includes_vat") val priceIncludesVat: Boolean = false,
    // The company that sells it, on a shop with several (null = the main company).
    @SerialName("legal_entity_id") val legalEntityId: String? = null,
    // Brand + tyre size (20261127000010).
    val brand: String? = null,
    @SerialName("tyre_width") val tyreWidth: Int? = null,
    @SerialName("tyre_profile") val tyreProfile: Int? = null,
    @SerialName("tyre_rim") val tyreRim: FlexDouble? = null,
    @SerialName("tyre_load_index") val tyreLoadIndex: String? = null,
    @SerialName("tyre_speed_rating") val tyreSpeedRating: String? = null,
)

@Serializable
data class CustomerDto(
    val id: String,
    val name: String,
    val phone: String? = null,
    val email: String? = null,
    // The ledger's fast read (customer_points_ledger via app.apply_points_delta, 20260811000020).
    // Synced like every other field here — the payment pad reads it straight off the cache.
    @SerialName("points_balance") val pointsBalance: Int = 0,
)

@Serializable
data class VehicleDto(
    val id: String,
    val plate: String,
    val make: String? = null,
    val model: String? = null,
    @SerialName("color") val colour: String? = null,
    val category: String? = null,
)

@Serializable
data class NewVehicleDto(
    @SerialName("tenant_id") val tenantId: String,
    @SerialName("customer_id") val customerId: String,
    val plate: String,
    val make: String? = null,
    val model: String? = null,
    @SerialName("color") val colour: String? = null,
    val category: String? = null,
)

@Serializable
data class AppointmentDto(
    val id: String,
    @SerialName("customer_id") val customerId: String,
    @SerialName("vehicle_id") val vehicleId: String,
    val service: String? = null,
    val department: String? = null,
    @SerialName("technician_id") val technicianId: String? = null,
    @SerialName("scheduled_at") val scheduledAt: String,
    @SerialName("duration_minutes") val durationMinutes: Int? = null,
    val status: String = "scheduled",
    val notes: String? = null,
    @SerialName("job_id") val jobId: String? = null,
    @SerialName("aligned_on") val alignedOn: String? = null,
    @SerialName("aligned_at_km") val alignedAtKm: Int? = null,
    @SerialName("next_at_km") val nextAtKm: Int? = null,
    @SerialName("created_at") val createdAt: String? = null,
    @SerialName("updated_at") val updatedAt: String? = null,
    val customers: JobCustomerDto? = null,
    val vehicles: JobVehicleDto? = null,
    val technician: JobTechDto? = null,
)

@Serializable
data class AppointmentUpdateDto(
    @SerialName("customer_id") val customerId: String,
    @SerialName("vehicle_id") val vehicleId: String,
    val service: String? = null,
    val department: String? = null,
    @SerialName("technician_id") val technicianId: String? = null,
    @SerialName("scheduled_at") val scheduledAt: String,
    @SerialName("duration_minutes") val durationMinutes: Int? = null,
    val notes: String? = null,
    @SerialName("aligned_on") val alignedOn: String? = null,
    @SerialName("aligned_at_km") val alignedAtKm: Int? = null,
    @SerialName("next_at_km") val nextAtKm: Int? = null,
)

@Serializable
data class NewAppointmentDto(
    @SerialName("tenant_id") val tenantId: String,
    @SerialName("customer_id") val customerId: String,
    @SerialName("vehicle_id") val vehicleId: String,
    val service: String? = null,
    val department: String? = null,
    @SerialName("technician_id") val technicianId: String? = null,
    @SerialName("scheduled_at") val scheduledAt: String,
    @SerialName("duration_minutes") val durationMinutes: Int? = null,
    val status: String = "scheduled",
    val notes: String? = null,
    @SerialName("aligned_on") val alignedOn: String? = null,
    @SerialName("aligned_at_km") val alignedAtKm: Int? = null,
    @SerialName("next_at_km") val nextAtKm: Int? = null,
    @SerialName("created_by") val createdBy: String? = null,
)

@Serializable
internal data class LegacyAppointmentUpdateDto(
    @SerialName("customer_id") val customerId: String,
    @SerialName("vehicle_id") val vehicleId: String,
    val service: String? = null,
    val department: String? = null,
    @SerialName("technician_id") val technicianId: String? = null,
    @SerialName("scheduled_at") val scheduledAt: String,
    @SerialName("duration_minutes") val durationMinutes: Int? = null,
    val notes: String? = null,
)

@Serializable
internal data class LegacyNewAppointmentDto(
    @SerialName("tenant_id") val tenantId: String,
    @SerialName("customer_id") val customerId: String,
    @SerialName("vehicle_id") val vehicleId: String,
    val service: String? = null,
    val department: String? = null,
    @SerialName("technician_id") val technicianId: String? = null,
    @SerialName("scheduled_at") val scheduledAt: String,
    @SerialName("duration_minutes") val durationMinutes: Int? = null,
    val status: String = "scheduled",
    val notes: String? = null,
    @SerialName("created_by") val createdBy: String? = null,
)

@Serializable
data class JobRow(val id: String)

@Serializable data class SavedDoc(
    val id: String,
    val number: String? = null,
    val status: String? = null,
    // Set when the server priced this document from a quote. Its presence is the only
    // trustworthy answer to "was this bill already priced?" — the client must not decide.
    @SerialName("source_document_id") val sourceDocumentId: String? = null,
    // What the document comes to as it stands — the quote screen shows the running bill.
    @SerialName("total_incl") val totalIncl: FlexDouble = 0.0,
    // The draft's company as stored: a draft follows its lines' company (app.draft_follows_lines),
    // and a hand-typed line is stamped with it on the next save (app.lines_stamp_entity).
    @SerialName("legal_entity_id") val legalEntityId: String? = null,
)

/**
 * A bill left standing on a quotation's REVISION LINE: raised from a quote this one
 * replaced, and attached to no job — so neither the revision's screen nor the board
 * has ever shown it, while it is still counted as revenue and still owed.
 *
 * Almost always empty. A row means the same goods are about to be charged twice, and
 * the bill needs voiding (unpaid) or crediting (paid) before this quote is billed.
 * Read from the superseded_bills RPC — migration 20260909000010.
 */
@Serializable data class SupersededBill(
    val id: String,
    val number: String? = null,
    val status: String,
    @SerialName("total_incl") val totalIncl: FlexDouble = 0.0,
    @SerialName("amount_paid") val amountPaid: FlexDouble = 0.0,
    @SerialName("quote_number") val quoteNumber: String? = null,
) {
    /** Money has changed hands: only a credit note is an honest correction. */
    val paid: Boolean get() = amountPaid > 0.0
}

/**
 * The column list fetchQuoteLines() asks PostgREST for. Lives beside the DTO so the
 * two are read together — they must agree, and QuoteLineColumnsTest enforces it.
 */
const val QUOTE_LINE_COLUMNS: String =
    "product_id, vehicle_id, title, description, description_richtext, unit_label, " +
        "qty, unit_price, discount_pct, discount_kind, discount_amount, vat_rate, line_kind, price_includes_vat, legal_entity_id"

@Serializable
data class QuoteLineDto(
    @SerialName("product_id") val productId: String? = null,
    /** Which car this charge is for — null on a line that is not about a car. */
    @SerialName("vehicle_id") val vehicleId: String? = null,
    val title: String,
    val description: String? = null,
    // Kept as a raw JsonElement on purpose. The tablet renders this tree and can add
    // bullets to it, but it must not reshape what it does not understand — a quote
    // drafted in the back office may carry marks or a table this screen has no editor
    // for, and save_draft replaces every line on every save.
    @SerialName("description_richtext") val descriptionRichtext: JsonElement? = null,
    @SerialName("unit_label") val unitLabel: String? = null,
    val qty: FlexDouble = 1.0,
    @SerialName("unit_price") val unitPrice: FlexDouble = 0.0,
    @SerialName("discount_pct") val discountPct: FlexDouble = 0.0,
    @SerialName("discount_kind") val discountKind: String = "percent",
    @SerialName("discount_amount") val discountAmount: FlexDouble = 0.0, // Rs, VAT-inclusive
    @SerialName("vat_rate") val vatRate: FlexDouble = 15.0,
    // True: unit_price IS the typed VAT-inclusive figure (20260812000020).
    @SerialName("price_includes_vat") val priceIncludesVat: Boolean = false,
    /** Stated on a typed-in line; null on a catalogue line, where products.kind answers. */
    @SerialName("line_kind") val lineKind: String? = null,
    /** The company the line is billed by (app.lines_stamp_entity). */
    @SerialName("legal_entity_id") val legalEntityId: String? = null,
)

@Serializable
data class TechnicianDto(
    val id: String,
    @SerialName("display_name") val displayName: String,
)

@Serializable data class CustomerNameDto(val name: String? = null, val email: String? = null, val phone: String? = null)
@Serializable data class VehicleNameDto(val plate: String? = null, val make: String? = null, val model: String? = null)

@Serializable
data class QuoteRowDto(
    val id: String,
    val number: String? = null,
    val status: String,
    @SerialName("customer_id") val customerId: String? = null,
    @SerialName("vehicle_id") val vehicleId: String? = null,
    @SerialName("total_incl") val totalIncl: FlexDouble = 0.0,
    @SerialName("updated_at") val updatedAt: String? = null,
    @SerialName("job_id") val jobId: String? = null, // the job this quote was converted into, if any
    @SerialName("discount_kind") val discountKind: String? = null, // order-level: percent | amount | null
    @SerialName("discount_value") val discountValue: FlexDouble = 0.0, // % 0..100, or Rs (VAT-inclusive)
    @SerialName("discount_reason") val discountReason: String? = null,
    @SerialName("template_overrides") val templateOverrides: kotlinx.serialization.json.JsonElement? = null,
    // Flow strip: did this quote start at reception, and has the client signed?
    val intake: kotlinx.serialization.json.JsonElement? = null,
    @SerialName("accepted_signature") val acceptedSignature: kotlinx.serialization.json.JsonElement? = null,
    /**
     * The quote this one REVISES, when it is a revision rather than a fresh quotation.
     * The builder needs it to know the price was already agreed once: a revision is
     * corrected with Update, not re-negotiated through the whole accept ceremony.
     * Distinct from source_document_id, which a plain copy carries too.
     */
    @SerialName("revision_of") val revisionOf: String? = null,
    // Booking intent, picked at accept-for-later and honoured by "Create job":
    // when the car comes in, and what deposit was agreed (Rs). Null/0 = nothing agreed.
    @SerialName("book_for_at") val bookForAt: String? = null,
    @SerialName("deposit_due") val depositDue: FlexDouble = 0.0,
    // live invoices derived from this quote ("Bill now"/auto-billing) - the billed marker
    val invoices: List<FlowInvoiceRefDto> = emptyList(),
    // the job this quote produced — its status retires the quote from the list once delivered
    val job: JobStatusRefDto? = null,
    val customers: CustomerNameDto? = null,
    val vehicles: VehicleNameDto? = null,
    // A two-company shop (tyre centre): the company this quote is numbered under, and the visit
    // it belongs to — a quote both companies sold is issued as one quote per company, all sharing
    // a checkout group (the first company's keeps the draft's id, which IS the group id).
    @SerialName("legal_entity_id") val legalEntityId: String? = null,
    @SerialName("checkout_group_id") val checkoutGroupId: String? = null,
)

@Serializable data class JobStatusRefDto(val status: String = "")

/**
 * The live bill standing against a job — what accepting a revision VOIDS and re-issues at
 * the new price (convert_quote_to_job's re-price branch). Read so the operator is told
 * which document is about to be retired, and for how much, before a tap moves the money.
 */
@Serializable data class JobBillDto(
    val id: String,
    val number: String? = null,
    val status: String = "",
    @SerialName("total_incl") val totalIncl: FlexDouble = 0.0,
    @SerialName("amount_paid") val amountPaid: FlexDouble = 0.0,
)

// ── Lifecycle flow refs (embedded on the jobs board) ──────────────────────────
@Serializable
data class FlowQuoteRefDto(
    // Present only on embeds that ask for it (the customer history opens the quote's
    // document by id); the board's select omits it and decodes null.
    val id: String? = null,
    val number: String? = null,
    val status: String = "",
    @SerialName("accepted_signature") val acceptedSignature: kotlinx.serialization.json.JsonElement? = null,
    // Deposit agreed at signing (Rs). Asked for by the jobs board (the job card's
    // deposit button) and the till list (the "deposit agreed" hint); omitted
    // embeds decode 0 and behave as "none agreed".
    @SerialName("deposit_due") val depositDue: FlexDouble = 0.0,
    // Set on a visit quoted one quote per company (issue_checkout). Asked for by the jobs
    // board, whose deposit buttons stand down for such a visit; other embeds decode null.
    @SerialName("checkout_group_id") val checkoutGroupId: String? = null,
)

@Serializable
data class FlowInvoiceRefDto(
    val id: String,
    val number: String? = null,
    @SerialName("doc_type") val docType: String = "",
    val status: String = "",
    @SerialName("total_incl") val totalIncl: FlexDouble = 0.0,
    // What the customer has left on this bill — the ticket's Paid/Balance lines.
    // Omitted embeds decode 0 and read as unpaid.
    @SerialName("amount_paid") val amountPaid: FlexDouble = 0.0,
    // Set when this child is a REVISION of the quote it hangs off, rather than a bill
    // raised from it or a plain copy of it. Only the quotes list asks for it; every
    // other embed omits it and decodes null.
    @SerialName("revision_of") val revisionOf: String? = null,
    // The company that issued this bill. A split visit's job carries one bill per company; the
    // jobs board embed asks for it so the card can show them in the shop's company order.
    @SerialName("legal_entity_id") val legalEntityId: String? = null,
)

@Serializable
data class FlowCertRefDto(
    val number: String? = null,
    @SerialName("expires_at") val expiresAt: String? = null,
)

// ── Jobs board ────────────────────────────────────────────────────────────────
@Serializable data class ChecklistItemDto(val label: String, val done: Boolean = false)
@Serializable data class JobCustomerDto(
    val name: String? = null,
    val phone: String? = null,
    val email: String? = null,
    // Present only on the embeds that ask for it (the TO COLLECT list, the sale/receipt
    // columns) — absent elsewhere decodes as null, never a false zero.
    @SerialName("points_balance") val pointsBalance: Int? = null,
)
@Serializable data class JobVehicleDto(
    val plate: String? = null,
    val make: String? = null,
    val model: String? = null,
    @SerialName("color") val colour: String? = null,
)
@Serializable data class JobTechDto(@SerialName("display_name") val displayName: String? = null)

/**
 * One of the job cards a quotation produced. A visit that brought three cars produces
 * THREE — `documents.job_id` names only the first, so the quote screen reads them back
 * through `jobs.source_quote_id` and offers each car its own card.
 */
@Serializable data class QuoteJobDto(
    val id: String,
    val status: String = "",
    @SerialName("vehicle_id") val vehicleId: String? = null,
    val vehicles: JobVehicleDto? = null,
)

@Serializable data class JobPhotoDto(
    val id: String,
    // Present only on the multi-job select (the customer history) — the per-job
    // select doesn't ask for it, and absent decodes as null.
    @SerialName("job_id") val jobId: String? = null,
    @SerialName("storage_path") val storagePath: String,
    val phase: String, // "before" | "after"
    val caption: String? = null,
)

@Serializable data class NewJobPhotoDto(
    @SerialName("tenant_id") val tenantId: String,
    @SerialName("job_id") val jobId: String,
    @SerialName("storage_path") val storagePath: String,
    val phase: String,
)

@Serializable
data class JobBoardDto(
    val id: String,
    val status: String,
    // When the job was created — the history screen's "when". The board doesn't ask for it.
    @SerialName("created_at") val createdAt: String? = null,
    @SerialName("customer_id") val customerId: String? = null,
    @SerialName("vehicle_id") val vehicleId: String? = null,
    @SerialName("scheduled_at") val scheduledAt: String? = null,
    @SerialName("started_at") val startedAt: String? = null,
    @SerialName("ready_at") val readyAt: String? = null,
    @SerialName("delivered_at") val deliveredAt: String? = null,
    // A cancelled car's clock stops here, and the board can say why it was dropped.
    @SerialName("cancelled_at") val cancelledAt: String? = null,
    @SerialName("cancel_reason") val cancelReason: String? = null,
    // set when staff swipe a delivered card off the board — the job itself is untouched
    @SerialName("board_dismissed_at") val boardDismissedAt: String? = null,
    @SerialName("paused_at") val pausedAt: String? = null, // timer paused since; null = running
    @SerialName("paused_ms") val pausedMs: Long = 0, // accumulated paused time

    @SerialName("technician_id") val technicianId: String? = null,
    val notes: String? = null,
    val checklist: List<ChecklistItemDto> = emptyList(),
    @SerialName("damage_markers") val damageMarkers: List<kotlinx.serialization.json.JsonElement> = emptyList(),
    val customers: JobCustomerDto? = null,
    val vehicles: JobVehicleDto? = null,
    val technician: JobTechDto? = null,
    // Lifecycle flow: the quote this job came from, invoices billed on it, and
    // any warranty certificate issued against it (the ceramic journey's finale).
    @SerialName("source_quote_id") val sourceQuoteId: String? = null,
    @SerialName("source_quote") val sourceQuote: FlowQuoteRefDto? = null,
    val invoices: List<FlowInvoiceRefDto> = emptyList(),
    val certificates: List<FlowCertRefDto> = emptyList(),
    // How long the work should take. Null = nobody estimated; show no ETA rather than guess.
    @SerialName("estimated_minutes") val estimatedMinutes: Int? = null,
)

// ── Checkout · collect on invoice ─────────────────────────────────────────────
@Serializable
data class DocNumberDto(val number: String? = null)

/** id + number, for naming in one round trip the quotes a list of open bills came from. */
@Serializable
data class DocIdNumberDto(val id: String, val number: String? = null,
    // Deposit agreed on that quote (Rs) — the till list's "deposit agreed" hint.
    @SerialName("deposit_due") val depositDue: FlexDouble = 0.0,
)

@Serializable
data class OutstandingInvoiceDto(
    val id: String,
    val number: String? = null,
    @SerialName("total_incl") val totalIncl: FlexDouble = 0.0,
    @SerialName("amount_paid") val amountPaid: FlexDouble = 0.0,
    val status: String = "issued",
    @SerialName("job_id") val jobId: String? = null,
    /** The job behind this bill, when there is one — a draft raised while the car is still
     *  in the bay is not something the till should be offering to collect yet. */
    val jobs: JobStatusRefDto? = null,
    /** The quote this bill was raised from. A draft with no job has no work to wait for, so
     *  this is what tells a goods-only counter bill apart from an abandoned back-office one. */
    @SerialName("source_document_id") val sourceDocumentId: String? = null,
    @SerialName("issued_at") val issuedAt: String? = null, // for the payment screen's bill header
    val customers: JobCustomerDto? = null,
    val vehicles: JobVehicleDto? = null,
    /** The company that issued it, and the visit it belongs to: on the tyre centre one visit is
     *  one invoice per company, all sharing a checkout group — collected together, as one payment. */
    @SerialName("legal_entity_id") val legalEntityId: String? = null,
    @SerialName("checkout_group_id") val checkoutGroupId: String? = null,
)

/** One invoice or credit note, for account settlement's shop-wide read: every open invoice
 *  across every customer, fetched once so both the customer-balance list and (once a customer
 *  is picked) their own settleable invoices come from the SAME rows — no per-tap round trip.
 *  Deliberately narrower than [OutstandingInvoiceDto]: no drafts here — settlement clears
 *  already-issued debt, never an in-progress job's unissued bill (that stays the TO COLLECT
 *  list's job). Mirrors the web's getSettleableInvoices filter exactly. */
@Serializable data class AccountInvoiceDto(
    val id: String,
    @SerialName("customer_id") val customerId: String? = null,
    @SerialName("doc_type") val docType: String = "invoice",
    val status: String = "issued",
    val number: String? = null,
    @SerialName("total_incl") val totalIncl: FlexDouble = 0.0,
    @SerialName("amount_paid") val amountPaid: FlexDouble = 0.0,
    @SerialName("issue_date") val issueDate: String? = null,
    @SerialName("source_document_id") val sourceDocumentId: String? = null,
    val customers: JobCustomerDto? = null,
)

/** Just enough of a job to explain, on the payment screen, WHAT service a collect was for
 *  (the work performed) — not the whole jobs-board shape (JobBoardDto). */
@Serializable
data class JobServiceDetailDto(
    val id: String,
    val notes: String? = null,
    val checklist: List<ChecklistItemDto> = emptyList(),
)

@Serializable data class PaidDocRefDto(val number: String? = null, val customers: JobCustomerDto? = null)

// ── Checkout · sales history (view past sales + reprint) ─────────────────────
/** The car a charge is for, as a grouped bill and slip head it. */
@Serializable
data class SlipVehicleDto(
    val plate: String? = null,
    val make: String? = null,
    val model: String? = null,
) {
    /** "Nissan GT86" — what the counter panel prints beside the plate. */
    val label: String get() = listOfNotNull(make?.takeIf { it.isNotBlank() }, model?.takeIf { it.isNotBlank() }).joinToString(" ")
}

@Serializable
data class SaleHistoryLineDto(
    val title: String = "",
    val qty: FlexDouble = 1.0,
    @SerialName("line_total_excl") val lineTotalExcl: FlexDouble = 0.0,
    @SerialName("line_vat") val lineVat: FlexDouble = 0.0,
    @SerialName("sort_order") val sortOrder: Int = 0,
    // The slip prints the UNDISCOUNTED unit price ("UP") beside the discounted line total,
    // then spells the saving out underneath — so a reprint has to carry the discount too,
    // or the reprinted paper silently loses what the customer was shown at the counter.
    @SerialName("unit_price") val unitPrice: FlexDouble = 0.0,
    @SerialName("vat_rate") val vatRate: FlexDouble = 15.0,
    @SerialName("discount_kind") val discountKind: String? = null, // percent | amount
    @SerialName("discount_pct") val discountPct: FlexDouble = 0.0,
    @SerialName("discount_amount") val discountAmount: FlexDouble = 0.0, // VAT-INCLUSIVE, as typed
    // True: unit_price IS the typed VAT-inclusive figure (20260812000020) — print it as
    // stored; re-grossing it would put the VAT on twice.
    @SerialName("price_includes_vat") val priceIncludesVat: Boolean = false,
    // The car this charge is for, when the bill covers several — the slip groups its lines
    // under the plate they belong to. Absent on an ordinary bill.
    val vehicles: SlipVehicleDto? = null,
)

@Serializable
data class SaleHistoryPaymentDto(
    // What a reversal's reverses_payment_id points at — the only way to tell an original a
    // mirror already undid from one that still stands.
    val id: String? = null,
    val method: String = "cash",
    val amount: FlexDouble = 0.0,
    val tendered: FlexDouble? = null,
    @SerialName("change_given") val changeGiven: FlexDouble? = null,
    @SerialName("reverses_payment_id") val reversesPaymentId: String? = null,
    @SerialName("received_at") val receivedAt: String? = null,
)

@Serializable
data class SaleHistoryDto(
    val id: String,
    val number: String? = null,
    @SerialName("doc_type") val docType: String = "invoice",
    val status: String = "issued",
    @SerialName("issued_at") val issuedAt: String? = null,
    @SerialName("total_incl") val totalIncl: FlexDouble = 0.0,
    @SerialName("vat_total") val vatTotal: FlexDouble = 0.0,
    @SerialName("amount_paid") val amountPaid: FlexDouble = 0.0,
    // Internal order reference for the slip's "Bill" line — not the fiscal series.
    @SerialName("bill_no") val billNo: Long? = null,
    // The CLIENT's fiscal identity, frozen onto the document when it was issued — printed under
    // their name for a business customer. Null for a walk-in or an individual.
    @SerialName("bill_to_brn") val billToBrn: String? = null,
    @SerialName("bill_to_vat_number") val billToVatNumber: String? = null,
    // The company that issued it (legal_entities) — whose identity its slip prints. Null on
    // older bills, which print the shop's own settings exactly as before.
    @SerialName("legal_entity_id") val legalEntityId: String? = null,
    val customers: JobCustomerDto? = null,
    val creator: JobTechDto? = null,
    @SerialName("document_lines") val lines: List<SaleHistoryLineDto> = emptyList(),
    val payments: List<SaleHistoryPaymentDto> = emptyList(),
)
@Serializable
data class TodayPaymentDto(
    val id: String,
    val method: String,
    val amount: FlexDouble = 0.0,
    @SerialName("document_id") val documentId: String,
    @SerialName("reverses_payment_id") val reversesPaymentId: String? = null,
    val documents: PaidDocRefDto? = null,
)

// ── Dashboard ─────────────────────────────────────────────────────────────────
@Serializable data class PaymentRowDto(
    val method: String,
    val amount: FlexDouble = 0.0,
    @SerialName("received_at") val receivedAt: String,
)
@Serializable data class OpenInvoiceDto(
    @SerialName("total_incl") val totalIncl: FlexDouble = 0.0,
    @SerialName("amount_paid") val amountPaid: FlexDouble = 0.0,
)
/** A product's kind on an embedded line. PostgREST returns the to-one embed as an
 *  object, so this decodes as an object — absent for an ad-hoc typed line. */
@Serializable data class LineProductDto(val kind: String? = null)

@Serializable data class DashLineDto(
    val title: String,
    val qty: FlexDouble = 1.0,
    @SerialName("unit_price") val unitPrice: FlexDouble = 0.0,
    @SerialName("discount_pct") val discountPct: FlexDouble = 0.0,
    val products: LineProductDto? = null,
)
@Serializable data class PaidInvoiceDto(
    @SerialName("total_incl") val totalIncl: FlexDouble = 0.0,
    @SerialName("job_id") val jobId: String? = null,
    val origin: String? = null,
    @SerialName("issued_at") val issuedAt: String? = null,
    @SerialName("document_lines") val lines: List<DashLineDto> = emptyList(),
) {
    /** Did the studio DO something to a car for this money? Same rule as the web
     *  dashboard (isWorkshopSale): off a job card, in via intake, or it CONTAINS
     *  A SERVICE — a body polish rung up at the till with no job is still
     *  workshop work. Counter is what's left: a speaker off the shelf. */
    val isWorkshop: Boolean
        get() = origin == "from_job" || jobId != null || lines.any { it.products?.kind == "service" }
}

// ── Certificates & warranty ───────────────────────────────────────────────────
@Serializable data class CertProductDto(val name: String? = null)
@Serializable data class CertNumberRow(val number: String)

/** Insert payload for a new ceramic certificate (RLS scopes the tenant). */
@Serializable
data class NewCertificateDto(
    @SerialName("tenant_id") val tenantId: String,
    val number: String,
    @SerialName("customer_id") val customerId: String,
    @SerialName("vehicle_id") val vehicleId: String,
    @SerialName("product_id") val productId: String? = null,
    @SerialName("job_id") val jobId: String? = null,
    @SerialName("applied_at") val appliedAt: String,
    @SerialName("warranty_months") val warrantyMonths: Int,
    @SerialName("expires_at") val expiresAt: String,
    val notes: String? = null,
)

@Serializable
data class CertificateDto(
    val id: String,
    val number: String,
    @SerialName("applied_at") val appliedAt: String,
    @SerialName("warranty_months") val warrantyMonths: Int,
    @SerialName("expires_at") val expiresAt: String,
    val notes: String? = null,
    @SerialName("job_id") val jobId: String? = null,
    val customers: JobCustomerDto? = null,
    val vehicles: JobVehicleDto? = null,
    val products: CertProductDto? = null,
    @SerialName("applied_by") val appliedBy: JobTechDto? = null,
)

// ── Stock ─────────────────────────────────────────────────────────────────────
@Serializable
data class StockProductDto(
    val id: String,
    val name: String,
    val category: String? = null,
    val barcode: String? = null,
    @SerialName("selling_price") val sellingPrice: FlexDouble = 0.0,
    // True: selling_price IS the VAT-inclusive shelf price exactly as typed (20260812000030).
    @SerialName("price_includes_vat") val priceIncludesVat: Boolean = false,
    // Needed to show the shelf price when the shop quotes VAT-inclusive; null = tenant default.
    @SerialName("vat_rate") val vatRate: FlexDouble? = null,
    @SerialName("low_stock_threshold") val lowStockThreshold: FlexDouble? = null,
    @SerialName("photo_path") val photoPath: String? = null,
    // Brand + tyre size (20261127000010).
    val brand: String? = null,
    @SerialName("tyre_width") val tyreWidth: Int? = null,
    @SerialName("tyre_profile") val tyreProfile: Int? = null,
    @SerialName("tyre_rim") val tyreRim: FlexDouble? = null,
    @SerialName("tyre_load_index") val tyreLoadIndex: String? = null,
    @SerialName("tyre_speed_rating") val tyreSpeedRating: String? = null,
) {
    val tyreSize: mu.carfection.pos.core.catalog.TyreSize?
        get() = mu.carfection.pos.core.catalog.TyreSizes.fromColumns(tyreWidth, tyreProfile, tyreRim)
}

@Serializable
data class StockOnHandDto(
    @SerialName("product_id") val productId: String,
    @SerialName("location_id") val locationId: String? = null,
    @SerialName("qty_on_hand") val qtyOnHand: FlexDouble = 0.0,
)

@Serializable data class StockLocationDto(
    val id: String,
    val name: String? = null,
    /** Where stock lands when nobody names a location — the bulk store. */
    @SerialName("is_default") val isDefault: Boolean = false,
    /** Where the till debits. The structural answer to "which one is the Shop?",
     *  so renaming it in the back office can't redirect the tablet's stock. */
    @SerialName("is_sales_floor") val isSalesFloor: Boolean = false,
    /** Retired locations are empty by construction — they can only be switched
     *  off at zero stock — so the tablet never needs to offer them. */
    @SerialName("is_active") val isActive: Boolean = true,
)

@Serializable data class ProductNameDto(val name: String? = null)
@Serializable data class LocationNameDto(val name: String? = null)

/** One stock adjustment, as the printable log lists it. */
@Serializable
data class StockAdjustmentDto(
    val id: String,
    val qty: FlexDouble = 0.0,
    val note: String? = null,
    @SerialName("moved_at") val movedAt: String? = null,
    val products: ProductNameDto? = null,
    @SerialName("stock_locations") val location: LocationNameDto? = null,
    // Null on every row written before the tablet started stamping it — the slip then
    // simply omits the operator rather than inventing one.
    val creator: JobTechDto? = null,
    // The keys the "stock after" walk needs (StockBalance) — names alone can't join on-hand.
    @SerialName("product_id") val productId: String? = null,
    @SerialName("location_id") val locationId: String? = null,
)

/** Any movement (sale, transfer, adjustment…) — the bare ledger line the "stock after" walk sums. */
@Serializable
data class StockMoveDto(
    val id: String,
    @SerialName("product_id") val productId: String,
    @SerialName("location_id") val locationId: String,
    val qty: FlexDouble = 0.0,
)

/** A product's movement with what caused it — the tyre stock detail panel's ledger line. */
@Serializable
data class ProductMoveDto(
    val id: String,
    val qty: FlexDouble = 0.0,
    @SerialName("ref_type") val refType: String? = null,
    val note: String? = null,
    @SerialName("moved_at") val movedAt: String? = null,
    @SerialName("location_id") val locationId: String? = null,
    @SerialName("stock_locations") val location: LocationNameDto? = null,
)

@Serializable data class AppUserIdDto(val id: String)

// ── Staff (technicians) ──────────────────────────────────────────────────────
@Serializable data class StaffDto(
    val id: String,
    @SerialName("display_name") val displayName: String,
    val role: String = "technician",
    @SerialName("is_active") val isActive: Boolean = true,
)
@Serializable data class NewStaffDto(
    @SerialName("tenant_id") val tenantId: String,
    @SerialName("display_name") val displayName: String,
    val role: String = "technician",
    @SerialName("is_active") val isActive: Boolean = true,
)
@Serializable data class JobTechLinkDto(
    @SerialName("job_id") val jobId: String,
    @SerialName("app_user_id") val appUserId: String,
    @SerialName("tenant_id") val tenantId: String,
)
@Serializable data class JobCrewDto(
    @SerialName("app_user_id") val appUserId: String,
    @SerialName("app_users") val user: JobTechDto? = null,
)

// ── Job comments ─────────────────────────────────────────────────────────────
@Serializable data class JobCommentDto(
    val id: String,
    val body: String,
    @SerialName("created_at") val createdAt: String? = null,
    val creator: JobTechDto? = null,
)
@Serializable data class NewJobCommentDto(
    @SerialName("tenant_id") val tenantId: String,
    @SerialName("job_id") val jobId: String,
    val body: String,
    @SerialName("created_by") val createdBy: String? = null,
)

// ── Contacts (the tablet's own customer book) ────────────────────────────────
@Serializable data class ContactDto(
    val id: String,
    val name: String,
    val phone: String? = null,
    val email: String? = null,
    val address: String? = null,
    // A company also carries a BRN + VAT number — they land on its invoices.
    val brn: String? = null,
    @SerialName("vat_number") val vatNumber: String? = null,
    val notes: String? = null,
    @SerialName("is_company") val isCompany: Boolean = false,
    val vehicles: List<ContactVehicleDto> = emptyList(),
)
@Serializable data class ContactVehicleDto(
    val id: String,
    val plate: String,
    val make: String? = null,
    val model: String? = null,
    @SerialName("color") val colour: String? = null,
    val category: String? = null,
    @SerialName("is_coated") val isCoated: Boolean = false,
    val notes: String? = null,
    // false = retired ("not used"). Kept on the card, dimmed, because the history is still real.
    @SerialName("is_active") val isActive: Boolean = true,
)
@Serializable data class PlateCustomerDto(val plate: String? = null, val customers: CustomerDto? = null)

/**
 * One vehicle row with its owning customer embedded — the Contacts car/plate search.
 * The customer carries its own full vehicle list, so the row folds back into the same
 * [ContactDto] card the customer search shows (deduped client-side, one card per owner).
 */
@Serializable data class VehicleOwnerRowDto(
    val id: String,
    val plate: String? = null,
    val make: String? = null,
    val model: String? = null,
    val customers: ContactDto? = null,
)
@Serializable data class PlateOwnerDto(val plate: String? = null, val customers: CustomerNameDto? = null)

/** A taken plate with everything needed to jump straight to it — see PosApi.plateHolder. */
@Serializable
data class PlateHolderDto(
    val id: String,
    val plate: String? = null,
    val make: String? = null,
    val model: String? = null,
    @SerialName("color") val color: String? = null,
    val category: String? = null,
    val customers: CustomerDto? = null,
)
data class PlateHolder(val customer: CustomerDto, val vehicle: VehicleDto)

@Serializable
data class BusinessSettingsDto(
    val id: String, // tenant id
    @SerialName("vat_rate") val vatRate: FlexDouble,
    @SerialName("trading_name") val tradingName: String? = null,
    val brn: String? = null,
    @SerialName("vat_number") val vatNumber: String? = null,
    val address: String? = null,
    val phone: String? = null,
    @SerialName("receipt_logo_path") val receiptLogoPath: String? = null, // brand-assets object
    @SerialName("receipt_footer_text") val receiptFooterText: String? = null,
    // false = the shop quotes VAT-INCLUSIVE shelf prices. Prices are always STORED net;
    // this only decides whether the staff-facing screens show net or gross. Defaults to the
    // DB default (true) so a failed fetch keeps today's behaviour rather than inflating prices.
    @SerialName("prices_vat_exclusive") val pricesVatExclusive: Boolean = true,
    // What one point is worth when spent (20260811000020) — the Points tender's cap
    // (pointsValueCents) needs it; the earn rate stays server-side only.
    @SerialName("point_value_rupees") val pointValueRupees: FlexDouble = 1.0,
    // The programme's off switch (20260811000090). Defaults to TRUE like the column: a
    // tablet that cannot read the field keeps the shop's current behaviour rather than
    // silently withdrawing a tender the counter is still taking.
    @SerialName("points_enabled") val pointsEnabled: Boolean = true,
    // The owner-editable discount rules (20260812000010). Each defaults to the value the
    // rule was hardcoded to, so a tablet that cannot read the field clamps exactly as
    // before — the same fallbacks Allowance.kt's DEFAULT_POLICIES / CARWASH_MAX_PCT use.
    @SerialName("discount_carwash_pct") val discountCarwashPct: FlexDouble = 5.0,
    @SerialName("default_policy_service") val defaultPolicyService: String = "none",
    @SerialName("default_policy_goods") val defaultPolicyGoods: String = "free",
    @SerialName("default_opening_float") val defaultOpeningFloat: FlexDouble = 0.0,
    @SerialName("allow_negative_stock") val allowNegativeStock: Boolean = true,
)

@Serializable
data class DocumentDto(
    val id: String,
    val number: String? = null,
    val status: String,
    @SerialName("doc_type") val docType: String,
    @SerialName("total_incl") val totalIncl: FlexDouble = 0.0,
    @SerialName("amount_paid") val amountPaid: FlexDouble = 0.0,
    // The company the row is stored under (save_draft returns it after draft_follows_lines ran).
    @SerialName("legal_entity_id") val legalEntityId: String? = null,
)

/** One invoice of a two-company sale, as issue_checkout returns it (a documents row). */
@Serializable
data class CheckoutBillDto(
    val id: String,
    val number: String? = null,
    val status: String,
    @SerialName("doc_type") val docType: String,
    @SerialName("total_incl") val totalIncl: FlexDouble = 0.0,
    @SerialName("amount_paid") val amountPaid: FlexDouble = 0.0,
    @SerialName("legal_entity_id") val legalEntityId: String? = null,
)

/**
 * A split visit's DRAFT bill as issuing it will price it: each line under the company
 * app.lines_stamp_entity stamped it with, and each quote's own discount in template_overrides
 * (see CheckoutIssue.splitVisitDueCents).
 */
@Serializable
data class DraftSplitDto(
    val status: String,
    @SerialName("amount_paid") val amountPaid: FlexDouble = 0.0,
    @SerialName("template_overrides") val templateOverrides: JsonElement? = null,
    @SerialName("document_lines") val lines: List<DraftSplitLineDto> = emptyList(),
    // The draft's OWN bill discount — set on a one-company bill, whose total_incl then says it.
    @SerialName("discount_kind") val discountKind: String? = null,
    @SerialName("discount_value") val discountValue: FlexDouble = 0.0,
)

@Serializable
data class DraftSplitLineDto(
    @SerialName("legal_entity_id") val legalEntityId: String? = null,
    val qty: FlexDouble = 1.0,
    @SerialName("unit_price") val unitPrice: FlexDouble = 0.0,
    @SerialName("vat_rate") val vatRate: FlexDouble = 0.0,
    @SerialName("discount_kind") val discountKind: String? = null,
    @SerialName("discount_pct") val discountPct: FlexDouble = 0.0,
    @SerialName("discount_amount") val discountAmount: FlexDouble = 0.0, // VAT-inclusive, as typed
    @SerialName("price_includes_vat") val priceIncludesVat: Boolean = false,
)

/** An issuing company of the shop (legal_entities) — the tyre centre has two, Carfectionist one. */
@Serializable
data class CompanyDto(
    val id: String,
    @SerialName("legal_name") val legalName: String,
    @SerialName("trading_name") val tradingName: String? = null,
    @SerialName("is_default") val isDefault: Boolean = false,
    @SerialName("vat_registered") val vatRegistered: Boolean = true,
    @SerialName("sort_order") val sortOrder: Int = 0,
)

/** An issuing company's identity, as its paper prints it (web: queries/issuer.ts ISSUER_FIELDS). */
@Serializable
data class IssuerCompanyDto(
    val id: String,
    @SerialName("legal_name") val legalName: String? = null,
    @SerialName("trading_name") val tradingName: String? = null,
    @SerialName("is_default") val isDefault: Boolean = false,
    @SerialName("vat_registered") val vatRegistered: Boolean = true,
    val brn: String? = null,
    @SerialName("vat_number") val vatNumber: String? = null,
    val address: String? = null,
    val phone: String? = null,
    @SerialName("receipt_logo_path") val receiptLogoPath: String? = null,
    @SerialName("receipt_footer_text") val receiptFooterText: String? = null,
)

/** One payment spread across a checkout's invoices (record_checkout_payment). */
@Serializable
data class PaymentGroupDto(
    val id: String,
    @SerialName("payment_ids") val paymentIds: List<String> = emptyList(),
    @SerialName("change_given") val changeGiven: FlexDouble? = null,
)

@Serializable
data class PaymentDto(
    val id: String,
    val amount: FlexDouble,
    @SerialName("change_given") val changeGiven: FlexDouble? = null,
)

// ── Till Z-report (Clôture de période) — payments + docs + lines + category ──
@Serializable data class ZProductDto(val category: String? = null)
@Serializable data class ZLineDto(
    val qty: FlexDouble = 1.0,
    @SerialName("line_total_excl") val lineTotalExcl: FlexDouble = 0.0,
    @SerialName("line_vat") val lineVat: FlexDouble = 0.0,
    val products: ZProductDto? = null,
)
@Serializable data class ZDocDto(
    val id: String,
    val number: String? = null,
    @SerialName("total_incl") val totalIncl: FlexDouble = 0.0,
    @SerialName("vat_total") val vatTotal: FlexDouble = 0.0,
    @SerialName("subtotal_excl") val subtotalExcl: FlexDouble = 0.0,
    @SerialName("document_lines") val lines: List<ZLineDto> = emptyList(),
)
@Serializable data class ZPaymentDto(
    val id: String,
    val method: String,
    val amount: FlexDouble = 0.0,
    @SerialName("change_given") val changeGiven: FlexDouble? = null,
    @SerialName("reverses_payment_id") val reversesPaymentId: String? = null,
    @SerialName("received_by") val receivedBy: String? = null,
    val documents: ZDocDto? = null,
)
@Serializable data class UserNameDto(val id: String, @SerialName("display_name") val displayName: String)

@Serializable
data class CashSessionDto(
    val id: String,
    val status: String,
    @SerialName("device_id") val deviceId: String? = null,
    @SerialName("opening_float") val openingFloat: FlexDouble = 0.0,
    @SerialName("opened_at") val openedAt: String? = null,
    @SerialName("closing_count") val closingCount: FlexDouble? = null,
    @SerialName("expected_cash") val expectedCash: FlexDouble? = null,
    val variance: FlexDouble? = null,
    // A service belongs to a trading day and is numbered inside it ("Service 3").
    @SerialName("trading_day_id") val tradingDayId: String? = null,
    @SerialName("service_no") val serviceNo: Int? = null,
)

/**
 * A trading day. [status] is 'open' or 'closed'; a closed day takes no more money until
 * it is reopened, and [reopenedCount] says how many times that has happened.
 */
@Serializable
data class TradingDayDto(
    val id: String,
    @SerialName("business_date") val businessDate: String,
    val status: String,
    @SerialName("reopened_count") val reopenedCount: Int = 0,
)

/** A Z report — the frozen "Clôture de période". Its totals never change. */
@Serializable
data class ZReportDto(
    val id: String,
    val number: String,
    val scope: String, // service | day
    @SerialName("trading_day_id") val tradingDayId: String? = null,
    val totals: kotlinx.serialization.json.JsonObject,
    val note: String? = null,
    @SerialName("closed_at") val closedAt: String? = null,
    @SerialName("closed_by") val closedBy: String? = null,
    /** The closer's name, looked up from [closedBy] — not part of the RPC's row. */
    @SerialName("closed_by_name") val closedByName: String? = null,
)

/**
 * Insert payload for a customer created OFFLINE, under an id the tablet minted so the
 * write is replay-safe. Separate from [NewCustomerDto] because here the id must always
 * be serialized, never dropped as an unset default.
 */
@Serializable
data class NewCustomerWithIdDto(
    val id: String,
    @SerialName("tenant_id") val tenantId: String,
    val name: String,
)

/** Insert payload for a new customer (RLS scopes the tenant). */
@Serializable
data class NewCustomerDto(
    @SerialName("tenant_id") val tenantId: String,
    val name: String,
    val phone: String? = null,
    @SerialName("is_company") val isCompany: Boolean = false,
    val email: String? = null,
    val address: String? = null,
    val brn: String? = null,
    @SerialName("vat_number") val vatNumber: String? = null,
)

/** Minimal projections for the receipt's "No. N" / "Appareil N" lookups. */
@Serializable
data class PaymentDocRefDto(
    @SerialName("document_id") val documentId: String = "",
    @SerialName("received_at") val receivedAt: String? = null,
)

@Serializable
data class DeviceOrdinalDto(
    @SerialName("device_code") val deviceCode: String = "",
    @SerialName("first_seen") val firstSeen: String? = null,
)

@Serializable
data class BillNoDto(@SerialName("bill_no") val billNo: Long? = null)

/** A customer's CURRENT points balance, read fresh for the receipt's "balance after" line. */
@Serializable
data class CustomerPointsDto(@SerialName("points_balance") val pointsBalance: Int = 0)

/** One customer_points_ledger row's delta — used to sum what a single document earned. */
@Serializable
data class PointsDeltaDto(val delta: Int = 0)

