package mu.carfection.pos.feature.jobs

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import java.io.File
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.add
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import mu.carfection.pos.core.data.CatalogRepository
import mu.carfection.pos.core.data.AppointmentFromJobBus
import mu.carfection.pos.feature.appointments.canBookFollowUpFromJob
import mu.carfection.pos.core.data.OpenJobBus
import mu.carfection.pos.core.data.SessionRepository
import mu.carfection.pos.core.data.saleReceiptDoc
import mu.carfection.pos.core.hardware.ReceiptDoc
import mu.carfection.pos.core.hardware.ReceiptPrinter
import mu.carfection.pos.core.network.DocumentSendApi
import mu.carfection.pos.core.database.ProductEntity
import mu.carfection.pos.core.hardware.CaptureBus
import mu.carfection.pos.core.money.centsToRupees
import mu.carfection.pos.core.money.rupeesToCents
import mu.carfection.pos.core.money.parseMoneyToCents
import mu.carfection.pos.core.network.ChecklistItemDto
import mu.carfection.pos.core.network.FlowInvoiceRefDto
import mu.carfection.pos.core.network.JobBoardDto
import mu.carfection.pos.core.network.JobPhotoDto
import mu.carfection.pos.core.network.NewCertificateDto
import mu.carfection.pos.core.network.PosApi
import mu.carfection.pos.core.network.TechnicianDto
import mu.carfection.pos.core.sync.OutboxRepository
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.ZoneOffset
import mu.carfection.pos.core.network.uiMessage
import javax.inject.Inject

/** The four kanban columns, in order, with the handoff's dot colours. */
enum class JobCol(val key: String, val label: String, val dot: Long) {
    SCHEDULED("scheduled", "Scheduled", 0xFF5A67D8),
    IN_PROGRESS("in_progress", "In progress", 0xFFC17A00),
    READY("ready", "Ready", 0xFF1FA361),
    DELIVERED("delivered", "Delivered", 0xFF68788A),
}

val CERT_TERMS = listOf(12 to "1 year", 36 to "3 years", 60 to "5 years", 120 to "10 years")

/** How long a handed-over car stays visible on the board before it ages off by itself. */
const val DELIVERED_WINDOW_MS = 48L * 60 * 60 * 1000

/** Timestamps come back as ISO instants or offset date-times depending on the column. */
private fun epochOrNull(iso: String): Long? =
    runCatching { Instant.parse(iso).toEpochMilli() }.getOrNull()
        ?: runCatching { java.time.OffsetDateTime.parse(iso).toInstant().toEpochMilli() }.getOrNull()

/**
 * Whether the job card offers the deposit button. Two conditions, both load-bearing:
 * a deposit was agreed on the job's quote, and no live bill exists yet — once a bill
 * is issued the cashier collects on it in Checkout, and a second raise would either
 * hand that bill back or mint a rival. Drafts do not hide the button: raising over
 * one issues it (convert_quote_to_invoice is idempotent). Pulled out so the rule
 * can be tested without a ViewModel.
 */
fun showDepositButton(depositCents: Long, hasLiveBill: Boolean): Boolean =
    depositCents > 0 && !hasLiveBill

/** What the job card's deposit button does, when it shows at all — see [depositOffer]. */
sealed interface DepositOffer {
    /** Agreed at signing, no bill yet: raise the bill with that figure dialled in. */
    data class Agreed(val cents: Long) : DepositOffer
    /** Nothing agreed, no bill yet: raise the bill and let the cashier type the figure. */
    data object RaiseBill : DepositOffer
    /** The bill already stands with money owed: open it on the pad to type the figure. */
    data class OnBill(val invoiceId: String, val number: String?) : DepositOffer
}

/**
 * A visit quoted one quote per company takes its deposit in the back office for now — the quote
 * screen's own rule (QuoteViewModel.splitBlockReason), same words. The job card used to raise and
 * issue the visit's bill for a deposit anyway, behind the quote screen's back.
 */
const val SPLIT_VISIT_DEPOSIT =
    "A deposit on a visit billed per company is taken in the back office for now."

/**
 * Whether — and how — the job card offers to take a deposit.
 *
 * The agreed-at-signing case is unchanged ([showDepositButton]). Beyond it, a car booked
 * for another day can leave a deposit nobody agreed when signing (INV-0558, 18 Nov 2026):
 * with no button for it, the staff walked the job Start → Mark ready → Credit just to get
 * a bill in front of the till, and Credit handed a car that had not arrived over on account.
 * So every job not yet ready offers it — raising the bill from its quote when none is
 * issued (a job with no quote has nothing priced to bill), or opening the standing bill
 * while money is still owed on it. Pulled out so the rule can be tested without a ViewModel.
 */
fun depositOffer(
    status: String,
    sourceQuoteId: String?,
    depositCents: Long,
    invoices: List<FlowInvoiceRefDto>,
    /** The job's quote is one of a visit's per-company quotes ([SPLIT_VISIT_DEPOSIT]). */
    splitVisit: Boolean = false,
): DepositOffer? {
    if (splitVisit) return null
    val live = invoices.filter { it.docType == "invoice" && it.status != "void" && it.status != "draft" }
    if (sourceQuoteId != null && showDepositButton(depositCents, live.isNotEmpty())) return DepositOffer.Agreed(depositCents)
    if (status != "scheduled" && status != "in_progress") return null
    if (live.isEmpty()) return if (sourceQuoteId != null) DepositOffer.RaiseBill else null
    val owing = live.firstOrNull { it.status != "paid" && deliveredOutstandingCents(it.totalIncl, it.amountPaid) > 0 }
        ?: return null
    return DepositOffer.OnBill(owing.id, owing.number)
}

/**
 * What is still owed on a delivered job's bill, in till cents.
 *
 * The board's invoice embed carries both figures in rupees; the collect latch wants the
 * difference in cents, floored at zero so a rounding-dust overpayment never latches a
 * negative figure onto the pad. Pulled out so the rule can be tested without a ViewModel.
 */
fun deliveredOutstandingCents(totalIncl: Double, amountPaid: Double): Long =
    (rupeesToCents(totalIncl) - rupeesToCents(amountPaid)).coerceAtLeast(0)

/**
 * A job's issued bills, in the shop's company order (sort_order, then id; an unknown company
 * last). One on a one-company shop; a split visit's job carries ONE PER COMPANY — the tyre
 * company's and the services company's invoice of the same visit — and the card has to treat
 * them as the visit's bill, never just whichever the embed listed first. Drafts are not bills
 * yet and voids are history.
 */
fun jobBills(invoices: List<FlowInvoiceRefDto>, companies: List<mu.carfection.pos.core.network.CompanyDto>): List<FlowInvoiceRefDto> {
    val rank = companies.associate { it.id to it.sortOrder }
    return invoices.filter { it.docType == "invoice" && it.status != "void" && it.status != "draft" }
        .sortedWith(compareBy({ rank[it.legalEntityId] ?: Int.MAX_VALUE }, { it.legalEntityId ?: "" }, { it.number ?: "" }))
}

/** What a job still owes across ALL its open bills, and the bill the Checkout pad opens on. */
data class JobOwing(val openOn: FlowInvoiceRefDto, val outstandingCents: Long)

/**
 * The job's balance, every company's bill included. The card's "Collect balance" used to latch
 * the FIRST open bill's balance only: on a split visit the pad (which loads the visit's other
 * bill and owes their sum) then read that as a part payment and spread it over both bills,
 * leaving the visit half-owed — and when the first bill listed was the paid one, the button
 * never showed at all. Null when nothing is owed. Drafts count (a ready job's bill still is one).
 */
fun jobOwing(invoices: List<FlowInvoiceRefDto>, companies: List<mu.carfection.pos.core.network.CompanyDto>): JobOwing? {
    val rank = companies.associate { it.id to it.sortOrder }
    val open = invoices.filter { it.docType == "invoice" && it.status != "void" && it.status != "paid" }
        .filter { deliveredOutstandingCents(it.totalIncl, it.amountPaid) > 0 }
        .sortedWith(compareBy({ rank[it.legalEntityId] ?: Int.MAX_VALUE }, { it.legalEntityId ?: "" }, { it.number ?: "" }))
    if (open.isEmpty()) return null
    return JobOwing(open.first(), open.sumOf { deliveredOutstandingCents(it.totalIncl, it.amountPaid) })
}

/**
 * The bills of an IN-PROGRESS job that was settled before anyone marked it ready — every
 * issued bill on it paid in full, and at least one. Empty otherwise.
 *
 * Paying an in-progress bill at the counter ("Add to bill" → issue and take payment) does
 * not hand the car back — rightly, a prepaid car may still be in the bay — so the job sat
 * at "Mark ready (0/4 checklist)" with its money in the drawer and the car gone (JOB-49B3,
 * 27 Oct 2026). The card names the paid bill and offers the handover when this is
 * non-empty. Drafts are not bills yet and voids are history; neither counts. Pulled out so
 * the rule can be tested without a ViewModel.
 */
fun paidAheadBills(status: String, invoices: List<FlowInvoiceRefDto>): List<FlowInvoiceRefDto> {
    if (status != "in_progress") return emptyList()
    val billed = invoices.filter { it.docType == "invoice" && it.status != "void" && it.status != "draft" }
    return if (billed.isNotEmpty() && billed.all { it.status == "paid" }) billed else emptyList()
}

/**
 * Which words the invoice-amount dialog uses, because the same typed figure is stored
 * two different ways: on a net-quoting shop the amount is ex-VAT and the ledger adds
 * 15% on issue, while on a gross-quoting shop the typed figure IS the price and the
 * ledger extracts the VAT (price_includes_vat — see [JobsViewModel.issueInvoice]).
 * The old label always said "excl. VAT / added automatically", which lied on a gross
 * shop. Pulled out so the wording can be tested without a ViewModel.
 */
fun invoiceAmountSectionLabel(pricesInclVat: Boolean): String =
    if (pricesInclVat) "AMOUNT (Rs, incl. VAT)" else "AMOUNT (Rs, excl. VAT)"

fun invoiceAmountHint(pricesInclVat: Boolean): String =
    if (pricesInclVat) "VAT is already in this figure — it is stored as typed, not added."
    else "VAT 15% is added automatically when the invoice is issued."

data class JobsState(
    /** False at a shop with no WhatsApp: the invoice sheet offers email only. */
    val whatsapp: Boolean = true,
    val loading: Boolean = true,
    val jobs: List<JobBoardDto> = emptyList(),
    val technicians: List<TechnicianDto> = emptyList(),
    // Everyone ON the open job, not just its lead. jobs.technician_id stays the lead (every
    // report and the web read it); job_technicians carries the rest of the crew.
    val crew: List<String> = emptyList(), // app_user ids
    // The open job's comment thread — dated and attributed, unlike jobs.notes which is the
    // job's standing description.
    val comments: List<mu.carfection.pos.core.network.JobCommentDto> = emptyList(),
    val commentDraft: String = "",
    val commentBusy: Boolean = false,
    val activeJobId: String? = null,
    // The shop quotes VAT-inclusive shelf prices — show gross in the product picker. Display only.
    val pricesInclVat: Boolean = false,
    val busy: Boolean = false,
    val toast: String? = null,
    /** False on reception's tablet — a ready job's invoice is raised here, collected there. */
    val takesPayments: Boolean = true,
    val error: String? = null,
    // certificate issuing (from a finished ceramic job)
    val products: List<ProductEntity> = emptyList(),
    val certOpen: Boolean = false,
    val certProductId: String? = null,
    val certTermMonths: Int = 36,
    val certBusy: Boolean = false,
    // invoice a finished job
    /** Set when this job's bill should be built on the quote screen — the shell reads it
     *  and navigates, because the basket needs the catalogue and the board has none. */
    val goBillQuote: String? = null,
    val invoiceOpen: Boolean = false,
    val invoiceService: String = "",
    val invoiceAmountText: String = "",
    /** Which company bills the typed amount ("Billed by") — null on a one-company shop. */
    val invoiceCompanyId: String? = null,
    val invoiceBusy: Boolean = false,
    // raising the agreed-deposit bill from the job card
    val depositBusy: Boolean = false,
    // checklist add
    val addChecklistOpen: Boolean = false,
    // before/after photos for the open job (id → signed thumbnail URL)
    val photos: List<JobPhotoDto> = emptyList(),
    val photoUrls: Map<String, String> = emptyMap(),
    val photoUploading: String? = null, // "before" | "after" while a capture uploads
    // What the customer actually ordered — the service lines off the job's quote, so the work
    // order says what to do instead of making the tech open the quote to find out.
    val detailLines: List<mu.carfection.pos.core.network.QuoteLineDto> = emptyList(),
    // "View invoice": the job's bill, rebuilt from what the server stored — read it here,
    // print it, or send it. It is NOT in checkout's TO COLLECT once it is paid, which is why
    // sending the operator there showed them an empty screen.
    val viewInvoice: ReceiptDoc? = null,
    val viewInvoiceId: String? = null,
    /** Every bill of the visit (one per company on a split visit); Print and Send cover them all. */
    val viewInvoiceBills: List<FlowInvoiceRefDto> = emptyList(),
    /** The shop's issuing companies (cached) — orders a split visit's bills. */
    val companies: List<mu.carfection.pos.core.network.CompanyDto> = emptyList(),
    val viewInvoiceBusy: Boolean = false,
    val viewCustEmail: String? = null,
    val viewCustPhone: String? = null,
    val sendBusy: Boolean = false,
    val sendDone: String? = null,
    val sendError: String? = null,
    // Reschedule a booking's start time: date first, then time (same two-step as the
    // quote screen's "booked in for").
    val reschedDateOpen: Boolean = false,
    val reschedTimeOpen: Boolean = false,
    val reschedDayMs: Long? = null, // the day picked, waiting on a time
)

@HiltViewModel
class JobsViewModel @Inject constructor(
    private val api: PosApi,
    private val catalog: CatalogRepository,
    private val outbox: OutboxRepository,
    private val captures: CaptureBus,
    private val session: SessionRepository,
    private val openJobBus: OpenJobBus,
    private val billQuoteBus: mu.carfection.pos.core.data.BillQuoteBus,
    private val collectBus: mu.carfection.pos.core.data.CollectBus,
    private val printer: ReceiptPrinter,
    private val sendApi: DocumentSendApi,
    private val deviceRole: mu.carfection.pos.core.data.DeviceRoleRepository,
    private val a4: mu.carfection.pos.core.print.JobCardPrinter,
    // The till that rang it — issue_document stamps the service for the cash-up.
    // Null when nothing is open (workshop billing): the sale still lands in the day.
    private val till: mu.carfection.pos.core.data.TillRepository,
    private val appointmentFromJobBus: AppointmentFromJobBus,
    private val tray: mu.carfection.pos.core.data.SendTray,
) : ViewModel() {
    private var appUserId: String? = null
    private val _s = MutableStateFlow(JobsState())
    val state = _s.asStateFlow()
    private val checklistJson = kotlinx.serialization.json.Json { ignoreUnknownKeys = true }

    /** The camera round-trip is coordinated by [CaptureBus] — see its docs. */
    fun beginCapture(phase: String, file: File) = captures.begin("jobs:$phase", file)

    init {
        viewModelScope.launch { deviceRole.takesPayments.collect { t -> _s.update { it.copy(takesPayments = t) } } }
        viewModelScope.launch { catalog.hasWhatsAppFlow.collect { w -> _s.update { it.copy(whatsapp = w) } } }
        viewModelScope.launch { runCatching { catalog.tillCompanies() }.getOrNull()?.let { c -> _s.update { it.copy(companies = c) } } }
    }

    init {
        load()
        loadTechnicians()
        viewModelScope.launch { catalog.products.collect { p -> _s.update { it.copy(products = p) } } }
        viewModelScope.launch {
            catalog.pricesInclVatFlow.collect { incl -> _s.update { it.copy(pricesInclVat = incl) } }
        }
        viewModelScope.launch {
            captures.results.collect { r ->
                if (r.target.startsWith("jobs:")) {
                    addPhoto(r.target.substringAfter(':'), r.file.readBytes())
                    runCatching { r.file.delete() }
                }
            }
        }
        // The quote builder's "View job" asks the board to open a specific job (latched, so it
        // arrives even though this ViewModel is created only when the shell navigates to Jobs).
        viewModelScope.launch {
            openJobBus.pending.collect { jobId -> if (jobId != null) { openJobBus.consume(); open(jobId) } }
        }
        // Activity-scoped: close one operator's open work order + half-typed invoice/cert dialogs
        // on sign-out, so the next operator can't issue a stale amount under their own session.
        viewModelScope.launch {
            session.isLoggedIn.collect {
                if (it == false) _s.update { st ->
                    st.copy(
                        activeJobId = null, certOpen = false, certProductId = null,
                        invoiceOpen = false, invoiceService = "", invoiceAmountText = "",
                        addChecklistOpen = false, photos = emptyList(), photoUrls = emptyMap(),
                        photoUploading = null, error = null, toast = null,
                    )
                }
            }
        }
    }

    // ── certificate issuing ────────────────────────────────────────────────────
    /** Ceramic-ish products for the picker; falls back to all if nothing matches. */
    fun certProducts(s: JobsState): List<ProductEntity> {
        val hit = s.products.filter { p -> listOf("ceramic", "diamondbrite", "coat", "ppf", "graphene").any { p.name.contains(it, true) } }
        return hit.ifEmpty { s.products }
    }

    fun openCertIssue() = _s.update { it.copy(certOpen = true, certProductId = null, certTermMonths = 36) }
    fun closeCertIssue() = _s.update { it.copy(certOpen = false) }
    fun pickCertProduct(id: String) = _s.update { it.copy(certProductId = id) }
    fun pickCertTerm(months: Int) = _s.update { it.copy(certTermMonths = months) }

    fun issueCert() {
        val s = _s.value
        val job = active(s) ?: return
        val cid = job.customerId ?: run { _s.update { it.copy(toast = "This job has no customer") }; return }
        val vid = job.vehicleId ?: run { _s.update { it.copy(toast = "This job has no vehicle") }; return }
        _s.update { it.copy(certBusy = true) }
        viewModelScope.launch {
            runCatching {
                val tenant = catalog.tenantId() ?: error("Not synced")
                val next = nextCertNumber(runCatching { api.fetchCertNumbers() }.getOrDefault(emptyList()).map { it.number })
                val applied = LocalDate.now()
                val expires = applied.plusMonths(s.certTermMonths.toLong())
                api.insertCertificate(
                    NewCertificateDto(
                        tenantId = tenant, number = next, customerId = cid, vehicleId = vid,
                        productId = s.certProductId, jobId = job.id,
                        appliedAt = applied.toString(), warrantyMonths = s.certTermMonths, expiresAt = expires.toString(),
                    ),
                ).number
            }.onSuccess { num -> _s.update { it.copy(certBusy = false, certOpen = false, toast = "Certificate $num issued") } }
                .onFailure { e -> _s.update { it.copy(certBusy = false, toast = e.uiMessage("Couldn’t issue the certificate")) } }
        }
    }

    private fun nextCertNumber(existing: List<String>): String {
        val max = existing.mapNotNull { Regex("(\\d+)$").find(it)?.groupValues?.get(1)?.toIntOrNull() }.maxOrNull() ?: 0
        return "CERT-" + (max + 1).toString().padStart(4, '0')
    }

    // ── invoice a finished job (create_document_from_job → price → issue) ──────
    /**
     * A quoted job's bill is its quote — already priced, already signed. Raise it as-is
     * rather than opening a pad that asks the operator to retype what the customer has
     * agreed to. Only a job with no quote (a walk-in booked straight onto the board) has
     * nothing to inherit, and only that job gets the typed dialog.
     */
    fun openInvoice() {
        val j = active(_s.value) ?: return
        val quoteId = j.sourceQuoteId
        if (quoteId != null) {
            // Don't issue it here. The customer collecting their car is the one most likely
            // to be holding something they picked up while they waited, and the board has no
            // catalogue to add it from. Hand the quote to the quote screen, which does.
            billQuoteBus.request(quoteId)
            _s.update { it.copy(goBillQuote = quoteId) }
            return
        }
        _s.update {
            it.copy(
                invoiceOpen = true, invoiceService = j.notes?.ifBlank { null } ?: "Detailing service", invoiceAmountText = "",
                invoiceCompanyId = mu.carfection.pos.feature.quote.typedLineStartCompany(it.companies),
            )
        }
    }
    fun closeInvoice() = _s.update { it.copy(invoiceOpen = false) }
    /** The shell has navigated; stop asking. */
    fun clearGoBill() = _s.update { it.copy(goBillQuote = null) }
    fun setInvoiceService(t: String) = _s.update { it.copy(invoiceService = t) }
    fun setInvoiceCompany(id: String) = _s.update { it.copy(invoiceCompanyId = id) }
    fun setInvoiceAmount(t: String) = _s.update { it.copy(invoiceAmountText = t.filter { c -> c.isDigit() || c == '.' }) }

    fun issueInvoice() {
        val s = _s.value
        val job = active(s) ?: return
        val cid = job.customerId ?: run { note("This job has no customer"); return }
        val cents = parseMoneyToCents(s.invoiceAmountText)
        if (cents == null || cents <= 0) { note("Enter an amount"); return }
        _s.update { it.copy(invoiceBusy = true) }
        viewModelScope.launch {
            runCatching {
                val draft = api.createDocumentFromJob(job.id, "invoice")
                // The server, not this screen, knows whether the job has a signed quote —
                // a job can acquire one (an accepted revision) without its own immutable
                // source_quote_id ever changing, and this pad would then overwrite a bill
                // the customer signed with a figure someone typed. If it came priced from a
                // quote, leave every line exactly as agreed and just issue it.
                if (draft.sourceDocumentId == null) {
                    val doc = buildJsonObject {
                        put("id", draft.id); put("doc_type", "invoice"); put("customer_id", cid)
                        if (job.vehicleId != null) put("vehicle_id", job.vehicleId) else put("vehicle_id", JsonNull)
                        put("origin", "from_job")
                    }
                    // Full line shape like the counter/quote paths (web RpcDraftLine):
                    // the thin copy used to omit discount_kind/discount_amount/
                    // price_includes_vat and hardcoded vat_rate 15, so it diverged
                    // the moment the shop's VAT moved or the till quoted gross.
                    // The company the cashier picked bills it — an alignment can be the service
                    // company's, with no VAT, instead of always the main (VAT) one.
                    val company = s.invoiceCompanyId?.takeIf { id -> s.companies.size > 1 && s.companies.any { it.id == id } }
                    val vat = mu.carfection.pos.feature.quote.typedLineVat(s.companies, company, catalog.vatDefault())
                    // A typed amount is what the customer pays on a gross-quoting
                    // shop — store it as typed and let the ledger extract the VAT
                    // (price_includes_vat), same rule as the counter's ad-hoc lines.
                    val inclusive = catalog.pricesInclVat()
                    val lines = buildJsonArray {
                        add(buildJsonObject {
                            put("product_id", JsonNull); put("title", s.invoiceService.ifBlank { "Detailing service" })
                            put("description", JsonNull); put("description_richtext", JsonNull)
                            put("unit_label", JsonNull)
                            put("qty", 1); put("unit_price", centsToRupees(cents))
                            put("discount_pct", 0); put("discount_kind", "percent"); put("discount_amount", 0.0)
                            put("vat_rate", vat); put("sort_order", 0)
                            put("price_includes_vat", inclusive)
                            put("line_kind", JsonNull); put("vehicle_id", JsonNull)
                            if (company != null) put("legal_entity_id", company)
                        })
                    }
                    api.saveDraft(doc, lines)
                }
                // The till that rang it — this is what puts the sale under its service
                // on the cash-up. Null when nothing is open (workshop billing): the
                // sale still lands in the day, just not in a service.
                // A shop with several companies issues one invoice per company ("INV-12 + WS-3").
                if (draft.status == null || draft.status == "draft") api.issueBill(draft.id, "inv:${draft.id}", sessionId = till.current.value?.id)
                    .mapNotNull { it.number }.joinToString(" + ").ifEmpty { null }
                else draft.number
            }.onSuccess { n -> _s.update { it.copy(invoiceBusy = false, invoiceOpen = false, toast = "${n ?: "Invoice"} created — collect it in Checkout") } }
                .onFailure { e ->
                    val msg = if (e.message?.contains("already has", true) == true) "This job already has an invoice — collect it in Checkout" else e.uiMessage("Couldn’t create the invoice")
                    _s.update { it.copy(invoiceBusy = false, toast = msg) }
                }
        }
    }

    /**
     * Raise the agreed-deposit bill straight from the job card. The customer goes
     * to the cashier, who taps the new bill in TO COLLECT: the pad opens with the
     * deposit dialled in (latched — the cashier may open Checkout whenever, even
     * on this tablet later), and they can still change the figure.
     *
     * The bill is the FULL invoice, not a deposit-only slip — the deposit lands
     * as a part-payment and the balance stays for collection day. convert is
     * idempotent: a draft bill already standing is issued, never duplicated.
     * Double-bill refusals (a superseded quote's bill) surface in the toast.
     */
    fun raiseDepositBill() {
        val s0 = _s.value
        val job = active(s0) ?: return
        val quoteId = job.sourceQuoteId ?: run { note("This job has no quote"); return }
        if (job.sourceQuote?.checkoutGroupId != null) { note(SPLIT_VISIT_DEPOSIT); return }
        val deposit = job.sourceQuote?.depositDue
            ?.let { runCatching { rupeesToCents(it) }.getOrDefault(0) }
            .takeIf { (it ?: 0) > 0 }
            ?: run { note("No deposit was agreed on this job's quote"); return }
        if (s0.depositBusy) return
        _s.update { it.copy(depositBusy = true) }
        viewModelScope.launch {
            runCatching {
                val inv = api.convertQuoteToInvoice(quoteId)
                if (inv.status == null || inv.status == "draft")
                    api.issueBill(inv.id, "inv:${inv.id}", sessionId = till.current.value?.id)
                inv.id
            }.onSuccess { invoiceId ->
                // On a till this walks straight to Checkout with the pad dialled in; on a
                // quotation tablet there is nowhere to walk to (same rule as the quote
                // flow) — the bill waits in TO COLLECT and the toast says so.
                if (s0.takesPayments) collectBus.request(invoiceId, deposit)
                _s.update { it.copy(depositBusy = false, toast = "Deposit bill raised — waiting in TO COLLECT") }
                load()
            }.onFailure { e ->
                _s.update { it.copy(depositBusy = false, toast = e.uiMessage("Couldn't raise the deposit bill")) }
            }
        }
    }

    /**
     * The job card's deposit button for a deposit nobody agreed at signing ([depositOffer]):
     * raise the bill from the quote if none is issued, then open it on the pad with the
     * figure empty for the cashier to type. On a quotation tablet there is no pad — the
     * bill waits in TO COLLECT and the toast says where to take the money.
     *
     * Raising issues the bill, exactly as the agreed-deposit path does: a deposit needs a
     * real invoice to land in, so its price is fixed from here (extras later go on a
     * separate bill).
     */
    fun takeDeposit(onGo: () -> Unit) {
        val s0 = _s.value
        val job = active(s0) ?: return
        val agreed: Long = job.sourceQuote?.depositDue?.let { runCatching { rupeesToCents(it) }.getOrDefault(0L) } ?: 0L
        if (job.sourceQuote?.checkoutGroupId != null) { note(SPLIT_VISIT_DEPOSIT); return }
        when (val offer = depositOffer(job.status, job.sourceQuoteId, agreed, job.invoices)) {
            null -> note("Nothing to take a deposit on — this job has no bill or quote")
            is DepositOffer.Agreed -> raiseDepositBill()
            is DepositOffer.OnBill -> openDepositPad(offer.invoiceId, s0.takesPayments, onGo)
            DepositOffer.RaiseBill -> {
                val quoteId = job.sourceQuoteId ?: return
                if (s0.depositBusy) return
                _s.update { it.copy(depositBusy = true) }
                viewModelScope.launch {
                    runCatching {
                        val inv = api.convertQuoteToInvoice(quoteId)
                        if (inv.status == null || inv.status == "draft")
                            api.issueBill(inv.id, "inv:${inv.id}", sessionId = till.current.value?.id)
                        inv.id
                    }.onSuccess { invoiceId ->
                        _s.update { it.copy(depositBusy = false) }
                        load()
                        openDepositPad(invoiceId, s0.takesPayments, onGo)
                    }.onFailure { e ->
                        _s.update { it.copy(depositBusy = false, toast = e.uiMessage("Couldn't raise the bill for the deposit")) }
                    }
                }
            }
        }
    }

    private fun openDepositPad(invoiceId: String, takesPayments: Boolean, onGo: () -> Unit) {
        if (!takesPayments) {
            _s.update { it.copy(toast = "The bill is at the till — tap it in TO COLLECT, then Deposit.") }
            return
        }
        collectBus.request(invoiceId, amountCents = null, askAmount = true)
        close()
        onGo()
    }

    /**
     * The assignable roster. Re-read on every board load, not once at construction: this
     * ViewModel outlives tab switches, so a technician added in Settings never appeared on a
     * job until the whole app was restarted.
     */
    fun loadTechnicians() {
        viewModelScope.launch {
            runCatching { api.fetchTechnicians() }.onSuccess { t -> _s.update { it.copy(technicians = t) } }
        }
    }

    fun load() {
        loadTechnicians()
        _s.update { it.copy(loading = true) }
        viewModelScope.launch {
            runCatching { api.fetchJobs() }
                .onSuccess { j ->
                    // Overlay writes still sitting in the outbox — otherwise this server snapshot,
                    // which is behind the queue, would revert a checklist/assign edit the tech just
                    // made offline (and the next edit would be built on the reverted state).
                    val overlays = runCatching { outbox.pendingJobOverlays() }.getOrDefault(emptyMap())
                    val merged = if (overlays.isEmpty()) j else j.map { job ->
                        val o = overlays[job.id] ?: return@map job
                        job.copy(
                            checklist = o.checklist?.let { runCatching { checklistJson.decodeFromString<List<ChecklistItemDto>>(it.toString()) }.getOrNull() } ?: job.checklist,
                            technicianId = if (o.technicianQueued) o.technicianId else job.technicianId,
                        )
                    }
                    _s.update { it.copy(loading = false, jobs = merged) }
                }
                .onFailure { e -> _s.update { it.copy(loading = false, error = e.uiMessage()) } }
        }
    }

    // A delivered card leaves the board two ways: swiped away by staff, or aged off 48h
    // after the handover. Either way only the CARD goes — the job, its invoice and its
    // history are permanent (Documents/Reports).
    fun jobsFor(s: JobsState, col: JobCol): List<JobBoardDto> = s.jobs.filter { job ->
        job.status == col.key && (col != JobCol.DELIVERED || run {
            if (job.boardDismissedAt != null) return@run false
            val at = job.deliveredAt ?: return@run true
            val ms = epochOrNull(at) ?: return@run true
            System.currentTimeMillis() - ms < DELIVERED_WINDOW_MS
        })
    }

    // ── the job's invoice: read it, print it, send it ───────────────────────────
    /**
     * "View invoice": the job's bill — on a split visit, the company bill [billId] (the first
     * one when not given); the dialog's chips switch between the visit's bills.
     */
    fun openInvoiceView(billId: String? = null) {
        val job = active(_s.value) ?: return
        val bills = jobBills(job.invoices, _s.value.companies)
        val inv = bills.firstOrNull { it.id == billId } ?: bills.firstOrNull()
            ?: run { _s.update { it.copy(toast = "This job has no invoice yet") }; return }
        _s.update { it.copy(viewInvoiceBusy = true, viewInvoiceId = inv.id, viewInvoiceBills = bills, sendDone = null, sendError = null) }
        viewModelScope.launch {
            runCatching { invoiceSlip(job, inv.id) }
                .onSuccess { (h, doc) ->
                    if (_s.value.viewInvoiceId != inv.id) return@onSuccess // another chip was tapped since
                    _s.update {
                        it.copy(
                            viewInvoiceBusy = false, viewInvoice = doc,
                            viewCustEmail = h.customers?.email, viewCustPhone = h.customers?.phone,
                        )
                    }
                }
                .onFailure { e ->
                    if (_s.value.viewInvoiceId != inv.id) return@onFailure // another chip was tapped since
                    _s.update { it.copy(viewInvoiceBusy = false, viewInvoiceId = null, error = e.uiMessage("Couldn’t load the invoice")) }
                }
        }
    }

    /** A bill as the till prints it, rebuilt from what the server stored. */
    private suspend fun invoiceSlip(job: JobBoardDto, id: String): Pair<mu.carfection.pos.core.network.SaleHistoryDto, ReceiptDoc> {
        val h = api.fetchInvoice(id) ?: error("not found")
        return h to saleReceiptDoc(
            h, catalog.receiptBizFor(h.legalEntityId), catalog.vatDefault().toInt(),
            depositAgreedCents = job.sourceQuote?.depositDue
                ?.let { runCatching { rupeesToCents(it) }.getOrDefault(0) } ?: 0,
        )
    }

    fun closeInvoiceView() = _s.update {
        it.copy(viewInvoice = null, viewInvoiceId = null, viewInvoiceBills = emptyList(), viewInvoiceBusy = false, sendBusy = false, sendDone = null, sendError = null)
    }

    /** Reprint the same slips the till prints — every bill of the visit (a split visit is one
     *  invoice per company, and the customer takes both) — the printer is the only side effect. */
    fun printInvoice() {
        val s0 = _s.value
        val doc = s0.viewInvoice ?: return
        val job = active(s0)
        val others = s0.viewInvoiceBills.filter { it.id != s0.viewInvoiceId }
        viewModelScope.launch {
            runCatching {
                printer.printDoc(doc)
                if (job != null) others.forEach { b -> printer.printDoc(invoiceSlip(job, b.id).second) }
            }
                .onSuccess { _s.update { it.copy(toast = if (others.isEmpty()) "Sent to the printer" else "${others.size + 1} invoices sent to the printer") } }
                .onFailure { e -> _s.update { it.copy(toast = e.uiMessage("Couldn’t print — check the printer in Settings")) } }
        }
    }

    /**
     * The whole work order on one A4 sheet, through the system's print dialogue — the shop's
     * A4 printer is paired there, not in this app (the thermal till roll is). Everything the
     * sheet shows goes on paper: the car and its customer, what was ordered off the quote,
     * who is on it, checklist, notes, photos. The activity context comes from the screen
     * because PrintManager refuses to print from a background context.
     */
    fun printJobCard(ctx: android.content.Context) {
        val s = _s.value
        val j = active(s) ?: return
        if (s.busy) return
        _s.update { it.copy(busy = true) }
        viewModelScope.launch {
            runCatching {
                val biz = catalog.receiptBiz()
                // Names for the crew ids, lead first; an unsynced roster still names the
                // job's own technician so the paper never reads "Unassigned" wrongly.
                val crew = roster(j.id).mapNotNull { id -> s.technicians.firstOrNull { it.id == id }?.displayName }
                    .ifEmpty { listOfNotNull(j.technician?.displayName) }
                val html = mu.carfection.pos.core.print.jobCardHtml(biz, j, s.detailLines, crew, s.comments, s.photos, s.photoUrls)
                a4.print(ctx, html, "Job card ${j.id.take(4)}")
            }.onSuccess { _s.update { it.copy(busy = false, toast = "Pick the A4 printer in the print dialogue") } }
                .onFailure { e -> _s.update { it.copy(busy = false, toast = e.uiMessage("Couldn’t print the job card")) } }
        }
    }

    /** The server renders the invoice PDF and delivers it as the operator (email or WhatsApp).
     *  It runs in the background (core/data/SendTray): the PDF alone takes ~8 s to build, so the
     *  button frees at once and a card at the top of the screen says how it went. */
    fun sendInvoice(channel: String, to: String, note: String = "") {
        val id = _s.value.viewInvoiceId ?: return
        if (to.isBlank()) return
        // Every bill of the visit, the one on screen first: a split visit is one invoice per
        // company, and the customer is owed both.
        val ids = listOf(id) + _s.value.viewInvoiceBills.map { it.id }.filter { it != id }
        val numbers = _s.value.viewInvoiceBills.mapNotNull { b -> b.number }
        val via = if (channel == "email") "by email" else "on WhatsApp"
        val what = if (ids.size > 1) "${ids.size} invoices" else (numbers.firstOrNull() ?: "the invoice")
        if (_s.value.sendBusy) return
        // The invoice view stays open over the screen (a dialog sits above the tray's card), so it
        // keeps its own spinner and outcome line; the card covers leaving it mid-send.
        _s.update { it.copy(sendBusy = true, sendDone = null, sendError = null) }
        val pending = tray.start<String?>(
            key = "invoice:${ids.sorted().joinToString(",")}:$channel:${to.trim()}",
            sending = "Sending $what $via to ${to.trim()}…",
            sent = { (if (ids.size > 1) "${ids.size} invoices" else numbers.firstOrNull() ?: "Invoice") + " sent $via ✓" },
            error = { it },
        ) {
            // Every bill at the same time: each one's PDF takes ~8 s to build on the server.
            // An invoice is never issued by its send (only quotations are).
            val device = runCatching { session.deviceId() }.getOrNull()
            kotlinx.coroutines.coroutineScope {
                ids.map { each ->
                    async {
                        runCatching { sendApi.send(each, channel, to.trim(), note.trim().take(300), device).error }
                            .getOrElse { it.message ?: "Network error" }
                    }
                }.awaitAll()
            }.firstOrNull { it != null }
        }
        viewModelScope.launch {
            val err = runCatching { pending.await() }.getOrElse { it.message ?: "Network error" }
            _s.update { cur ->
                // A late reply must never stamp a different visit's dialog (switching between
                // this visit's own bills keeps it).
                if (cur.viewInvoiceId == null || cur.viewInvoiceId !in ids) cur.copy(sendBusy = false)
                else if (err == null) cur.copy(sendBusy = false, sendDone = (if (ids.size > 1) "${ids.size} invoices sent" else "Sent") + " $via ✓")
                else cur.copy(sendBusy = false, sendError = err)
            }
        }
    }

    /** Swipe a delivered card off the board. Optimistic: the card goes now, the write follows. */
    fun dismissDelivered(jobId: String) {
        val now = Instant.now().toString()
        _s.update { st -> st.copy(jobs = st.jobs.map { if (it.id == jobId) it.copy(boardDismissedAt = now) else it }, toast = "Cleared from the board") }
        viewModelScope.launch {
            runCatching { api.dismissJobCard(jobId, now) }
                .onFailure { e ->
                    // Put it back — a card that silently reappears on the next load is worse
                    // than one that never left.
                    _s.update { st ->
                        st.copy(
                            jobs = st.jobs.map { if (it.id == jobId) it.copy(boardDismissedAt = null) else it },
                            toast = e.uiMessage("Couldn’t clear the card — check the connection"),
                        )
                    }
                }
        }
    }
    fun active(s: JobsState): JobBoardDto? = s.jobs.firstOrNull { it.id == s.activeJobId }

    // Clear photoUploading too: it isn't job-scoped, so leaving it set would show a phantom
    // "Uploading…" (and a disabled capture button) on the next job opened.
    fun open(id: String) {
        // Clear the PREVIOUS job's crew and comments as well — showing one car's notes under
        // another's would be worse than showing none.
        _s.update {
            it.copy(
                activeJobId = id, photos = emptyList(), photoUrls = emptyMap(), photoUploading = null,
                detailLines = emptyList(), crew = emptyList(), comments = emptyList(), commentDraft = "",
            )
        }
        loadPhotos(id)
        loadJobDetail(id)
        // The ordered services, off the quote that stands for this job NOW — not the one it
        // was created from. An accepted revision moves the price and the work; source_quote_id
        // stays put on purpose, so reading it showed the job as first agreed.
        viewModelScope.launch {
            val fallback = _s.value.jobs.firstOrNull { it.id == id }?.sourceQuoteId
            (api.currentQuoteIdForJob(id) ?: fallback)?.let { quoteId ->
                runCatching { api.fetchQuoteLines(quoteId) }
                    .onSuccess { lines -> _s.update { if (it.activeJobId == id) it.copy(detailLines = lines) else it } }
            }
        }
    }
    fun close() = _s.update { it.copy(activeJobId = null, photos = emptyList(), photoUrls = emptyMap(), photoUploading = null) }

    fun bookNextAppointment(onNavigate: () -> Unit) {
        val job = active(_s.value) ?: return
        if (!canBookFollowUpFromJob(job.status)) {
            _s.update { it.copy(error = "Finish the job before booking its next appointment") }
            return
        }
        appointmentFromJobBus.request(job)
        close()
        onNavigate()
    }
    fun clearToast() = _s.update { it.copy(toast = null, error = null) }
    fun note(msg: String) = _s.update { it.copy(toast = msg) }

    // ── checklist add ──────────────────────────────────────────────────────────
    fun openAddChecklist() = _s.update { it.copy(addChecklistOpen = true) }
    fun closeAddChecklist() = _s.update { it.copy(addChecklistOpen = false) }

    fun addChecklistItem(label: String) {
        val id = _s.value.activeJobId ?: return
        val job = _s.value.jobs.firstOrNull { it.id == id } ?: return
        val text = label.trim()
        if (text.isBlank()) { _s.update { it.copy(addChecklistOpen = false) }; return }
        val updated = job.checklist + ChecklistItemDto(text, false)
        _s.update { st -> st.copy(addChecklistOpen = false, jobs = st.jobs.map { if (it.id == id) it.copy(checklist = updated) else it }) }
        val json = buildJsonArray { updated.forEach { add(buildJsonObject { put("label", it.label); put("done", it.done) }) } }
        viewModelScope.launch { outbox.enqueueSetChecklist(id, json, "Checklist +\"${text.take(20)}\"") }
    }

    fun removeChecklistItem(index: Int) {
        val id = _s.value.activeJobId ?: return
        val job = _s.value.jobs.firstOrNull { it.id == id } ?: return
        val updated = job.checklist.filterIndexed { i, _ -> i != index }
        _s.update { st -> st.copy(jobs = st.jobs.map { if (it.id == id) it.copy(checklist = updated) else it }) }
        val json = buildJsonArray { updated.forEach { add(buildJsonObject { put("label", it.label); put("done", it.done) }) } }
        viewModelScope.launch { outbox.enqueueSetChecklist(id, json, "Checklist −1") }
    }

    // ── before/after photos ─────────────────────────────────────────────────────
    private fun loadPhotos(jobId: String) = viewModelScope.launch {
        val list = runCatching { api.fetchJobPhotos(jobId) }.getOrDefault(emptyList())
        _s.update { it.copy(photos = list) }
        list.forEach { p ->
            runCatching { api.signedPhotoUrl(p.storagePath) }.onSuccess { url ->
                _s.update { st -> st.copy(photoUrls = st.photoUrls + (p.id to url)) }
            }
        }
    }

    /** Called after the camera writes the JPEG; uploads it and records the photo row. */
    fun addPhoto(phase: String, bytes: ByteArray) {
        val jobId = _s.value.activeJobId ?: return
        _s.update { it.copy(photoUploading = phase) }
        viewModelScope.launch {
            runCatching {
                val tenant = catalog.tenantId() ?: error("Not synced yet")
                api.uploadJobPhoto(tenant, jobId, phase, bytes)
            }.onSuccess { p ->
                val url = runCatching { api.signedPhotoUrl(p.storagePath) }.getOrNull()
                // The row is correctly tagged to jobId server-side; only reflect it in the on-screen
                // gallery if that job is still open (the user may have switched during the upload).
                _s.update { st ->
                    if (st.activeJobId != jobId) st
                    else st.copy(photoUploading = null, photos = st.photos + p, photoUrls = if (url != null) st.photoUrls + (p.id to url) else st.photoUrls, toast = "${phase.replaceFirstChar { it.uppercase() }} photo added")
                }
            }.onFailure { e ->
                _s.update { st -> if (st.activeJobId != jobId) st else st.copy(photoUploading = null, toast = "Couldn’t save the photo — ${e.uiMessage("try again")}") }
            }
        }
    }

    // ── crew + comments for the open job ──────────────────────────────────────
    /** Load both when a job is opened — they are what the detail sheet shows. */
    fun loadJobDetail(jobId: String) {
        viewModelScope.launch {
            val fetched = runCatching { api.fetchJobCrew(jobId) }.getOrDefault(emptyList()).map { it.appUserId }
            // Fold in anything still queued on this device — the server snapshot is behind the
            // outbox, so without this a crew change made on a dropped connection reads as lost.
            val crew = runCatching { outbox.overlayCrew(jobId, fetched) }.getOrDefault(fetched)
            val comments = runCatching { api.fetchJobComments(jobId) }.getOrDefault(emptyList())
            _s.update { it.copy(crew = crew, comments = comments) }
        }
    }

    /**
     * Everyone on the job, lead first. The lead lives on jobs.technician_id and the rest in
     * job_technicians, never both — the filter is defensive, so a stray duplicate row can't
     * show someone twice.
     */
    fun roster(jobId: String): List<String> {
        val lead = _s.value.jobs.firstOrNull { it.id == jobId }?.technicianId
        return listOfNotNull(lead) + _s.value.crew.filter { it != lead }
    }

    /**
     * One tap puts someone on the job or takes them off — the same rule as the quote's accept
     * panel, so the two screens behave alike. First on is the lead; take the lead off and the
     * next person is promoted, because a job with a crew should never be leaderless.
     */
    fun tapTech(jobId: String, appUserId: String) {
        val current = roster(jobId)
        when {
            appUserId !in current -> if (current.isEmpty()) setLead(jobId, appUserId) else addToCrew(jobId, appUserId)
            appUserId == current.first() -> promote(jobId, appUserId, current.getOrNull(1))
            else -> removeFromCrew(jobId, appUserId)
        }
    }

    private fun setLead(jobId: String, techId: String?) {
        val name = _s.value.technicians.firstOrNull { it.id == techId }?.displayName ?: "technician"
        _s.update { st -> st.copy(jobs = st.jobs.map { if (it.id == jobId) it.copy(technicianId = techId) else it }) }
        // Durable + idempotent: survives a dropped connection, replays safely on reconnect.
        viewModelScope.launch {
            outbox.enqueueAssignTech(jobId, techId, if (techId == null) "Unassign job" else "Assign $name")
        }
    }

    /**
     * Same rule as [setLead]: optimistic update, then a durably-queued write — a crew chip and
     * the lead picker are the same kind of action to the operator, so a dropped connection must
     * not make one of them stick and the other vanish.
     */
    private fun addToCrew(jobId: String, appUserId: String) {
        val name = _s.value.technicians.firstOrNull { it.id == appUserId }?.displayName ?: "technician"
        _s.update { it.copy(crew = it.crew + appUserId) }
        viewModelScope.launch {
            val tenant = catalog.tenantId() ?: return@launch
            outbox.enqueueAddCrew(jobId, appUserId, tenant, "Add $name")
        }
    }

    private fun removeFromCrew(jobId: String, appUserId: String) {
        val name = _s.value.technicians.firstOrNull { it.id == appUserId }?.displayName ?: "technician"
        _s.update { it.copy(crew = it.crew - appUserId) }
        viewModelScope.launch { outbox.enqueueRemoveCrew(jobId, appUserId, "Remove $name") }
    }

    /**
     * The lead steps off. Whoever is next moves out of job_technicians and onto the job itself —
     * their crew row goes FIRST, so a failure there leaves the old lead in place rather than
     * booking one person into both seats.
     */
    private fun promote(jobId: String, outgoing: String, next: String?) {
        if (next == null) {
            setLead(jobId, null)
            // Defensive: a job carrying the duplicated backfilled crew row the 29 July migration
            // is cleaning up (job_technicians used to gain a row for the lead too) would otherwise
            // have the outgoing lead reappear on the next refresh — roster() folds job_technicians
            // back in once the lead slot is empty. The composite key (job_id, app_user_id) makes
            // a redundant delete harmless when no such row exists.
            _s.update { it.copy(crew = it.crew - outgoing) }
            viewModelScope.launch { outbox.enqueueRemoveCrew(jobId, outgoing, "Remove technician") }
            return
        }
        _s.update { it.copy(crew = it.crew - next) }
        viewModelScope.launch {
            runCatching { api.removeJobTechnician(jobId, next) }
                .onSuccess { setLead(jobId, next) }
                .onFailure { e -> _s.update { st -> st.copy(crew = st.crew + next, error = e.uiMessage()) } }
        }
    }

    fun setCommentDraft(v: String) = _s.update { it.copy(commentDraft = v) }

    fun addComment(jobId: String) {
        val body = _s.value.commentDraft.trim()
        if (body.isBlank()) return
        _s.update { it.copy(commentBusy = true) }
        viewModelScope.launch {
            val tenant = catalog.tenantId()
            runCatching {
                requireNotNull(tenant) { "not synced" }
                api.addJobComment(
                    mu.carfection.pos.core.network.NewJobCommentDto(
                        tenantId = tenant, jobId = jobId, body = body,
                        createdBy = appUserId ?: api.currentAppUserId()?.also { appUserId = it },
                    ),
                )
            }.onSuccess {
                _s.update { it.copy(commentDraft = "", commentBusy = false) }
                loadJobDetail(jobId)
            }.onFailure { e -> _s.update { it.copy(commentBusy = false, error = e.uiMessage()) } }
        }
    }


    fun toggleChecklist(index: Int) {
        val id = _s.value.activeJobId ?: return
        val job = _s.value.jobs.firstOrNull { it.id == id } ?: return
        if (job.status == "delivered") { _s.update { it.copy(toast = "Job already delivered") }; return }
        val updated = job.checklist.mapIndexed { i, c -> if (i == index) c.copy(done = !c.done) else c }
        _s.update { st -> st.copy(jobs = st.jobs.map { if (it.id == id) it.copy(checklist = updated) else it }) }
        val json = buildJsonArray { updated.forEach { add(buildJsonObject { put("label", it.label); put("done", it.done) }) } }
        val done = updated.count { it.done }
        viewModelScope.launch { outbox.enqueueSetChecklist(id, json, "Checklist $done/${updated.size}") }
    }

    fun startJob() {
        val id = _s.value.activeJobId ?: return
        if (_s.value.busy) return
        _s.update { it.copy(busy = true) }
        viewModelScope.launch {
            runCatching { api.startJob(id, Instant.now().toString()) }
                .onSuccess { _s.update { it.copy(busy = false, toast = "Job started") }; load() }
                .onFailure { e -> _s.update { it.copy(busy = false, error = e.uiMessage()) } }
        }
    }

    // ── Reschedule a booking (date → time, same two-step as the quote screen) ───
    fun openReschedule() = _s.update { it.copy(reschedDateOpen = true, reschedDayMs = null) }
    fun closeReschedule() = _s.update { it.copy(reschedDateOpen = false, reschedTimeOpen = false, reschedDayMs = null) }

    /** Day chosen — the DatePicker hands back UTC midnight; keep just the calendar day. */
    fun pickRescheduleDate(utcMillis: Long) = _s.update {
        it.copy(reschedDayMs = utcMillis, reschedDateOpen = false, reschedTimeOpen = true)
    }

    /** Time chosen — combine with the held day in the device's zone, send to the server,
     *  reload (which re-arms the alarms from the new scheduled_at). */
    fun pickRescheduleTime(hour: Int, minute: Int) {
        val jobId = _s.value.activeJobId ?: return
        val dayMs = _s.value.reschedDayMs ?: return
        val day = Instant.ofEpochMilli(dayMs).atZone(ZoneOffset.UTC).toLocalDate()
        val iso = day.atTime(hour, minute).atZone(ZoneId.systemDefault()).toInstant().toString()
        _s.update { it.copy(reschedTimeOpen = false, reschedDayMs = null, busy = true) }
        viewModelScope.launch {
            runCatching { api.setJobSchedule(jobId, iso) }
                .onSuccess { _s.update { it.copy(busy = false, toast = "Rescheduled") }; load() }
                .onFailure { e -> _s.update { it.copy(busy = false, error = e.uiMessage()) } }
        }
    }

    /**
     * Cancel a scheduled/in-progress job (owner/manager — the server enforces it). The
     * bill resolves in the same transaction: draft deleted, unpaid voided, paid money
     * refunded by a booked credit note.
     */
    fun cancelJob(reason: String) {
        val id = _s.value.activeJobId ?: return
        if (_s.value.busy) return
        _s.update { it.copy(busy = true) }
        viewModelScope.launch {
            runCatching { api.cancelJob(id, reason) }
                .onSuccess { _s.update { it.copy(busy = false, toast = "Job cancelled — bill resolved") }; load() }
                .onFailure { e -> _s.update { it.copy(busy = false, error = e.uiMessage()) } }
        }
    }

    /**
     * Prepaid pickup: the bill was settled while the car was still being worked on, so
     * checkout has nothing left to collect — the handover is recorded straight from the
     * card. The server refuses unless the job is READY and its invoice is PAID.
     */
    fun deliverPaidJob() {
        val id = _s.value.activeJobId ?: return
        if (_s.value.busy) return
        _s.update { it.copy(busy = true) }
        viewModelScope.launch {
            runCatching { api.deliverPaidJob(id) }
                .onSuccess { _s.update { it.copy(busy = false, toast = "Delivered — car collected") }; load() }
                .onFailure { e -> _s.update { it.copy(busy = false, error = e.uiMessage()) } }
        }
    }

    /**
     * Paid at the counter while still in progress, and the car has gone: finish and deliver
     * in one server step (see [paidAheadBills]). The server re-checks every bill is settled
     * and refuses otherwise, leaving the job where it was.
     */
    fun handBackPaidJob() {
        val id = _s.value.activeJobId ?: return
        if (_s.value.busy) return
        _s.update { it.copy(busy = true) }
        viewModelScope.launch {
            runCatching { api.handBackPaidJob(id) }
                .onSuccess { _s.update { it.copy(busy = false, toast = "Delivered — car collected") }; load() }
                .onFailure { e -> _s.update { it.copy(busy = false, error = e.uiMessage()) }; load() }
        }
    }

    // ── job timer pause/resume ─────────────────────────────────────────────────
    private fun isoToInstant(iso: String?): Instant? =
        iso?.let { runCatching { java.time.OffsetDateTime.parse(it).toInstant() }.getOrNull() }

    /** Pause when running, resume when paused — optimistic, then persisted. */
    fun togglePause() {
        val id = _s.value.activeJobId ?: return
        val job = _s.value.jobs.firstOrNull { it.id == id } ?: return
        if (job.status != "in_progress") return
        if (_s.value.busy) return
        val now = Instant.now()
        val pausedSince = isoToInstant(job.pausedAt)
        val (at, ms, note) =
            if (pausedSince == null) Triple(now.toString(), job.pausedMs, "Timer paused")
            else Triple(null, job.pausedMs + (now.toEpochMilli() - pausedSince.toEpochMilli()).coerceAtLeast(0), "Timer running")
        _s.update { st -> st.copy(jobs = st.jobs.map { if (it.id == id) it.copy(pausedAt = at, pausedMs = ms) else it }, toast = note) }
        viewModelScope.launch {
            runCatching { api.setJobPause(id, at, ms) }
                .onFailure { e -> _s.update { it.copy(error = e.uiMessage()) }; load() }
        }
    }

    fun markReady() {
        val id = _s.value.activeJobId ?: return
        if (_s.value.busy) return
        val job = _s.value.jobs.firstOrNull { it.id == id }
        // Settled at the counter already: there is no bill to wait at checkout, and saying
        // there is sent staff looking for one (and fearing a second) — JOB-49B3.
        val paidAlready = job != null && paidAheadBills(job.status, job.invoices).isNotEmpty()
        _s.update { it.copy(busy = true) }
        viewModelScope.launch {
            runCatching {
                // A job marked ready while paused: close the open pause first, so the
                // recorded time-on-job stops at the pause, not at collection.
                val pausedSince = isoToInstant(job?.pausedAt)
                if (job != null && pausedSince != null) {
                    val folded = job.pausedMs + (Instant.now().toEpochMilli() - pausedSince.toEpochMilli()).coerceAtLeast(0)
                    api.setJobPause(id, null, folded)
                }
                api.markJobReady(id)
            }
                .onSuccess {
                    // The bill exists the moment the car is ready: a quote-backed job's
                    // priced invoice is created + issued NOW (idempotent), so checkout's
                    // TO COLLECT already has it when the customer walks up.
                    val quoteId = job?.sourceQuoteId
                    val invoiced = !paidAlready && quoteId != null && runCatching { ensureQuoteDraftBill(quoteId) }.isSuccess
                    _s.update {
                        it.copy(
                            busy = false,
                            toast = when {
                                paidAlready -> "Ready — bill already paid. Tap \"Car collected\" when they pick it up"
                                invoiced -> "Ready — invoice waiting at checkout"
                                quoteId != null -> "Ready — invoice pending; Go to checkout will retry"
                                else -> "Marked ready for collection"
                            },
                        )
                    }
                    load()
                }
                .onFailure { e ->
                    _s.update { it.copy(busy = false, error = e.uiMessage()) }
                    load() // re-sync: a half-applied sequence (pause folded, ready failed) must not retry from stale local state
                }
        }
    }

    /**
     * The job's priced invoice, created + issued exactly once.
     *
     * The quote id here is only a way in, never the price: convert_quote_to_invoice
     * re-resolves it to the quote the customer signed LAST for this job, so a car whose
     * quote was revised is billed at the figure they agreed, not the one they refused.
     *
     * Replay-safe on both layers: convert_quote_to_invoice hands back the live invoice if
     * there already is one, and the issue is keyed on the DOCUMENT rather than the quote.
     * Keying it on the quote meant that voiding a bill — an ordinary correction at the
     * counter — burned the key: the fresh invoice could never be issued under it, and the
     * job became permanently un-billable from the tablet.
     */
    /**
     * The ready car's bill, RAISED BUT NOT ISSUED.
     *
     * It used to be issued here, the moment the job was marked ready, so checkout's TO COLLECT
     * had it before the customer walked up. That was fast and it was also a closed door: an
     * issued invoice is fiscally locked, and the customer collecting their car is exactly the
     * one who arrives at the counter holding something they picked up while they waited.
     *
     * So it stays a draft until they pay. TO COLLECT lists it either way; issuing happens in
     * collectOnInvoice, which is also where the fiscal number, the stock movement and the till
     * stamp belong — at the till, on the day the money is actually taken.
     */
    private suspend fun ensureQuoteDraftBill(quoteId: String) {
        api.convertQuoteToInvoice(quoteId)
    }

    /**
     * A delivered car that left OWING: latch its outstanding balance for the pad and walk
     * there. A delivered job's paid invoice is not in Checkout's TO COLLECT, so "view
     * invoice" was the only door and it opened no pay path — the balance sat readable but
     * uncollectable from the board.
     *
     * The latch carries the live outstanding figure ([deliveredOutstandingCents]), which
     * the cashier can still change at the pad; the counter's own visibility rules still
     * apply when it opens. On a quotation tablet there is no Checkout to walk to — same
     * rule as [goToCheckout] — so the latch waits in TO COLLECT and the toast says so.
     */
    fun collectDeliveredBalance(onGo: () -> Unit) {
        val s0 = _s.value
        val job = active(s0) ?: return
        // Any open bill: issued, partly paid, or the draft a ready job's bill still is — and on
        // a split visit, EVERY company's bill: the pad owes their sum (see [jobOwing]).
        // Paid and voided are settled history, not something to collect.
        val owing = jobOwing(job.invoices, s0.companies) ?: run { note("Nothing left to collect on this job"); return }
        collectBus.request(owing.openOn.id, owing.outstandingCents)
        if (!s0.takesPayments) {
            _s.update { it.copy(toast = "The bill is at the till — collect it there.") }
        } else {
            close()
            onGo()
        }
    }

    /**
     * The ready job's bill. On a till this ensures the invoice exists and then walks the
     * operator to Checkout. On a quotation tablet the invoice is raised exactly the same —
     * that is reception's step, and it is what puts the bill in TO COLLECT — but there is
     * nowhere to walk to, so it says where the money is taken instead.
     */
    fun goToCheckout(onGo: () -> Unit) {
        val quotationOnly = !_s.value.takesPayments
        // On a till: close the sheet and walk to Checkout, exactly as before. On a quotation
        // tablet: stay put and say where the money is taken — closing the sheet would hide
        // the confirmation the operator needs to read.
        fun finish(closeSheet: Boolean) {
            // "The bill is at the till", not "invoice raised": two of the three paths here reach
            // this with an invoice that already existed, and the common one (a job marked ready
            // already auto-invoices) never raises anything. Both are true of the bill's location.
            if (quotationOnly) _s.update { it.copy(toast = "The bill is at the till — collect it there.") }
            else { if (closeSheet) close(); onGo() }
        }
        val job = active(_s.value) ?: run { finish(closeSheet = false); return }
        val quoteId = job.sourceQuoteId
        val hasLiveInvoice = job.invoices.any { it.docType == "invoice" && it.status != "void" && it.status != "draft" }
        if (quoteId == null || hasLiveInvoice) { finish(closeSheet = true); return }
        _s.update { it.copy(busy = true) }
        viewModelScope.launch {
            runCatching { ensureQuoteDraftBill(quoteId) }
                .onSuccess { _s.update { it.copy(busy = false) }; finish(closeSheet = true) }
                .onFailure { e -> _s.update { it.copy(busy = false, error = e.uiMessage("Couldn't create the invoice — check the connection and try again")) } }
        }
    }
}
