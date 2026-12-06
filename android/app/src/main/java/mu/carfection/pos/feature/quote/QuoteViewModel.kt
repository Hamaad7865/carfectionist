package mu.carfection.pos.feature.quote

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.add
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import mu.carfection.pos.core.data.CatalogRepository
import mu.carfection.pos.core.data.DiscountMode
import mu.carfection.pos.core.data.KindFilter
import mu.carfection.pos.core.data.IntakeHandoff
import mu.carfection.pos.core.data.IntakeHandoffBus
import mu.carfection.pos.core.data.OpenJobBus
import mu.carfection.pos.core.data.SessionRepository
import mu.carfection.pos.core.database.ProductEntity
import mu.carfection.pos.core.rich.bulletsToRichDoc
import mu.carfection.pos.core.rich.isBulletsOnly
import mu.carfection.pos.core.rich.parseRichDoc
import mu.carfection.pos.core.rich.richDocToJson
import mu.carfection.pos.core.rich.richToPlainText
import mu.carfection.pos.core.money.Allowance
import mu.carfection.pos.core.money.AllowanceLineInput
import mu.carfection.pos.core.money.CARWASH_MAX_PCT
import mu.carfection.pos.core.money.DEFAULT_POLICIES
import mu.carfection.pos.core.money.PolicyDefaults
import mu.carfection.pos.core.money.DiscountPolicy
import mu.carfection.pos.core.money.DocDiscount
import mu.carfection.pos.core.money.DocDiscountTotals
import mu.carfection.pos.core.money.DocLineIn
import mu.carfection.pos.core.money.centsToPlainText
import mu.carfection.pos.core.money.centsToRupees
import mu.carfection.pos.core.money.computeAllowance
import mu.carfection.pos.core.money.computeDocTotals
import mu.carfection.pos.core.money.formatMUR
import mu.carfection.pos.core.money.grossCents
import mu.carfection.pos.core.money.shelfCents
import mu.carfection.pos.core.money.lineAllowanceCents
import mu.carfection.pos.core.money.netFromGrossCents
import mu.carfection.pos.core.money.parseMoneyToCents
import mu.carfection.pos.core.money.policyOf
import mu.carfection.pos.core.money.rupeesToCents
import mu.carfection.pos.core.network.OverrideApi
import mu.carfection.pos.core.network.OverrideOutcome
import mu.carfection.pos.core.network.PosApi
import mu.carfection.pos.core.network.QuoteLineDto
import mu.carfection.pos.core.network.QuoteRowDto
import mu.carfection.pos.core.network.SendOutcome
import mu.carfection.pos.core.network.JobBillDto
import mu.carfection.pos.core.network.SupersededBill
import mu.carfection.pos.core.network.TechnicianDto
import mu.carfection.pos.core.network.UserNameDto
import mu.carfection.pos.core.network.keepsQuoteTogether
import mu.carfection.pos.core.network.pinErrorCopy
import mu.carfection.pos.core.network.uiMessage
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.ZoneOffset
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import javax.inject.Inject

enum class QuoteMode { LIST, BUILDER }

data class QuoteLine(
    val productId: String?,
    val title: String,
    val priceText: String, // unit price (Rs, excl VAT) — editable raw input
    val vatRate: Double,
    val qty: Int = 1,
    val discountMode: DiscountMode = DiscountMode.PCT,
    val discountPct: Int = 0,
    val discountAmtText: String = "", // Rs off, VAT-inclusive (matches the DB's semantics)
    val expanded: Boolean = false,
    /** Flat text mirror of [richJson]. Printed by anything that cannot read a tree. */
    val description: String? = null,
    /**
     * The line's rich description, carried opaquely.
     *
     * The tablet renders this and can author bullets into it, but it deliberately
     * does NOT reshape it: a quote drafted at the desk may hold marks and a table
     * this screen has no editor for, and save_draft replaces every line on every
     * save. Carrying the tree untouched is what stops a tablet save erasing work
     * done in the back office.
     */
    val richJson: JsonElement? = null,
    /** Free word beside the quantity — "panels", "hrs". "" = none. */
    val unitLabel: String = "",
    // priceText is what staff SEE and TYPE. When the shop quotes gross that is the shelf
    // price, and unitCents converts it back to the net the ledger stores — one direction
    // only, so nothing drifts while the field is being edited.
    val priceIsGross: Boolean = false,
    // 'service' | 'product' — stated when the line was TYPED IN, because nothing else can
    // say what a line with no product behind it is. Null on a catalogue line: the product's
    // own kind answers, and copying it here would only let the two drift.
    val lineKind: String? = null,
    // 'none' | 'carwash' | 'free' — the most this line may be discounted (Allowance.kt#policyOf).
    // Resolved when the line is added or reopened, not read live from the catalogue: a product
    // whose policy changes after the line was picked must not silently reprice a basket the
    // cashier already built — same reason unitCents is a snapshot, not a live lookup.
    val discountPolicy: DiscountPolicy = "none",
    // The owner's live discount rules, stamped when the line is added or reopened and
    // re-stamped on a settings sync (QuoteViewModel). Defaulted to the constants so a
    // copy() that forgets them, or a test that omits them, clamps exactly as before —
    // the same shape CartLine carries on the counter.
    val carwashPct: Double = CARWASH_MAX_PCT.toDouble(),
    val policyDefaults: PolicyDefaults = DEFAULT_POLICIES,
    /** True: the typed price IS the VAT-inclusive figure, stored as typed — the ledger
     *  extracts the VAT (price_includes_vat, 20260812000020), so 1000 stays 1000.00.
     *  Set on lines added or re-priced under gross quoting; reopened old lines keep
     *  their stored net until someone actually types a new price. */
    val priceInclusive: Boolean = false,
    /**
     * Which car this charge is for. Null on a line that belongs to no car — a bottle of
     * shampoo across the counter — and on every line of an ordinary one-car quote, where
     * the document header already says which car it is.
     */
    val vehicleId: String? = null,
    /**
     * A hand-typed line's company ("Billed by"), on a shop with several. Null on a catalogue
     * line — it follows its product — and on a one-company shop. Carried like everything else:
     * save_draft re-inserts every line, and a line sent without it falls back to the draft's.
     */
    val companyId: String? = null,
) {
    val unitCents: Long get() {
        val typed = (parseMoneyToCents(priceText) ?: 0L).coerceAtLeast(0)
        return when {
            priceInclusive -> typed // the typed gross IS the stored unit
            priceIsGross -> netFromGrossCents(typed, vatRate)
            else -> typed
        }
    }

    /** This line as the allowance module wants it — qty/price/policy are all it needs. */
    private val allowanceInput: AllowanceLineInput
        get() = AllowanceLineInput(qty.toDouble(), unitCents, vatRate, discountPolicy, priceInclusive = priceInclusive)

    /** Rs discount as TYPED, VAT-inclusive. Clamped to [lineAllowanceCents] on a carwash line,
     *  so a typed figure can never ask for more than the owner's 5% rule permits. */
    val discountAmtCents: Long get() {
        val typed = (parseMoneyToCents(discountAmtText) ?: 0L).coerceAtLeast(0)
        return if (discountPolicy == "carwash") typed.coerceAtMost(lineAllowanceCents(allowanceInput, carwashPct)) else typed
    }
}

/**
 * One line, as save_draft wants it.
 *
 * Pulled out of the view model so it can be tested without one. It is the single
 * place the tablet decides what a line sends, and the place a hard-coded null once
 * cost every description on the document.
 */
/**
 * A stored line, back into the builder's shape.
 *
 * One copy, because the bill reads lines too and its own hand-rolled version quietly
 * dropped description, richtext and unit_label — which save_draft then wrote back as
 * nulls the next time the basket was opened.
 *
 * [products] is the synced catalogue cache — QUOTE_LINE_COLUMNS carries no product join,
 * so the line's policy is resolved the same way the DB resolves it at
 * app.document_discount_limits: the product this line names, looked up locally.
 */
fun storedLine(
    l: QuoteLineDto,
    gross: Boolean,
    products: List<ProductEntity>,
    carwashPct: Double = CARWASH_MAX_PCT.toDouble(),
    policyDefaults: PolicyDefaults = DEFAULT_POLICIES,
): QuoteLine {
    val product = products.firstOrNull { it.id == l.productId }
    val effectiveKind = l.lineKind ?: product?.kind ?: "service"
    return QuoteLine(
        productId = l.productId,
        title = l.title,
        // A flagged line's stored unit IS the typed shelf figure — show it as stored;
        // re-grossing it would put the VAT on twice (price_includes_vat, 20260812000020).
        priceText = centsToPlainText(rupeesToCents(l.unitPrice).let { unit ->
            if (l.priceIncludesVat) unit else if (gross) grossCents(unit, l.vatRate) else unit
        }),
        priceIsGross = gross,
        priceInclusive = l.priceIncludesVat,
        vatRate = l.vatRate,
        qty = l.qty.toInt().coerceAtLeast(1),
        discountMode = if (l.discountKind == "amount") DiscountMode.AMT else DiscountMode.PCT,
        discountPct = l.discountPct.toInt(),
        discountAmtText = if (l.discountKind == "amount" && l.discountAmount > 0) centsToPlainText(rupeesToCents(l.discountAmount)) else "",
        lineKind = l.lineKind,
        discountPolicy = policyOf(product?.discountPolicy, effectiveKind, policyDefaults),
        carwashPct = carwashPct,
        policyDefaults = policyDefaults,
        description = l.description,
        richJson = l.descriptionRichtext,
        vehicleId = l.vehicleId,
        unitLabel = l.unitLabel.orEmpty(),
        companyId = if (l.productId == null) l.legalEntityId else null,
    )
}

fun quoteLineJson(l: QuoteLine, sortOrder: Int): JsonObject = buildJsonObject {
    if (l.productId != null) put("product_id", l.productId) else put("product_id", JsonNull)
    put("title", l.title)
    // Carried, never invented. save_draft deletes and re-inserts every line, so
    // anything this payload omits is deleted from the document.
    if (l.description.isNullOrBlank()) put("description", JsonNull) else put("description", l.description)
    put("description_richtext", l.richJson ?: JsonNull)
    if (l.unitLabel.isBlank()) put("unit_label", JsonNull) else put("unit_label", l.unitLabel.trim())
    put("qty", l.qty)
    put("unit_price", centsToRupees(l.unitCents))
    put("discount_pct", if (l.discountMode == DiscountMode.PCT) l.discountPct else 0)
    put("discount_kind", if (l.discountMode == DiscountMode.AMT) "amount" else "percent")
    put("discount_amount", if (l.discountMode == DiscountMode.AMT) centsToRupees(l.discountAmtCents) else 0.0)
    put("vat_rate", l.vatRate)
    put("sort_order", sortOrder)
    put("price_includes_vat", l.priceInclusive)
    // Only a typed-in line states one; a catalogue line leaves it to the product.
    if (l.lineKind != null) put("line_kind", l.lineKind) else put("line_kind", JsonNull)
    // Which car the charge is for. Carried, never invented: save_draft re-inserts every
    // line, so omitting this would strip the grouping off a quote on its next save.
    if (l.vehicleId != null) put("vehicle_id", l.vehicleId) else put("vehicle_id", JsonNull)
    // A typed line's company, as picked. A catalogue line never sends one: it follows its product.
    if (l.productId == null && l.companyId != null) put("legal_entity_id", l.companyId)
}

/** A car on the quotation — the heading its charges sit under. */
data class QuoteCar(val id: String, val plate: String?, val label: String)

/**
 * A job card this quotation produced, and the car it is for. Three cars on one quotation
 * means three of these — [QuoteState.jobId] is the first, which is all `documents.job_id`
 * ever knew and why "View job" used to open the same card whichever car you meant.
 */
data class QuoteJobRef(val id: String, val plate: String?, val label: String) {
    /** "JOB-11DF" — the board's own short reference for the card. */
    val code: String get() = "JOB-" + id.take(4).uppercase()
}

/**
 * The board's cards as the quotation screen names them: the plate, the car, and the
 * JOB-XXXX reference. A car with nothing recorded but a plate still reads as a car rather
 * than a blank row, and the order the board returned is kept — that is the order the cars'
 * charges first appear on the quotation.
 */
internal fun quoteJobRefs(rows: List<mu.carfection.pos.core.network.QuoteJobDto>): List<QuoteJobRef> =
    rows.map { r ->
        QuoteJobRef(
            r.id, r.vehicles?.plate,
            listOfNotNull(r.vehicles?.make, r.vehicles?.model).joinToString(" ").ifBlank { "Vehicle" },
        )
    }

/**
 * The "not for a car" bucket in the car list — a bottle of wax off the shelf, a call-out
 * fee. Selectable like a car so those charges have somewhere to be typed, and never a real
 * vehicle id: it stands for the absence of one.
 */
const val NO_CAR = "__none__"

/** One bill raised against a quote, as the quote screen shows it. */
data class BillRef(
    val id: String,
    val number: String?,
    val status: String,
    val totalCents: Long,
    /**
     * What is on it BEYOND the quote's own lines — the things picked up at the counter.
     *
     * Held here rather than in a field of its own, because a field of its own leaked: it
     * survived into the next quote the operator started, and TESTQ-00021 showed a bottle
     * bought on TESTQ-00019 as "also on their bill". Hanging off the bill makes that
     * impossible — clear the bills and the extras go with them.
     */
    val extras: List<QuoteLine> = emptyList(),
) {
    /** Still being added to — it has no number yet and nothing is owed on it. */
    val isDraft: Boolean get() = status == "draft"
}

/**
 * May a latched bill-on-open fire for the quote on screen?
 *
 * The latch is armed by the jobs board for ONE quote, but its lines arrive later — and a
 * failed load used to leave the flag set, so the NEXT quote opened inherited somebody
 * else's billing. The armed quote id travels with the flag, and the fire needs all three:
 * the flag still armed, the lines actually loaded, and the open quote still the one that
 * armed it. Pulled out so the rule can be tested without a ViewModel.
 */
fun shouldFirePendingBill(pendingArmed: Boolean, armedQuoteId: String?, openQuoteId: String?, linesLoaded: Boolean): Boolean =
    pendingArmed && linesLoaded && armedQuoteId != null && armedQuoteId == openQuoteId

/**
 * A brand-new quote is in no visit and under no company yet. Both were kept from the quote
 * open before it, so a new draft listed the last visit's quotes under "This visit" (their
 * "open →" led to the old quote), counted them on Send, refused billing as a split visit,
 * and put a hand-typed line under the last quote's company.
 *
 * Nor does it hold the last quote's OWNER APPROVAL: an approval names one document. A quote
 * started from reception kept it, so the builder let a discount through that the database then
 * refused — after the customer had signed (newQuote and openQuote already cleared it).
 */
internal fun QuoteState.withoutLastVisit(): QuoteState = copy(
    docCompanyId = null, checkoutGroupId = null, keepQuoteTogether = false,
    overrideTarget = null, approvedMaxCents = null, askOwnerBusy = false,
)

/**
 * The picked customer's contact as the server has it, for the Send pop-up: an email or mobile
 * on file wins over what the tablet's own list held (it may be older than an edit in
 * Contacts); a blank keeps it; an answer for a customer no longer on the quote is dropped.
 */
internal fun QuoteState.withFreshContact(customerId: String, fresh: mu.carfection.pos.core.network.CustomerDto?): QuoteState =
    if (fresh == null || this.customerId != customerId) this
    else copy(
        customerEmail = fresh.email?.trim()?.takeIf { it.isNotEmpty() } ?: customerEmail,
        customerPhone = fresh.phone?.trim()?.takeIf { it.isNotEmpty() } ?: customerPhone,
    )

/**
 * When a goods-only quote may wait to be billed.
 *
 * Work starts a job, and the job carries the billing — but goods over the counter have
 * no job, so accepting them always raised AND issued the bill on the spot. A phone
 * order for pickup later has nobody at the till: issuing it books a fiscal number and a
 * stock movement for money nobody has paid, days before the customer arrives. When the
 * quote holds no service and no job is starting, the bill is raised as a DRAFT and waits
 * in TO COLLECT until collection — Checkout issues it as the money is taken, exactly as
 * it already does for a job's own draft bill. Pulled out so the rule can be tested
 * without a ViewModel.
 */
fun shouldDeferGoodsBill(hasService: Boolean, startJobNow: Boolean): Boolean =
    !hasService && !startJobNow

/**
 * May this quotation still be revised?
 *
 * Revising is negotiation, and a quote with a live bill against it is past negotiating —
 * revise_quote refuses it, so the button must not be offered where it could only error.
 * Two different bills can be in the way, and both have to be checked:
 *
 *  • [billed] — this quote's OWN live bill, the ordinary goods-only counter sale.
 *  • [supersededCount] — a bill raised from a quote this one REPLACED, which is the case
 *    no screen could see at all (INV-0204). public.superseded_bills deliberately leaves
 *    a quote's own bill out of that count (20260909000030), so it cannot stand in for
 *    the first check.
 *
 * A DRAFT bill blocks nothing: it is not a bill yet, and the RPC allows it.
 * Pulled out of the composable so the rule can be tested without one.
 */
fun canReviseQuote(billed: Boolean, supersededCount: Int): Boolean =
    !billed && supersededCount == 0

/**
 * May the builder change this quote's lines?
 *
 * A draft is working paper. Anything else unlocks only once Revise has reopened
 * it in place ([amending]) — and the save keeps the agreement (signature,
 * status, booking all carry; only the figures move), so nobody is walked back
 * through a signature they already gave.
 * Pulled out so the rule can be tested without a ViewModel.
 */
internal const val SENDING_WAIT = "Still sending this quotation — wait for the card at the top to say it went."

fun quoteEditable(status: String, amending: Boolean): Boolean =
    status == "draft" || amending

/**
 * Whether the typed-in "+ Ad-hoc line" sheet may open. A signed quote's own lines are
 * frozen, but an open BILL is still being priced at the counter — so ad-hoc must open
 * there too. Gating on [quoteEditable] alone made the button dead on an accepted quote
 * with a bill open (the tap silently did nothing).
 */
fun adhocCanOpen(status: String, amending: Boolean, billOpen: Boolean): Boolean =
    billOpen || quoteEditable(status, amending)

/** What the footer confirms with after [confirmUpdate] lands. */
const val QUOTE_UPDATED_MSG = "Quote updated ✓"

/**
 * Does the footer offer Update (quiet correction) rather than the accept ceremony?
 *
 * An agreement that already exists is never re-signed: old forks carry it in
 * [QuoteState.revisionOf], and an in-place amend carries it in a kept signature
 * ([QuoteState.signed] with [QuoteState.amending]). A never-agreed quote still
 * goes through the ceremony for its first signature. An amend standing under a
 * live bill is excluded — the server refuses the save (edit the bill, not the
 * quote) — while a fork keeps its re-bill path, so its bills don't gate it.
 * Pulled out so the rule can be tested without a ViewModel.
 */
fun showQuoteUpdate(revisionOf: String?, amending: Boolean, signed: Boolean, hasLiveBill: Boolean): Boolean =
    revisionOf != null || (amending && signed && !hasLiveBill)

/**
 * The stored booking intent, parsed for state. Null in, null out: a quote with
 * nothing agreed keeps empty pickers, and a garbled timestamp degrades to the
 * same rather than a crash (JOB-a73c showed the cost of a dropped booking).
 * Pulled out of openQuote so the rule can be tested without a ViewModel.
 */
fun parseBookForAt(iso: String?): Long? =
    iso?.let { runCatching { Instant.parse(it).toEpochMilli() }.getOrNull() }

/** Stored deposit wish (Rs) in till cents. Zero or less reads as none. */
fun parseDepositDueCents(rupees: Double): Long =
    if (rupees <= 0) 0 else runCatching { rupeesToCents(rupees) }.getOrDefault(0)

/**
 * Which lines on a draft bill the counter may work on: ALL of them.
 *
 * Owner's rule (2026-10-14, asked for repeatedly): an accepted quote is the starting
 * point, not a lock on the bill. The bill must say what was actually done, so a line
 * that came across from the quote can be repriced, discounted or removed exactly like
 * one added at the counter. The draft bill is not a fiscal document yet — save_draft
 * replaces its lines wholesale — and the fiscal lock starts only when it is issued.
 * Only an index off the end is refused (a line removed under a pending tap).
 */
fun billLineEditable(index: Int, lineCount: Int) = index in 0 until lineCount

/**
 * How many of a bill's leading lines came across from the quote.
 *
 * convert_quote_to_invoice copies the quote's lines first and the counter appends after
 * them, so the quoted lines are a prefix — but no longer a fixed-length one, now that a
 * quoted line can be removed. Counting by position (`min(quote, bill)`) then labelled the
 * next counter extra "quoted" and hid it from ALSO ON THEIR BILL. So the prefix is matched
 * by content: walk the bill from the top, consuming quote lines by (product, title), and
 * stop at the first line the quote does not account for.
 */
fun quotedPrefixLength(quoteKeys: List<Pair<String?, String>>, billKeys: List<Pair<String?, String>>): Int {
    val left = quoteKeys.map { (p, t) -> p to t.trim() }.groupingBy { it }.eachCount().toMutableMap()
    var n = 0
    for ((p, t) in billKeys) {
        val k = p to t.trim()
        val c = left[k] ?: 0
        if (c <= 0) break
        left[k] = c - 1
        n++
    }
    return n
}

/** The other quotes of [quoteId]'s split visit (same checkout group), from the quotes list as
 *  (id, group) pairs — none for a quote that stands alone. */
fun pairSiblingIds(groupId: String?, quoteId: String, quotes: List<Pair<String, String?>>): List<String> =
    if (groupId.isNullOrEmpty()) emptyList()
    else quotes.filter { (id, g) -> g == groupId && id != quoteId }.map { it.first }.distinct()

/** A bill-line removal at [index] keeps the quoted prefix count honest. */
fun quotedCountAfterRemoval(index: Int, quotedCount: Int): Int =
    if (index in 0 until quotedCount) quotedCount - 1 else quotedCount

/** A line at a given price in cents — keeps the constructor call sites readable. */
fun quoteLine(
    productId: String?, title: String, unitCents: Long, vatRate: Double, qty: Int = 1, gross: Boolean = false,
    discountPolicy: DiscountPolicy = "none",
    carwashPct: Double = CARWASH_MAX_PCT.toDouble(),
    policyDefaults: PolicyDefaults = DEFAULT_POLICIES,
    priceInclusive: Boolean = false,
): QuoteLine =
    QuoteLine(
        productId, title,
        // A flagged product's unitCents IS the exact gross the owner typed (20260812000030) —
        // store it verbatim; shelfCents keeps re-grossing a net for a normal inclusive-shop line.
        centsToPlainText(shelfCents(unitCents, vatRate, gross, priceInclusive)),
        vatRate, qty, priceIsGross = gross, discountPolicy = discountPolicy,
        carwashPct = carwashPct, policyDefaults = policyDefaults,
        // Under gross quoting the figure ON SCREEN is the price: store it as typed and let
        // the ledger extract the VAT, so it can never re-gross a cent off (20260812000020).
        priceInclusive = priceInclusive || gross,
    )

data class QuoteState(
    /** False at a shop with no WhatsApp: no WhatsApp send, no "agreed by WhatsApp". */
    val whatsapp: Boolean = true,
    // The shop quotes VAT-inclusive shelf prices — show/accept gross. Display only; the
    // lines still save the net unit_price the ledger adds VAT to.
    val pricesInclVat: Boolean = false,
    // The owner's live discount rules (business_settings, 20260812000010), loaded like
    // pricesInclVat. The cap feeds computeAllowance; the defaults are stamped onto each
    // line so it resolves its policy the way the DB does.
    val carwashPct: Double = CARWASH_MAX_PCT.toDouble(),
    val policyDefaults: PolicyDefaults = DEFAULT_POLICIES,
    val loading: Boolean = true,
    val mode: QuoteMode = QuoteMode.LIST,
    val quotes: List<QuoteRowDto> = emptyList(),
    val quoteId: String? = null,
    val ref: String = "New quote",
    val status: String = "draft",
    /** Set by Revise: this issued/accepted quote is being amended in place, on its
     *  own row and number (20260910000110) — the builder unlocks for it the way a
     *  draft does, and the next save persists the edits onto the same document. */
    val amending: Boolean = false,
    val who: String = "",
    val vehPlate: String? = null,
    val veh: String = "",
    val customerId: String? = null,
    val vehicleId: String? = null,
    /**
     * Every car this quotation covers, in the order reception ticked them.
     *
     * One car is the ordinary quote and nothing on screen changes. Two or more and the
     * lines group under a plate heading, each car gets its own subtotal, and accepting
     * opens one job card per car — [activeCarId] is the section a new line lands in.
     */
    val cars: List<QuoteCar> = emptyList(),
    val activeCarId: String? = null,
    // ── a quote started from nothing (no intake) ──────────────────────────────
    // Reception raises quotes over the phone and for walk-ins who are not dropping the car
    // off, so the builder has to be able to pick its own customer and car.
    val pickerOpen: Boolean = false,
    /** Confirming discard of this draft. Destructive, so it is never one tap. */
    val confirmDelete: Boolean = false,
    val pickQuery: String = "",
    val pickResults: List<mu.carfection.pos.core.database.CustomerEntity> = emptyList(),
    val pickSearching: Boolean = false,
    val pickVehicles: List<mu.carfection.pos.core.network.VehicleDto> = emptyList(),
    // Adding a customer without leaving the quote — quoting over the phone is exactly when
    // they are not on file yet, and sending staff to Intake and back loses the quote.
    val newCustOpen: Boolean = false,
    val newVehOpen: Boolean = false,
    val newVehPlate: String = "",
    val newVehMake: String = "",
    val newVehModel: String = "",
    val newCustName: String = "",
    val newCustPhone: String = "",
    val newCustEmail: String = "",
    val tab: String = "All", // the selected CATEGORY (same rail as Checkout)
    val kindFilter: KindFilter = KindFilter.ALL, // Products / Services toggle (mirrors the web builder)
    val query: String = "", // product search (name or scanned barcode)
    val catQuery: String = "", // narrows the category rail — 40+ categories aren't browsable
    val listQuery: String = "", // quote search on the list (customer, plate, vehicle, number)
    val products: List<ProductEntity> = emptyList(),
    val lines: List<QuoteLine> = emptyList(),
    // basket (order-level) discount — % of the inclusive total, or Rs off (VAT-inclusive)
    val basketMode: DiscountMode = DiscountMode.PCT,
    val basketText: String = "",
    // Why — required once the discount reaches into a carwash allowance (Allowance.kt).
    val discountReason: String = "",
    val technicians: List<TechnicianDto> = emptyList(),
    /** The lines panel, open over the screen from the right. The summary keeps the column;
     *  the lines get a surface with room to open one and work on it. */
    val linesOpen: Boolean = false,
    val acceptOpen: Boolean = false,
    // ── the bill, before it is issued ────────────────────────────────────────
    // A customer having a service walks the shop and picks something up. It belongs on
    // their bill, not on the quotation — the quote is the price agreed for the WORK, and
    // reopening it would need a fresh signature for a bottle of wax. So billing raises the
    // invoice as a draft and stops here, with the catalogue still on the left: the counter
    // adds whatever else they are taking, then issues.
    val billOpen: Boolean = false,
    /** The bill's lines, opened on a surface of their own. The basket panel has to hold the
     *  running total and the actions as well, so a line opened for its discount, its unit and
     *  its bullet points there had nowhere to go — same reason the quote's lines moved. */
    val billLinesOpen: Boolean = false,
    val billDocId: String? = null,
    val billLines: List<QuoteLine> = emptyList(),
    /** Lines that came from the quote — priced and agreed, so they are not re-priced here. */
    val billQuotedCount: Int = 0,
    /** The bill is its OWN document (a different id from the quote), so its discount_reason
     *  is its own too — a carwash line added at the counter needs its own justification,
     *  separate from whatever the quote itself was discounted for. */
    val billDiscountReason: String = "",
    /** The board asked for this quote's bill. Held until its lines arrive — billing before
     *  they do would raise an invoice for a quote this screen has not finished reading. */
    val pendingBillOnOpen: Boolean = false,
    /**
     * WHICH quote armed [pendingBillOnOpen]. The flag on its own survives a lines-load
     * failure and would then fire on whatever quote is opened next — billing a customer
     * for somebody else's price. The latch fires only while the open quote is still the
     * one that armed it (see [shouldFirePendingBill]); opening any other quote, or
     * leaving the builder, clears both together.
     */
    val pendingBillQuoteId: String? = null,
    /** How the customer agreed when they are NOT at the pad: "whatsapp" | "phone" | "email".
     *  Null means they are here and signing. A quote sent by WhatsApp is answered by
     *  WhatsApp — insisting on a signature would mean it could never be accepted at all. */
    val agreedVia: String? = null,
    /** Confirming a decline, with the customer's reason if they gave one. */
    val declineOpen: Boolean = false,
    val declineReason: String = "",
    /** Ticked = the car is here and the work starts now. Unticked = signed, come back later. */
    val startJobNow: Boolean = true,
    // The crew, in the order they were picked. The FIRST is the lead — jobs.technician_id,
    // which the Z-report and the web both read — and the rest ride in job_technicians.
    val crew: List<String> = emptyList(),
    /** The lead — first of the crew. Kept as a property so every existing read still works. */
    // When the car is booked in for. null = start now; otherwise the picked date+time.
    val startAt: Long? = null,
    // How long the work should take. Null = nobody said; the board then shows no ETA
    // rather than inventing one.
    val estimateMinutes: Int? = null,
    // Money the customer leaves on signing. 0 = none. Taking one raises the bill, so it
    // also fixes the price — a change after that needs a credit note, not a quiet edit.
    val depositCents: Long = 0,
    val depositMode: DiscountMode = DiscountMode.PCT, // % chips, or a typed Rs amount
    val depositAmtText: String = "",                  // the typed Rs deposit (AMT mode)
    val depositPending: Boolean = false, // accepted with a deposit → the pad is waiting in Checkout
    /**
     * The booking intent as STORED on the quote (set_quote_booking): when the car
     * comes in and what deposit was agreed. Read back on open so a returning
     * customer finds their date and deposit waiting — the working pickers above
     * start from these and stay editable.
     */
    val bookedForAt: Long? = null, // epoch millis, null = no date agreed
    val bookedDepositCents: Long = 0, // 0 = no deposit agreed
    /** False on reception's tablet — the deposit is collected at a paying terminal. */
    val takesPayments: Boolean = true,
    val datePickerOpen: Boolean = false,
    val timePickerOpen: Boolean = false,
    val busy: Boolean = false,
    val adhocOpen: Boolean = false,
    val savedRef: String? = null,
    val createdJobId: String? = null,
    val createdInvoiceRef: String? = null,
    val error: String? = null,
    // carried from reception: stamped onto the job when this quote is accepted
    val intake: IntakeHandoff? = null,
    // the job this quote is already linked to — when set, the quote is converted (view, don't re-create)
    val jobId: String? = null,
    /**
     * EVERY job card this quotation produced, one per car. `jobId` stays the first of them
     * so every branch that only asks "is there a job yet" reads exactly as it always did;
     * the screen offers a card per car only when there is more than one.
     */
    val jobs: List<QuoteJobRef> = emptyList(),
    // lifecycle flow strip: was there an intake, and has the client signed?
    val hasIntake: Boolean = false,
    val signed: Boolean = false,
    // a live invoice exists for this quote ("Bill now" / auto-billing on ready)
    val billed: Boolean = false,
    /** Every live bill raised against this quote, so the screen can SAY so. The extras a
     *  customer picks up go on the bill and not on the quotation — which left the operator
     *  looking at an unchanged quote wondering where the two bottles they just added went. */
    val bills: List<BillRef> = emptyList(),
    /**
     * Bills left standing on a quotation this one REPLACED — raised at the counter
     * before the price was revised, attached to no job, and therefore on no screen.
     * The counter could not see INV-0204 anywhere while it was being charged again.
     * Empty for virtually every quote; a row hides Revise and shows the warning.
     */
    val supersededBills: List<SupersededBill> = emptyList(),
    /**
     * The quote this draft REVISES, when it is one. The price was agreed once already, so a
     * revision is corrected with Update — no technician, no booking, no second signature —
     * rather than walked through the whole accept ceremony again.
     */
    val revisionOf: String? = null,
    /** The live bill an Update would void and re-raise; null when there is nothing to retire. */
    val updateBill: JobBillDto? = null,
    /** The confirm shown before an Update moves money. */
    val updateConfirmOpen: Boolean = false,
    val updateChecking: Boolean = false,
    // "Send to customer" (post-accept): prefill + progress
    val customerEmail: String? = null,
    val customerPhone: String? = null,
    // Opened on demand for a quote that was already saved/accepted — a customer who lost the
    // WhatsApp, or wants it emailed too, should not need the quote re-accepted to get it again.
    val sendOpen: Boolean = false,
    val sendBusy: Boolean = false,
    val sendDone: String? = null,
    val sendError: String? = null,
    /** The quote a background send is saving and numbering right now (its id, or "new:<customer>"
     *  before it has one). While set, that quote is read-only and Save/Accept/Bill wait: the send's
     *  own save + issue must not race an edit (the 2026-11-29 double-split). Only the send's
     *  result clears it. */
    val sendingQuote: String? = null,
    // False while an existing quote's lines are (re)loading or failed to load —
    // guards Save/Accept from persisting an empty basket over the real lines.
    val linesLoaded: Boolean = true,

    // ── "Ask the owner": on-the-spot PIN approval when a discount is over its ceiling ──
    // Mirrors the web's OwnerOverrideDialog — same wording, same round trip through
    // /api/override. Scoped to ONE target at a time: the quote's own discount, or the
    // bill's (a different document — see billDiscountReason above).
    /** null = closed. "quote" | "bill" = which allowance the dialog is approving. */
    val overrideTarget: String? = null,
    /** The figure an owner approved for the QUOTE, fed into computeAllowance's third
     *  argument (see [QuoteViewModel.allowance]) — never re-derived from the RPC's rupee
     *  round trip. Reset whenever this screen moves to a DIFFERENT quote (newQuote /
     *  openQuote), so an approval can never leak onto a document it was not given for. */
    val approvedMaxCents: Long? = null,
    /** Same, for the BILL — its own document, its own approval. Reset whenever the bill
     *  closes or a fresh one is raised, so it never survives past the visit it was given for. */
    val billApprovedMaxCents: Long? = null,
    /** A split visit's bill: each company's discount as stored on the draft (amount in CENTS),
     *  read when the bill opens. issue_checkout applies these, not the open quote's own. */
    val billCompanyDiscounts: Map<String, CompanyDiscount> = emptyMap(),
    val overrideOwners: List<UserNameDto>? = null, // null = loading
    val overrideOwnersError: String? = null,
    val overrideOwnerId: String? = null,
    val overridePin: String = "",
    val overrideReason: String = "",
    val overrideAmountText: String = "",
    val overrideBusy: Boolean = false,
    val overrideError: String? = null,
    val overrideDone: Boolean = false,
    /** Flushing a never-yet-saved quote to a real id before the dialog can open — the
     *  same reason the web's askOwner() calls doSave() first. Only used for target="quote";
     *  the bill already has a real id by the time it can be opened at all. */
    val askOwnerBusy: Boolean = false,
    // ── a two-company shop (tyre centre): one quote per issuing company ──────────
    /** The shop's active issuing companies. One (every other shop) = nothing splits. */
    val companies: List<mu.carfection.pos.core.network.CompanyDto> = emptyList(),
    /** product id → the company that sells it (null = the default company). */
    val productCompany: Map<String, String?> = emptyMap(),
    /** The company this draft is stored under — where a hand-typed line goes (lineCompanyId). */
    val docCompanyId: String? = null,
    /** Set once a split has been issued: every quote of the visit shares it (issue_checkout). */
    val checkoutGroupId: String? = null,
    /** The New sale "One quote" choice survived the save and must survive issue/send too. */
    val keepQuoteTogether: Boolean = false,
) {
    /** True when this quotation covers more than one car — the only time anything groups. */
    val multiCar: Boolean get() = cars.size > 1

    /**
     * The car a NEW line belongs to. Null on a one-car quote: the document header already
     * says which car it is, so an ordinary quotation saves exactly the lines it always did.
     * Null too when the "not for a car" bucket is the one open — that is the whole point of
     * having it, so a bottle of wax can be typed without landing on somebody's bonnet.
     */
    val lineCarId: String? get() = when {
        !multiCar -> null
        activeCarId == NO_CAR -> null
        else -> activeCarId ?: cars.firstOrNull()?.id
    }

    /** Which bucket the car screen has open — a vehicle id, or [NO_CAR]. */
    val selectedCarKey: String get() = activeCarId ?: cars.firstOrNull()?.id ?: NO_CAR

    /** Lines in car order, as they group on screen and on the printed document. */
    val carSections: List<Pair<QuoteCar?, List<Pair<Int, QuoteLine>>>> get() {
        val indexed = lines.withIndex().map { (i, l) -> i to l }
        if (!multiCar) return listOf(null to indexed)
        val byCar = cars.map { c -> c as QuoteCar? to indexed.filter { (_, l) -> l.vehicleId == c.id } }
        // Charges that belong to no car — a bottle off the shelf — sit unheaded at the end,
        // exactly where they print.
        val loose = indexed.filter { (_, l) -> l.vehicleId == null || cars.none { c -> c.id == l.vehicleId } }
        return if (loose.isEmpty()) byCar else byCar + listOf(null to loose)
    }
}

/** A quote whose car was handed over — or whose job was CANCELLED — is finished
 *  business, off the working list. (Cancelled used to linger here forever.) */
/**
 * Is this quote finished business — off the working list?
 *
 * Delivered or cancelled work was already retired. Three more count as dead and were not:
 *  - the quote itself was VOIDED (cancel_job now does this to the quote that produced the job);
 *  - a REVISION of it has gone out, so this price no longer stands;
 *  - every invoice raised from it has been voided, which is the shop saying the billing was
 *    undone. A00023 sat in the live list on exactly that footing, with both its invoices void.
 *
 * A quote with NO invoices is untouched by the second rule — that is a quote nobody has billed
 * yet, which is the most live thing on the list.
 */
private fun QuoteRowDto.isRetired(): Boolean {
    if (status == "void" || status == "declined" || status == "expired") return true
    if (job?.status == "delivered" || job?.status == "cancelled") return true
    // A quote that has been REVISED is last week's price — the revision carries the work
    // now, so the original drops off the list the moment that revision stops being a
    // draft. (etienne gerare's A00179 and A00180, Rs 1,320 then Rs 1,650, both sat here.)
    // revisionOf, never source_document_id — and the distinction is real, not assumed:
    // duplicate_document (migration 0006) inserts its copy with source_document_id set and
    // NO revision_of (the column is absent from its insert, so it stays null), while ONLY
    // revise_quote writes revision_of (20260909000020, with a migration-time assertion
    // proving the guard survived). A plain copy therefore arrives here with revisionOf ==
    // null and retires nothing; a true revision carries revisionOf == id. The quotes list
    // asks PostgREST for revision_of on the child embed, so the marker is always present
    // to read. No narrowing is possible or needed beyond this check: there is no other
    // column that distinguishes the two, and this one already does. Mirrors the web
    // working list.
    if (invoices.any { it.docType == "quote" && it.revisionOf == id && it.status != "draft" && it.status != "void" }) return true
    // Retired once the money question is closed, which happens two ways:
    //  • every bill it ever had was voided — nothing owed, nothing booked (A00023);
    //  • or a bill has been PAID — the work is agreed, billed and settled, and the
    //    receipt lives in Sales. A00053 was signed with INV-0063 paid in full and still
    //    sat in the working list reading as something to chase.
    // An issued-but-unpaid bill deliberately stays live: that is money still to collect,
    // and this list is how the shop finds it. Same for partly paid.
    val bills = invoices.filter { it.docType == "invoice" }
    if (bills.isEmpty()) return false
    return bills.all { it.status == "void" } || bills.any { it.status == "paid" }
}

private fun QuoteRowDto.matches(q: String): Boolean {
    val hay = listOfNotNull(
        number, customers?.name, customers?.phone,
        vehicles?.plate, vehicles?.make, vehicles?.model,
    ).joinToString(" ")
    return hay.contains(q, ignoreCase = true)
}

@HiltViewModel
class QuoteViewModel @Inject constructor(
    private val catalog: CatalogRepository,
    private val api: PosApi,
    private val intakeBus: IntakeHandoffBus,
    private val session: SessionRepository,
    private val openJobBus: OpenJobBus,
    private val collectBus: mu.carfection.pos.core.data.CollectBus,
    private val billQuoteBus: mu.carfection.pos.core.data.BillQuoteBus,
    private val openQuoteBus: mu.carfection.pos.core.data.OpenQuoteBus,
    private val deviceRole: mu.carfection.pos.core.data.DeviceRoleRepository,
    private val sendApi: mu.carfection.pos.core.network.DocumentSendApi,
    private val overrideApi: OverrideApi,
    // The till that rang it — issue_document stamps the service for the cash-up.
    // Null when nothing is open (reception billing): the sale still lands in the day.
    private val till: mu.carfection.pos.core.data.TillRepository,
    private val tray: mu.carfection.pos.core.data.SendTray,
) : ViewModel() {
    private val _s = MutableStateFlow(QuoteState())
    val state = _s.asStateFlow()

    init {
        viewModelScope.launch { deviceRole.takesPayments.collect { t -> _s.update { it.copy(takesPayments = t) } } }
        viewModelScope.launch { catalog.hasWhatsAppFlow.collect { w -> _s.update { it.copy(whatsapp = w) } } }
    }

    init {
        viewModelScope.launch { catalog.products.collect { p -> _s.update { it.copy(products = p, productCompany = p.associate { e -> e.id to e.legalEntityId }) } } }
        // The shop's issuing companies — cached first so an offline tablet still shows the split,
        // then refreshed. A one-company shop gets one (or none) and nothing on screen changes.
        viewModelScope.launch {
            _s.update { it.copy(companies = catalog.tillCompanies()) }
            val fresh = catalog.refreshTillCompanies()
            _s.update { it.copy(companies = fresh) }
        }
        // The standalone-quote picker searches the same cached customer book intake does.
        viewModelScope.launch { catalog.customers.collect { allCustomers = it } }
        // Pull the latest catalogue so SERVICES (and any newly-added products) show in the
        // grid even when the on-device cache predates them — stale-while-revalidate, the
        // observed flow above updates the grid the moment the fetch lands.
        viewModelScope.launch { runCatching { catalog.refresh() } }
        viewModelScope.launch {
            catalog.pricesInclVatFlow.collect { incl -> _s.update { it.copy(pricesInclVat = incl) } }
        }
        // The owner's discount cap and per-kind defaults, live. On a change the open
        // builder AND bill lines are re-stamped, so a basket already on screen clamps by
        // the new rule rather than waiting for a fresh quote — mirrors the counter.
        viewModelScope.launch {
            catalog.carwashPctFlow.collect { pct ->
                _s.update { it.copy(carwashPct = pct, lines = it.lines.map { l -> l.copy(carwashPct = pct) }, billLines = it.billLines.map { l -> l.copy(carwashPct = pct) }) }
            }
        }
        viewModelScope.launch {
            catalog.policyDefaultsFlow.collect { defs ->
                _s.update { it.copy(policyDefaults = defs, lines = it.lines.map { l -> l.copy(policyDefaults = defs) }, billLines = it.billLines.map { l -> l.copy(policyDefaults = defs) }) }
            }
        }
        loadQuotes()
        loadTechnicians()
        collectBillRequests()
        collectOpenRequests()
        // Reception hands over a customer+vehicle (+condition) — open a fresh builder on it.
        viewModelScope.launch {
            intakeBus.pending.collect { h ->
                if (h == null) return@collect
                intakeBus.consume()
                // The tyre intake priced the visit: its items become the opening lines. Read the
                // catalogue and pricing rules straight from the store — this builder may have
                // been created a moment ago, before its own collectors filled the state.
                val lines = if (h.items.isEmpty()) emptyList() else {
                    val pricing = mu.carfection.pos.feature.intake.IntakePricing(
                        inclVat = catalog.pricesInclVatFlow.first(),
                        carwashPct = catalog.carwashPctFlow.first(),
                        policyDefaults = catalog.policyDefaultsFlow.first(),
                    )
                    mu.carfection.pos.feature.intake.intakeQuoteLines(h.items, catalog.products.first(), pricing)
                        // On the first car's section, as the builder's own lineCarId would put them:
                        // no car on a one-car quote, the first car when several came in.
                        .map { it.copy(vehicleId = if (h.cars.size > 1) h.vehicleId else null) }
                }
                beginFromIntake(h, lines)
                // The email and mobile as the server has them now (the tablet's list can be
                // older than an edit in Contacts), for the Send pop-up.
                h.customerId?.let { id ->
                    val fresh = api.fetchCustomerContact(id)
                    _s.update { it.withFreshContact(id, fresh) }
                }
            }
        }
        // Activity-scoped: drop one operator's in-progress builder (customer, lines, accept panel)
        // when they sign out, so the next operator can't issue against a stranger's draft.
        viewModelScope.launch {
            session.isLoggedIn.collect {
                // Rebuilt, not copied — the point is to drop the builder wholesale. So anything
                // that describes the DEVICE rather than the operator has to be carried across by
                // hand, or it silently reverts to a default and stays wrong until whatever feeds
                // it happens to emit again. takesPayments is fed by a DataStore collector that
                // only re-emits when the role actually changes (the next heartbeat, up to four
                // minutes away): lose it here and a quotation tablet spends that window believing
                // it has a Checkout, which swallows the accept-with-deposit confirmation entirely.
                if (it == false) _s.value = QuoteState(
                    products = _s.value.products,
                    whatsapp = _s.value.whatsapp, // shop-wide, re-emits only on a tenant change
                    technicians = _s.value.technicians,
                    takesPayments = _s.value.takesPayments,
                    pricesInclVat = _s.value.pricesInclVat,
                    // Shop-wide, and the flows feeding them only re-emit on an owner change —
                    // so drop them here and the pad clamps at the default cap for up to four
                    // minutes (same reasoning as pricesInclVat above).
                    carwashPct = _s.value.carwashPct,
                    policyDefaults = _s.value.policyDefaults,
                    // Loaded once, in init: drop them and the next operator's builder stops
                    // splitting — the bill discount returns and Accept runs on a two-company draft.
                    companies = _s.value.companies,
                    productCompany = _s.value.productCompany,
                )
            }
        }
    }

    // The phone rides in from intake so the WhatsApp field is prefilled on a brand-new quote,
    // exactly as it already is on one reopened from the list.
    private fun beginFromIntake(h: IntakeHandoff, lines: List<QuoteLine> = emptyList()) = _s.update {
        it.withoutLastVisit().copy(
            mode = QuoteMode.BUILDER, quoteId = null, ref = "New quote", status = "draft",
            // A fresh handoff is a different document — never an amend in progress.
            amending = false,
            who = h.customerName, vehPlate = h.plate, veh = h.vehLabel,
            customerId = h.customerId, vehicleId = h.vehicleId,
            // Every car Yogen drove in with, in the order they were ticked. The first is
            // the open section, so the first thing priced lands on the first car.
            cars = h.cars.map { c -> QuoteCar(c.vehicleId, c.plate, c.label) },
            activeCarId = h.cars.first().vehicleId,
            lines = lines, acceptOpen = false, crew = emptyList(), startAt = null,
            // A deposit % or time estimate picked on the PREVIOUS quote's accept panel must
            // not ride into this fresh one — it would raise a deposit invoice and stamp a job
            // ETA this customer never agreed to (audit #7).
            estimateMinutes = null, depositCents = 0, depositMode = DiscountMode.PCT, depositAmtText = "", depositPending = false,
            basketMode = DiscountMode.PCT, basketText = "", discountReason = "", query = "",
            savedRef = null, createdJobId = null, createdInvoiceRef = null, error = null,
            intake = h, jobId = null, jobs = emptyList(),
            // bills too: the last quote's invoice showing on a brand-new one is not a
            // cosmetic slip — it is a bill for another visit, priced, on this customer's screen.
            hasIntake = true, signed = false, billed = false, bills = emptyList(), supersededBills = emptyList(), revisionOf = null, updateBill = null, updateConfirmOpen = false,
            // Set from THIS handoff's customer, never left over from a previously-opened one —
            // carrying the last customer's contact would WhatsApp a signed quote to the wrong
            // person. Intake now passes the contact it captured, so the send dialog is prefilled
            // instead of making staff retype a number off the customer's card.
            customerEmail = h.customerEmail, customerPhone = h.customerPhone,
            sendBusy = false, sendDone = null, sendError = null,
            // A fresh handoff starts its own builder — never inherit a bill latch armed
            // for whatever quote was open before.
            pendingBillOnOpen = false, pendingBillQuoteId = null,
        )
    }

    /** Same reason as the jobs board: the roster must be re-read, not cached for the session. */
    fun loadTechnicians() {
        viewModelScope.launch {
            runCatching { api.fetchTechnicians() }.onSuccess { t -> _s.update { it.copy(technicians = t) } }
        }
    }

    /** The jobs board handing over a quote to be billed. */
    private fun collectBillRequests() {
        viewModelScope.launch {
            billQuoteBus.pending.collect { quoteId ->
                if (quoteId == null) return@collect
                billQuoteBus.consume()
                runCatching {
                    val rows = api.fetchQuotes()
                    rows.firstOrNull { it.id == quoteId }
                }.onSuccess { row ->
                    if (row == null) { _s.update { it.copy(error = "That quote could not be opened to bill it.") }; return@onSuccess }
                    openQuote(row)
                    // Armed FOR this quote: the id travels with the flag so a lines-load
                    // failure cannot fire it on whatever quote is opened next (see
                    // [shouldFirePendingBill]). openQuote above cleared any stale latch first.
                    _s.update { it.copy(pendingBillOnOpen = true, pendingBillQuoteId = quoteId) }
                }.onFailure { e -> _s.update { it.copy(error = e.uiMessage()) } }
            }
        }
    }

    /** Checkout's TO COLLECT chips: a cashier tapping the quote named on an open bill wants
     *  to SEE what was agreed — the bill itself already exists, so unlike [collectBillRequests]
     *  this must not arm bill-on-open and risk a second bill from the same quote. */
    private fun collectOpenRequests() {
        viewModelScope.launch {
            openQuoteBus.pending.collect { quoteId ->
                if (quoteId == null) return@collect
                openQuoteBus.consume()
                runCatching {
                    val rows = api.fetchQuotes()
                    rows.firstOrNull { it.id == quoteId }
                }.onSuccess { row ->
                    if (row == null) { _s.update { it.copy(error = "That quote could not be opened.") }; return@onSuccess }
                    openQuote(row)
                }.onFailure { e -> _s.update { it.copy(error = e.uiMessage()) } }
            }
        }
    }

    fun loadQuotes() {
        _s.update { it.copy(loading = true) }
        viewModelScope.launch {
            runCatching { api.fetchQuotes() }
                .onSuccess { q -> _s.update { it.copy(loading = false, quotes = q) } }
                .onFailure { e -> _s.update { it.copy(loading = false, error = e.uiMessage()) } }
        }
    }

    /**
     * The working list: quotes whose car has been delivered are done and drop out — but a
     * search still finds them, so nothing is ever locked away, just out of the way.
     */
    fun filteredQuotes(s: QuoteState): List<QuoteRowDto> {
        val q = s.listQuery.trim()
        return if (q.isEmpty()) s.quotes.filterNot { it.isRetired() } else s.quotes.filter { it.matches(q) }
    }

    /** How many delivered quotes the empty search bar is hiding — shown as a hint on the list. */
    fun retiredCount(s: QuoteState): Int = s.quotes.count { it.isRetired() }

    fun setListQuery(q: String) = _s.update { it.copy(listQuery = q) }

    /** Does this product match the Products / Services toggle? */
    private fun QuoteState.kindMatch(p: ProductEntity) = when (kindFilter) {
        KindFilter.ALL -> true
        KindFilter.SERVICES -> p.kind == "service"
        KindFilter.PRODUCTS -> p.kind != "service"
    }

    /**
     * The category rail — the same one Checkout browses, because it is the same catalogue.
     * ("All" always survives the rail's own search, so there is always a way back out.)
     * The Products / Services split lives in a toggle above the rail now, not as a pinned
     * pseudo-category — a detailing quote usually starts with the WORK.
     */
    fun tabs(s: QuoteState): List<String> {
        val q = s.catQuery.trim()
        // Categories present in the current toggle (Products / Services / All) — so the
        // Services view doesn't list a wall of product-only categories all reading "0".
        val cats = s.products.filter { s.kindMatch(it) }.mapNotNull { it.category }.distinct().sorted()
            .filter { q.isEmpty() || it.contains(q, ignoreCase = true) }
        return listOf("All") + cats
    }

    /** Counts reflect the current toggle, so "CAR WASH EXPERTS 12" means 12 *services* there. */
    fun catCounts(s: QuoteState): Map<String, Int> {
        val inKind = s.products.filter { s.kindMatch(it) }
        return inKind.mapNotNull { it.category }.groupingBy { it }.eachCount() + ("All" to inKind.size)
    }

    fun filteredProducts(s: QuoteState): List<ProductEntity> {
        val q = s.query.trim()
        return s.products
            .filter { s.kindMatch(it) }
            .filter { s.tab == "All" || it.category == s.tab }
            .filter { q.isEmpty() || it.matchesSearch(q) } // name, barcode, brand, tyre size
    }

    fun setTab(t: String) = _s.update { it.copy(tab = t) }
    // Reset the category to "All": the old selection may not exist under the new toggle
    // (e.g. "AMPLIFIER" has no services), which would leave an empty grid and no highlight.
    fun setKindFilter(k: KindFilter) = _s.update { it.copy(kindFilter = k, tab = "All") }
    fun setQuery(q: String) = _s.update { it.copy(query = q) }
    fun setCatQuery(q: String) = _s.update { it.copy(catQuery = q) }

    // ── standalone quote ──────────────────────────────────────────────────────
    /** Start a quote with no intake behind it: pick the customer, then the car. */
    fun newQuote() = _s.update {
        it.withoutLastVisit().copy(
            mode = QuoteMode.BUILDER, quoteId = null, ref = "New quote", status = "draft",
            // A fresh builder is a different document — never an amend in progress.
            amending = false,
            who = "", vehPlate = null, veh = "", customerId = null, vehicleId = null,
            cars = emptyList(), activeCarId = null,
            lines = emptyList(), acceptOpen = false, crew = emptyList(), startAt = null,
            estimateMinutes = null, depositCents = 0, depositMode = DiscountMode.PCT,
            depositAmtText = "", depositPending = false,
            basketMode = DiscountMode.PCT, basketText = "", discountReason = "", query = "",
            savedRef = null, createdJobId = null, createdInvoiceRef = null, error = null,
            intake = null, jobId = null, jobs = emptyList(), hasIntake = false, signed = false, billed = false, bills = emptyList(), supersededBills = emptyList(), revisionOf = null, updateBill = null, updateConfirmOpen = false,
            customerEmail = null, customerPhone = null, sendBusy = false, sendDone = null, sendError = null,
            pickerOpen = true, pickQuery = "", pickResults = emptyList(), pickVehicles = emptyList(),
            // A fresh quote is a different document — an approval taken out for whatever was
            // open before must not silently cover this one's discount too.
            overrideTarget = null, approvedMaxCents = null, askOwnerBusy = false,
            // Same for a latched bill-on-open: it named a specific quote, never "whatever
            // is built next".
            pendingBillOnOpen = false, pendingBillQuoteId = null,
        )
    }

    private var pickJob: kotlinx.coroutines.Job? = null
    private var allCustomers: List<mu.carfection.pos.core.database.CustomerEntity> = emptyList()

    /** Same rule as intake: cache first, then the server, so a new customer is findable. */
    fun setPickQuery(q: String) {
        val query = q.trim().lowercase()
        val local = mu.carfection.pos.core.data.rankedCustomerMatches(allCustomers, query, 6)
        _s.update { it.copy(pickQuery = q, pickResults = local, pickSearching = query.length >= 2 && local.isEmpty()) }
        pickJob?.cancel()
        if (query.length < 2) return
        pickJob = viewModelScope.launch {
            kotlinx.coroutines.delay(250)
            val remote = api.searchCustomers(query, limit = 20) + api.searchCustomersByPlate(query)
            val seen = local.map { it.id }.toMutableSet()
            val merged = local + remote.filter { seen.add(it.id) }
                .map { mu.carfection.pos.core.database.CustomerEntity(it.id, it.name, it.phone, it.email) }
            if (_s.value.pickQuery.trim().lowercase() == query) {
                _s.update { it.copy(pickResults = mu.carfection.pos.core.data.rankedCustomerMatches(merged, query, 8), pickSearching = false) }
            }
        }
    }

    fun pickQuoteCustomer(c: mu.carfection.pos.core.database.CustomerEntity) {
        _s.update {
            it.copy(
                // The email rides with the customer, so Send by email is filled in (it was
                // left empty: the picker never passed it on).
                customerId = c.id, who = c.name, customerPhone = c.phone, customerEmail = c.email,
                // The car MUST go with the customer. Changing who a draft is for while leaving
                // the previous customer's vehicle attached would save one person's quote against
                // another person's car — the same wrong-record failure that stranded a live job.
                vehicleId = null, vehPlate = null, veh = "",
                pickVehicles = emptyList(), pickResults = emptyList(), pickQuery = "",
            )
        }
        viewModelScope.launch {
            runCatching { api.fetchVehicles(c.id) }.onSuccess { vs -> _s.update { it.copy(pickVehicles = vs) } }
        }
        // The tablet's list can be older than an email just added in Contacts: ask the server.
        viewModelScope.launch {
            val fresh = api.fetchCustomerContact(c.id)
            _s.update { it.withFreshContact(c.id, fresh) }
        }
    }

    /** A car is optional — plenty of quotes are for a customer before a car is nominated. */
    fun pickQuoteVehicle(v: mu.carfection.pos.core.network.VehicleDto?) = _s.update {
        it.copy(
            vehicleId = v?.id, vehPlate = v?.plate,
            veh = listOfNotNull(v?.make, v?.model).joinToString(" "),
            cars = if (v == null) emptyList() else listOf(QuoteCar(v.id, v.plate, listOfNotNull(v.make, v.model).joinToString(" ").ifBlank { "Vehicle" })),
            activeCarId = v?.id,
            pickerOpen = false,
        )
    }

    /**
     * Another of this customer's cars onto the same quotation — the walk-in equivalent of
     * ticking three at reception. One quote, one signature, one bill; a job card each.
     */
    fun addQuoteCar(v: mu.carfection.pos.core.network.VehicleDto) = _s.update { st ->
        if (!editable(st) || st.cars.any { it.id == v.id }) return@update st.copy(pickerOpen = false)
        val car = QuoteCar(v.id, v.plate, listOfNotNull(v.make, v.model).joinToString(" ").ifBlank { "Vehicle" })
        // The first car has to be stamped onto the lines already typed, or they would look
        // like charges belonging to nobody the moment a second car appears.
        val first = st.cars.firstOrNull()?.id ?: st.vehicleId
        st.copy(
            cars = st.cars.ifEmpty { listOfNotNull(first?.let { QuoteCar(it, st.vehPlate, st.veh) }) } + car,
            lines = if (st.cars.size <= 1 && first != null) st.lines.map { l -> if (l.vehicleId == null) l.copy(vehicleId = first) else l } else st.lines,
            activeCarId = v.id, pickerOpen = false,
        )
    }

    /** Open another car's section — where the next line will land. [NO_CAR] opens the
     *  charges that belong to no car. */
    fun showQuoteCar(id: String) = _s.update {
        if (id == NO_CAR || it.cars.any { c -> c.id == id }) it.copy(activeCarId = id) else it
    }

    /**
     * Tick/untick a car in the quote picker — the intake equivalent for quotes.
     * The dialog stays open so several cars can be ticked in one pass. The first
     * tick behaves exactly like picking the car; every further tick joins it
     * (same backfill rule as [addQuoteCar]); unticking drops the car and its
     * charges fall back to no car.
     */
    fun toggleQuoteCar(v: mu.carfection.pos.core.network.VehicleDto) = _s.update { st ->
        if (!editable(st)) st
        else if (st.cars.any { it.id == v.id }) {
            val cars = st.cars.filterNot { it.id == v.id }
            st.copy(
                cars = cars,
                lines = st.lines.map { l -> if (l.vehicleId == v.id) l.copy(vehicleId = null) else l },
                activeCarId = if (st.activeCarId == v.id) cars.firstOrNull()?.id else st.activeCarId,
                vehicleId = if (cars.isEmpty()) null else st.vehicleId,
                vehPlate = if (cars.isEmpty()) null else st.vehPlate,
                veh = if (cars.isEmpty()) "" else st.veh,
            )
        } else if (st.cars.isEmpty()) {
            st.copy(
                vehicleId = v.id, vehPlate = v.plate,
                veh = listOfNotNull(v.make, v.model).joinToString(" "),
                cars = listOf(QuoteCar(v.id, v.plate, listOfNotNull(v.make, v.model).joinToString(" ").ifBlank { "Vehicle" })),
                activeCarId = v.id,
            )
        } else {
            val car = QuoteCar(v.id, v.plate, listOfNotNull(v.make, v.model).joinToString(" ").ifBlank { "Vehicle" })
            val first = st.cars.firstOrNull()?.id ?: st.vehicleId
            st.copy(
                cars = st.cars.ifEmpty { listOfNotNull(first?.let { QuoteCar(it, st.vehPlate, st.veh) }) } + car,
                lines = if (st.cars.size <= 1 && first != null) st.lines.map { l -> if (l.vehicleId == null) l.copy(vehicleId = first) else l } else st.lines,
                activeCarId = v.id,
            )
        }
    }

    /** Move one charge to another car (or to none). */
    fun setLineCar(i: Int, vehicleId: String?) = _s.update { st ->
        if (!editable(st)) st else st.copy(lines = st.lines.mapIndexed { j, l -> if (j == i) l.copy(vehicleId = vehicleId) else l })
    }

    /** Send (or re-send) a saved quotation, any time after it was raised. */
    fun openSend() = _s.update { it.copy(sendOpen = true, sendDone = null, sendError = null) }
    fun closeSend() = _s.update { it.copy(sendOpen = false, sendDone = null, sendError = null) }

    fun closePicker() = _s.update { it.copy(pickerOpen = false) }

    /** Step back to the customer list — the picked one was the wrong same-named record. */
    fun clearPickedCustomer() = _s.update {
        it.copy(customerId = null, who = "", customerPhone = null, customerEmail = null, vehicleId = null, vehPlate = null, veh = "",
            pickVehicles = emptyList(), pickResults = emptyList(), pickQuery = "")
    }
    fun reopenPicker() = _s.update { it.copy(pickerOpen = true, pickQuery = "", pickResults = emptyList()) }

    fun openQuote(q: QuoteRowDto) {
        _s.update {
            it.copy(
                mode = QuoteMode.BUILDER, quoteId = q.id, ref = q.number ?: "Draft", status = q.status,
                docCompanyId = q.legalEntityId, checkoutGroupId = q.checkoutGroupId,
                keepQuoteTogether = keepsQuoteTogether(q.templateOverrides),
                // Opening a DIFFERENT quote ends any amend in progress — it belonged to
                // whatever was open before, not to this one.
                amending = false,
                who = q.customers?.name ?: "—", vehPlate = q.vehicles?.plate,
                customerEmail = q.customers?.email, customerPhone = q.customers?.phone,
                veh = listOfNotNull(q.vehicles?.make, q.vehicles?.model).joinToString(" "),
                customerId = q.customerId, vehicleId = q.vehicleId,
                // Cleared here and rebuilt from THIS quote's lines below — carrying the last
                // quote's cars over would head another customer's charges with their plate.
                cars = emptyList(), activeCarId = null,
                // The saved order discount comes back into the basket controls.
                basketMode = if (q.discountKind == "amount") DiscountMode.AMT else DiscountMode.PCT,
                basketText = when {
                    q.discountKind == "amount" && q.discountValue > 0 -> centsToPlainText(rupeesToCents(q.discountValue))
                    q.discountKind == "percent" && q.discountValue > 0 -> q.discountValue.toInt().toString()
                    else -> ""
                },
                // Restored, not reset: re-saving an untouched discount must not silently wipe
                // the reason it was given — discount_reason is sent on every save (same rule
                // as discount_kind, just above), so an empty local value would clear it.
                discountReason = q.discountReason.orEmpty(),
                // Opening a DIFFERENT quote — any override dialog/approval belonged to whatever
                // was open before and must not follow across to this one's discount.
                overrideTarget = null, approvedMaxCents = null, askOwnerBusy = false,
                // Clear any latched reception handoff — it belongs to a different, freshly-started
                // quote, not this existing one; otherwise its markers/photos land on the wrong job.
                // jobId carries the linked job (set once converted) so the builder shows "View job".
                lines = emptyList(), acceptOpen = false, crew = emptyList(), savedRef = null, createdJobId = null, error = null, intake = null, jobId = q.jobId, jobs = emptyList(), query = "",
                // Don't inherit the last quote's deposit/estimate into this one (audit #7) —
                // but THIS quote's own stored booking comes back in and seeds the working
                // pickers, so the return visit starts where signing left off.
                startAt = parseBookForAt(q.bookForAt),
                estimateMinutes = null,
                depositCents = parseDepositDueCents(q.depositDue),
                depositMode = DiscountMode.PCT, depositAmtText = "", depositPending = false,
                bookedForAt = parseBookForAt(q.bookForAt),
                bookedDepositCents = parseDepositDueCents(q.depositDue),
                sendBusy = false, sendDone = null, sendError = null, // clear a prior quote's send state
                linesLoaded = false, // becomes true only when the lines actually load
                // A different quote is being opened: any bill-on-open latch belonged to
                // whatever was open before and must not follow across (see
                // [shouldFirePendingBill]). The board re-arms it for THIS quote after.
                pendingBillOnOpen = false, pendingBillQuoteId = null,
                hasIntake = q.intake != null && q.intake !is kotlinx.serialization.json.JsonNull,
                signed = q.acceptedSignature != null && q.acceptedSignature !is kotlinx.serialization.json.JsonNull,
                billed = q.invoices.any { it.docType == "invoice" && it.status != "void" && it.status != "draft" },
                revisionOf = q.revisionOf,
                updateBill = null, updateConfirmOpen = false, updateChecking = false,
                bills = q.invoices
                    .filter { it.docType == "invoice" && it.status != "void" }
                    .map { BillRef(it.id, it.number, it.status, rupeesToCents(it.totalIncl)) },
            )
        }
        loadQuoteJobs(q.id)
        loadSupersededBills(q.id)
        viewModelScope.launch {
            runCatching { api.fetchQuoteLines(q.id) }
                .onSuccess { ls ->
                    _s.update { st ->
                        // A late reply must never stamp a DIFFERENT quote's builder (the
                        // operator may have opened another quote meanwhile) — same rule
                        // the send path already follows. The rightful launch still applies.
                        if (st.quoteId != q.id) st
                        else st.copy(linesLoaded = true, lines = ls.map { storedLine(it, st.pricesInclVat, st.products, st.carwashPct, st.policyDefaults) })
                    }
                    // Which cars this quotation covers is READ BACK from the lines, never
                    // stored twice: the lines are the record, so a quote reopened on the
                    // other tablet groups exactly as it was written.
                    val carIds = ls.mapNotNull { it.vehicleId }.distinct()
                    if (carIds.size > 1) {
                        val known = q.customerId?.let { cid -> runCatching { api.fetchVehicles(cid) }.getOrNull() }.orEmpty()
                        _s.update { st ->
                            // Same late-reply rule as the lines above: another quote's cars
                            // must never head this one's charges.
                            if (st.quoteId != q.id) st
                            else st.copy(
                                cars = carIds.map { id ->
                                    val v = known.firstOrNull { it.id == id }
                                    QuoteCar(id, v?.plate, listOfNotNull(v?.make, v?.model).joinToString(" ").ifBlank { "Vehicle" })
                                },
                                activeCarId = st.activeCarId ?: carIds.first(),
                            )
                        }
                    }
                }
                .onFailure { e ->
                    _s.update {
                        // Consume the latch with the failure: leaving it armed would fire
                        // the bill on whatever quote is opened next. Only this quote's own
                        // failure clears — a newer quote's fresh latch must survive an older
                        // launch's late error.
                        val clearLatch = it.quoteId == q.id || it.pendingBillQuoteId == q.id
                        it.copy(
                            error = "Couldn't load the quote's items — reopen it before saving. (${e.uiMessage()})",
                            pendingBillOnOpen = if (clearLatch) false else it.pendingBillOnOpen,
                            pendingBillQuoteId = if (clearLatch) null else it.pendingBillQuoteId,
                        )
                    }
                }
            // What they picked up at the counter lives on the BILL, not here — so it has to be
            // read from there to be shown at all. Everything past the quote's own lines was
            // added later; those first lines are the copy convert_quote_to_invoice made.
            loadBillExtras()
            // Asked for by the board: now the lines are in, build its bill — but only when
            // this launch's quote is still the open one AND the one that armed the latch.
            // Firing on linesLoaded alone billed the NEXT opened quote after a load failure.
            val st = _s.value
            if (shouldFirePendingBill(st.pendingBillOnOpen, st.pendingBillQuoteId, st.quoteId, st.linesLoaded) &&
                st.quoteId == q.id && st.pendingBillQuoteId == q.id
            ) {
                _s.update { it.copy(pendingBillOnOpen = false, pendingBillQuoteId = null) }
                convertToInvoice()
            }
        }
    }

    /**
     * Leave the builder for the list.
     *
     * Every builder-owned dialog closes with it. The picker is mounted on the screen, not
     * inside the builder branch, so returning to the list while it was open left it sitting
     * over the list — Cancel appeared to do nothing at all, because the thing it dismissed was
     * still on screen. The rest are here so no builder modal can outlive the quote it belongs to.
     */
    fun back() {
        _s.update {
            it.copy(
                mode = QuoteMode.LIST,
                pickerOpen = false, confirmDelete = false, sendOpen = false,
                adhocOpen = false, acceptOpen = false, linesOpen = false,
                datePickerOpen = false, timePickerOpen = false,
                // Leaving the builder drops any amend with it: it named the quote
                // just left, and must not unlock the next one opened.
                amending = false,
                // Leaving the builder drops the bill latch with it: it named the quote
                // just left, and must not fire on the next one opened.
                pendingBillOnOpen = false, pendingBillQuoteId = null,
                // busy belongs to work that was happening IN the builder. Carrying it out left
                // every control gated on !busy dead for the life of the screen — Back, Continue
                // to signature, Save draft, all of it — with nothing on screen explaining why.
                // Cleared here rather than in each caller, so no future one can strand it.
                busy = false,
                error = null,
            )
        }
        loadQuotes()
    }

    /**
     * Only a draft can be changed — or a quote explicitly reopened with Revise
     * ([QuoteState.amending]). Once a quote is issued the customer has been shown a
     * price, and once accepted they have signed it, so every keystroke past that point
     * used to be work the operator would silently lose (save_draft refused it).
     * Since 20260910000110 revise reopens the SAME row instead of forking, and
     * save_draft persists edits onto an issued/accepted quote — so the builder
     * unlocks in place here, and saving keeps the whole agreement (signature,
     * status, booking) with only the figures moved.
     */
    fun editable(s: QuoteState): Boolean = quoteEditable(s.status, s.amending) && !sendLocked(s)

    /** A background send is still saving/numbering the quote on screen (see [QuoteState.sendingQuote]). */
    fun sendLocked(s: QuoteState): Boolean = s.sendingQuote != null &&
        (s.sendingQuote == s.quoteId || (s.quoteId == null && s.sendingQuote == "new:${s.customerId}"))

    fun addProduct(p: ProductEntity) = _s.update { st ->
        if (!editable(st)) return@update st
        // Same product, DIFFERENT car, is a different charge: a wash on the Hilux must not
        // bump the quantity of the wash on the Swift. Only merge within one car's section.
        val car = st.lineCarId
        val i = st.lines.indexOfFirst { it.productId == p.id && it.vehicleId == car }
        val lines = if (i >= 0) st.lines.mapIndexed { j, l -> if (j == i) l.copy(qty = l.qty + 1) else l }
        else st.lines + quoteLine(p.id, p.name, p.sellingPriceCents, p.vatRatePct, gross = st.pricesInclVat, discountPolicy = policyOf(p.discountPolicy, p.kind, st.policyDefaults), carwashPct = st.carwashPct, policyDefaults = st.policyDefaults, priceInclusive = p.priceInclusive)
            .copy(vehicleId = car)
        st.copy(lines = lines)
    }

    fun openAdhoc() = _s.update { if (adhocCanOpen(it.status, it.amending, it.billOpen)) it.copy(adhocOpen = true) else it }
    fun closeAdhoc() = _s.update { it.copy(adhocOpen = false) }
    /** [isService] is asked for every time: work on a car sends the accepted quote to the
     *  board, goods over the counter do not, and a typed-in line has no product to ask. */
    fun addAdhoc(name: String, priceCents: Long, vatRate: Double = 15.0, isService: Boolean = true, companyId: String? = null) = _s.update { st ->
        if (!editable(st)) return@update st.copy(adhocOpen = false)
        if (name.isBlank() || priceCents <= 0) st.copy(adhocOpen = false)
        // priceCents is what was TYPED — already the shelf price when the shop quotes gross.
        else st.copy(
            adhocOpen = false,
            lines = st.lines + QuoteLine(
                null, name.trim(), centsToPlainText(priceCents), typedLineVat(st.companies, companyId, vatRate),
                companyId = companyId,
                priceIsGross = st.pricesInclVat, lineKind = if (isService) "service" else "product",
                discountPolicy = policyOf(null, if (isService) "service" else "product", st.policyDefaults),
                carwashPct = st.carwashPct, policyDefaults = st.policyDefaults,
                priceInclusive = st.pricesInclVat,
                vehicleId = st.lineCarId,
            ),
        )
    }

    /** Gross (pre-discount) subtotal in cents, for the "Subtotal" display row. */
    fun grossCents(s: QuoteState): Long = s.lines.sumOf { it.qty * it.unitCents }

    fun openLines() = _s.update { it.copy(linesOpen = true) }
    fun closeLines() = _s.update { it.copy(linesOpen = false) }

    fun toggleLine(i: Int) = _s.update { st -> if (!editable(st)) st else st.copy(lines = st.lines.mapIndexed { j, l -> if (j == i) l.copy(expanded = !l.expanded) else l.copy(expanded = false) }) }
    fun setQty(i: Int, q: Int) = _s.update { st -> if (!editable(st)) st else if (q <= 0) st.copy(lines = st.lines.filterIndexed { j, _ -> j != i }) else st.copy(lines = st.lines.mapIndexed { j, l -> if (j == i) l.copy(qty = q) else l }) }
    fun setDiscount(i: Int, d: Int) = _s.update { st -> if (!editable(st)) st else st.copy(lines = st.lines.mapIndexed { j, l -> if (j == i) l.copy(discountPct = d) else l }) }
    fun removeLine(i: Int) = _s.update { st -> if (!editable(st)) st else st.copy(lines = st.lines.filterIndexed { j, _ -> j != i }) }

    /**
     * Reopen an issued or accepted quote for editing, on the SAME row and number.
     * The server checks the money guards (no live bill, job not delivered),
     * audits the reopen and hands the quote back unchanged — and every later
     * save keeps the whole agreement (signature, status, booking) with only
     * the figures moved, so there is no second signature ceremony. [amending]
     * unlocks the builder in place, and the next save persists onto this
     * document — no fork, no second draft. A draft is already editable, so
     * revising one is a no-op by construction.
     */
    fun reviseQuote() {
        val s = _s.value
        val id = s.quoteId ?: return
        if (editable(s) || s.busy) return
        _s.update { it.copy(busy = true, error = null) }
        viewModelScope.launch {
            runCatching { api.reviseQuote(id) }
                .onSuccess { rev ->
                    _s.update {
                        it.copy(
                            busy = false,
                            amending = true,
                            status = rev.status ?: it.status,
                            ref = rev.number ?: it.ref,
                            savedRef = null,
                        )
                    }
                }.onFailure { e ->
                    _s.update { it.copy(busy = false, error = e.uiMessage("Couldn’t reopen this quote")) }
                }
        }
    }

    // ── price + Rs-discount editing (raw text lives on the line; cents derived) ──
    private fun moneyText(t: String) = t.filter { it.isDigit() || it == '.' }
    // Typing a price under gross quoting makes THAT figure the price (priceInclusive):
    // the freshly typed number is what the customer pays, stored as typed. A reopened old
    // line keeps its stored net until someone actually types here.
    fun setPrice(i: Int, t: String) = _s.update { st -> if (!editable(st)) st else st.copy(lines = st.lines.mapIndexed { j, l -> if (j == i) l.copy(priceText = moneyText(t), priceInclusive = l.priceIsGross) else l }) }
    fun setLineDiscMode(i: Int, m: DiscountMode) = _s.update { st -> if (!editable(st)) st else st.copy(lines = st.lines.mapIndexed { j, l -> if (j == i) l.copy(discountMode = m) else l }) }
    fun setLineDiscAmt(i: Int, t: String) = _s.update { st -> st.copy(lines = st.lines.mapIndexed { j, l -> if (j == i) l.copy(discountAmtText = moneyText(t)) else l }) }

    fun setUnitLabel(i: Int, t: String) = _s.update { st ->
        if (!editable(st)) st else st.copy(lines = st.lines.mapIndexed { j, l -> if (j == i) l.copy(unitLabel = t.take(24)) else l })
    }

    /**
     * Replace a line's description with these bullet rows.
     *
     * Refuses when the line holds something the tablet cannot author — a table, a
     * numbered list, bold text. The screen does not offer the editor in that case
     * either, but the guard lives here too: this is the function that would destroy
     * the back office's work, so this is where it says no.
     */
    fun setLineBullets(i: Int, bullets: List<String>) = _s.update { st ->
        if (!editable(st)) return@update st
        val line = st.lines.getOrNull(i) ?: return@update st
        if (!isBulletsOnly(parseRichDoc(line.richJson))) return@update st
        val doc = bulletsToRichDoc(bullets)
        st.copy(
            lines = st.lines.mapIndexed { j, l ->
                if (j != i) l
                else l.copy(
                    richJson = doc?.let { richDocToJson(it) },
                    // The flat mirror is derived here exactly as it is on the web, so
                    // the two platforms can never write different text for one tree.
                    description = doc?.let { richToPlainText(it) },
                )
            },
        )
    }

    // ── basket (order-level) discount ────────────────────────────────────────────
    fun setBasketMode(m: DiscountMode) = _s.update { if (!editable(it)) it else it.copy(basketMode = m, basketText = "") }
    fun setBasketText(t: String) = _s.update { if (!editable(it)) it else it.copy(basketText = if (it.basketMode == DiscountMode.PCT) t.filter { c -> c.isDigit() } else moneyText(t)) }

    private fun basketPct(s: QuoteState): Int = if (s.basketMode == DiscountMode.PCT) (s.basketText.toIntOrNull() ?: 0).coerceIn(0, 100) else 0
    private fun basketAmtCents(s: QuoteState): Long = if (s.basketMode == DiscountMode.AMT) (parseMoneyToCents(s.basketText) ?: 0L).coerceAtLeast(0) else 0
    private fun docDiscountKind(s: QuoteState): String? = when {
        // A bill discount cannot cover two companies (documents_entity_guard refuses it): while
        // the quote spans them it is neither shown nor sent, and each quote goes out undiscounted.
        spansCompanies(s) -> null
        s.basketMode == DiscountMode.AMT && basketAmtCents(s) > 0 -> "amount"
        s.basketMode == DiscountMode.PCT && basketPct(s) > 0 -> "percent"
        else -> null
    }
    private fun docDiscountValue(s: QuoteState): Double = when (docDiscountKind(s)) {
        "percent" -> basketPct(s).toDouble()
        "amount" -> centsToRupees(basketAmtCents(s))
        else -> 0.0
    }

    fun totals(s: QuoteState): DocDiscountTotals = computeDocTotals(
        s.lines.mapIndexed { i, it ->
            DocLineIn(
                qty = it.qty.toDouble(), unitCents = it.unitCents,
                discountKind = if (it.discountMode == DiscountMode.AMT) "amount" else "percent",
                discountPct = it.discountPct.toDouble(),
                discountAmtInclCents = if (it.discountMode == DiscountMode.AMT) it.discountAmtCents else 0L,
                // A non-VAT company's line carries no VAT whatever it says (lines_stamp_entity
                // forces 0): never show 15% the database will not store.
                vatRatePct = if (vatFreeLine(s, i)) 0.0 else it.vatRate,
                priceInclusive = it.priceInclusive,
            )
        },
        orderKind = docDiscountKind(s), orderPct = basketPct(s).toDouble(), orderAmtInclCents = basketAmtCents(s),
    )

    // ── one quote per company (tyre centre) — the tablet's mirror of company-split.ts ───────
    private fun QuoteLine.toDocLineIn() = DocLineIn(
        qty = qty.toDouble(), unitCents = unitCents,
        discountKind = if (discountMode == DiscountMode.AMT) "amount" else "percent",
        discountPct = discountPct.toDouble(),
        discountAmtInclCents = if (discountMode == DiscountMode.AMT) discountAmtCents else 0L,
        vatRatePct = vatRate,
        priceInclusive = priceInclusive,
    )

    /** True when line [i] is sold by a company that is not VAT-registered (two-company shops only). */
    private fun vatFreeLine(s: QuoteState, i: Int): Boolean =
        s.companies.size > 1 && lineCompany(s, i)?.let { id -> s.companies.firstOrNull { it.id == id } }?.vatRegistered == false

    /** The quote's only company, when it is not VAT-registered — its footer says "VAT exempt". */
    fun vatExemptOnly(s: QuoteState): Boolean = companyParts(s).singleOrNull()?.company?.vatRegistered == false

    /** The company that sells line [i] — what the database will stamp on it when it is saved. */
    fun lineCompany(s: QuoteState, i: Int): String? =
        s.lines.getOrNull(i)?.let { lineCompanyId(it.productId, s.productCompany, s.companies, s.docCompanyId, own = it.companyId) }

    /**
     * The quotes this one goes out as, one per company, with each one's own totals. Empty at a
     * one-company shop. The database makes the split (issue_checkout, run by the send route) —
     * this only shows it before anything is numbered.
     */
    private fun groupedCompanyParts(s: QuoteState): List<CompanyPart> {
        if (s.companies.size < 2 || s.lines.isEmpty()) return emptyList()
        return splitByCompany(s.lines.map { it.toDocLineIn() }, { i -> lineCompany(s, i) }, s.companies)
    }

    /** The preview for a normal split quote. "One quote" shows the combined paper instead. */
    fun companyParts(s: QuoteState): List<CompanyPart> =
        if (s.keepQuoteTogether) emptyList() else groupedCompanyParts(s)

    /** True while this draft's lines are sold by more than one company — it will go out as several quotes. */
    fun spansCompanies(s: QuoteState): Boolean = groupedCompanyParts(s).size > 1

    fun singleCombinedQuote(s: QuoteState): Boolean = s.keepQuoteTogether && spansCompanies(s)

    /** This quote is (or, once issued, will be) one of a visit's per-company quotes. checkout_group_id
     *  is set only on a split pair (issue_checkout), so this does not wait for the quote list. */
    private fun isSplitVisit(s: QuoteState): Boolean =
        !s.keepQuoteTogether && (!s.checkoutGroupId.isNullOrEmpty() || spansCompanies(s))

    /**
     * What this tablet cannot do yet for a visit split per company. Signing it is fine: the database
     * accepts every quote of the visit and opens ONE job (20261126000010). Billing it is not — the
     * bill is issued per company and paid across both (issue_checkout / record_checkout_payment),
     * which this till does not do yet, so goods-only accepts, deposits and Bill go to the back office.
     */
    private fun splitBlockReason(s: QuoteState, billing: Boolean = false): String? = when {
        !isSplitVisit(s) -> null
        billing -> "This visit is billed per company — bill it from the back office."
        // An issued pair: the quote open may be the goods half, whose sibling holds the work.
        !hasService(s) && !s.checkoutGroupId.isNullOrEmpty() ->
            "This visit is billed per company — sign it on its quote with the work on it, or bill it from the back office."
        !hasService(s) -> "Goods sold by two companies are billed per company — bill them from the back office."
        s.depositCents > 0 ->
            "A deposit on a visit billed per company is taken in the back office for now — accept without the deposit here."
        else -> null
    }

    // ── discount allowance — the tablet's mirror of app.document_discount_limits ─────────────
    // The database is the authority (app.assert_discount_allowed, raised from inside
    // issue_document) — this exists so the builder can clamp an input and explain the limit
    // before the cashier fills a basket the server will not be allowed to issue, and so an
    // offline sale is never queued only to fail the same guard on replay.

    private fun QuoteLine.toAllowanceInput() = AllowanceLineInput(
        qty = qty.toDouble(), unitCents = unitCents, vatRatePct = vatRate, policy = discountPolicy,
        discountKind = if (discountMode == DiscountMode.AMT) "amount" else "percent",
        discountPct = discountPct.toDouble(),
        discountAmountCents = if (discountMode == DiscountMode.AMT) discountAmtCents else 0L,
    )

    /** The basket discount in the CENTS the allowance module wants — [docDiscountValue] is
     *  rupees, built for the rupee-native RPC transport. */
    private fun allowanceDocDiscount(s: QuoteState): DocDiscount? = when (docDiscountKind(s)) {
        "percent" -> DocDiscount("percent", basketPct(s).toDouble())
        "amount" -> DocDiscount("amount", basketAmtCents(s).toDouble())
        else -> null
    }

    fun allowance(s: QuoteState): Allowance =
        computeAllowance(s.lines.map { it.toAllowanceInput() }, allowanceDocDiscount(s), s.approvedMaxCents, s.carwashPct)

    /** Why the accept/issue action is dead, when the reason is the discount and not something else. */
    fun discountBlockReason(s: QuoteState): String? {
        val a = allowance(s)
        return when {
            a.overCeiling -> "This discount is over the ${formatMUR(a.ceilingCents)} allowed on this quote — ask the owner."
            a.reasonRequired && s.discountReason.isBlank() -> "Add a reason for this discount before issuing."
            else -> null
        }
    }

    fun setDiscountReason(r: String) = _s.update { it.copy(discountReason = r) }

    // The bill is its own document — convert_quote_to_invoice copies the quote's order
    // discount onto it (see [lineTotals]'s own note), so the same figure applies here too;
    // its LINES are its own, since a carwash item added at the counter is a fresh line the
    // quote never saw.
    fun billAllowance(s: QuoteState): Allowance =
        computeAllowance(
            s.billLines.map { it.toAllowanceInput() },
            // A split visit's bill has no bill-wide discount: each company's own was allowed on its
            // own quote, and issue_document checks each company's bill again on its own.
            if (splitBill(s)) null else allowanceDocDiscount(s),
            s.billApprovedMaxCents, s.carwashPct,
        )

    fun billDiscountBlockReason(s: QuoteState): String? {
        val a = billAllowance(s)
        return when {
            a.overCeiling -> "This discount is over the ${formatMUR(a.ceilingCents)} allowed on this bill — ask the owner."
            a.reasonRequired && s.billDiscountReason.isBlank() -> "Add a reason for this discount before issuing."
            else -> null
        }
    }

    fun setBillDiscountReason(r: String) = _s.update { it.copy(billDiscountReason = r) }

    // ── "Ask the owner" — the tablet's side of OwnerOverrideDialog.tsx ──────────────────
    // One dialog, two possible targets (see overrideTarget): the quote's own discount, or
    // the bill's — a separate document with its own ceiling and its own approval.

    /** Opens the dialog for the QUOTE. A never-yet-saved draft has no id for the override
     *  to name, so this flushes a save first — the same reason the web's askOwner() calls
     *  doSave() before it will open OwnerOverrideDialog. */
    fun askOwnerForQuote() {
        val s = _s.value
        if (s.askOwnerBusy) return
        if (s.status != "draft" || s.quoteId != null) { openOverride("quote"); return }
        val cid = s.customerId ?: return
        _s.update { it.copy(askOwnerBusy = true) }
        viewModelScope.launch {
            runCatching { api.saveQuoteDraft(s.quoteId, cid, s.vehicleId, linesJson(s), docDiscountKind(s), docDiscountValue(s), s.discountReason, intakeJson(s)) }
                .onSuccess { d ->
                    _s.update { it.copy(askOwnerBusy = false, quoteId = d.id, savedRef = d.number ?: it.savedRef) }
                    openOverride("quote")
                }
                .onFailure { e -> _s.update { it.copy(askOwnerBusy = false, error = e.uiMessage()) } }
        }
    }

    /** The bill already has a real id (convertToInvoice's draft) by the time it can be open
     *  at all, so this never needs to flush anything first. */
    fun askOwnerForBill() {
        if (_s.value.billDocId != null) openOverride("bill")
    }

    private fun openOverride(target: String) {
        _s.update { s ->
            val requested = if (target == "bill") billAllowance(s).actualCents else allowance(s).actualCents
            s.copy(
                overrideTarget = target, overrideOwnerId = null, overridePin = "", overrideReason = "",
                overrideAmountText = if (requested > 0) centsToPlainText(requested) else "",
                overrideBusy = false, overrideError = null, overrideDone = false,
            )
        }
        loadOverrideOwners()
    }

    /**
     * Fetch the owners who may approve. Re-fetched every time the dialog opens.
     *
     * This used to cache on first success and never try again — but an RLS-scoped read
     * that runs before the session context is ready returns an EMPTY LIST, not an error.
     * That empty list was cached as "loaded", so the picker had nothing in it and no
     * error to show, and the dialog sat on "Loading owners…" for the rest of the app's
     * life: the owner stood there, the cashier tapped Approve, and nothing happened.
     *
     * Clearing overrideOwners to null on each open is what makes reopening RETRY rather
     * than show whatever the last attempt left behind. The query is two columns on an
     * indexed filter; it does not need caching.
     */
    private fun loadOverrideOwners() {
        _s.update { it.copy(overrideOwners = null, overrideOwnersError = null) }
        viewModelScope.launch {
            runCatching { api.fetchApprovingOwners() }
                .onSuccess { list -> _s.update { it.copy(overrideOwners = list, overrideOwnersError = null) } }
                .onFailure { e -> _s.update { it.copy(overrideOwnersError = e.uiMessage()) } }
        }
    }

    fun closeOverrideDialog() = _s.update { it.copy(overrideTarget = null) }
    fun pickOverrideOwner(id: String) = _s.update { it.copy(overrideOwnerId = id, overrideError = null) }
    fun setOverridePin(p: String) = _s.update { it.copy(overridePin = p.filter(Char::isDigit).take(4), overrideError = null) }
    fun setOverrideReason(r: String) = _s.update { it.copy(overrideReason = r) }
    fun setOverrideAmountText(t: String) = _s.update { it.copy(overrideAmountText = moneyText(t)) }

    fun submitOverride() {
        val s = _s.value
        val target = s.overrideTarget ?: return
        val ownerId = s.overrideOwnerId ?: return
        val cents = parseMoneyToCents(s.overrideAmountText)?.takeIf { it > 0 } ?: return
        val refId = (if (target == "bill") s.billDocId else s.quoteId) ?: return
        if (s.overridePin.length != 4 || s.overrideReason.isBlank()) return
        _s.update { it.copy(overrideBusy = true, overrideError = null) }
        viewModelScope.launch {
            val outcome = overrideApi.requestOverride(
                appUserId = ownerId, pin = s.overridePin, kind = "discount", refType = "document",
                refId = refId, reason = s.overrideReason.trim(), maxDiscountCents = cents,
            )
            // Win or lose, the PIN just typed has done its job — it is never held longer than
            // the one request it rode in on.
            _s.update { it.copy(overridePin = "") }
            when (outcome) {
                is OverrideOutcome.Approved -> {
                    _s.update {
                        val approved = it.copy(overrideBusy = false, overrideDone = true)
                        if (target == "bill") approved.copy(billApprovedMaxCents = cents) else approved.copy(approvedMaxCents = cents)
                    }
                    // Let the "approved" flourish be seen, then close on its own — mirrors the
                    // web dialog's 1.6s auto-close so the cashier isn't left clicking anything
                    // with the owner still standing there.
                    kotlinx.coroutines.delay(1600)
                    if (_s.value.overrideDone) closeOverrideDialog()
                }
                is OverrideOutcome.PinRejected ->
                    _s.update { it.copy(overrideBusy = false, overrideError = pinErrorCopy(outcome.reason)) }
                OverrideOutcome.NotOwner ->
                    _s.update { it.copy(overrideBusy = false, overrideError = "That didn't check out as an owner — try again.") }
                is OverrideOutcome.Failed ->
                    _s.update { it.copy(overrideBusy = false, overrideError = outcome.message) }
            }
        }
    }

    // Turning it off drops any crew already picked — accept_quote has nowhere to put them,
    // and the picker itself is hidden while this is off, so a stale pick could only survive
    // by the operator flipping it back on, which would make it look kept when it never was.
    fun setStartJobNow(v: Boolean) = _s.update { it.copy(startJobNow = v, crew = if (v) it.crew else emptyList()) }

    fun toggleNewVeh(open: Boolean) = _s.update {
        it.copy(newVehOpen = open, newVehPlate = "", newVehMake = "", newVehModel = "", error = null)
    }
    fun setNewVehPlate(v: String) = _s.update { it.copy(newVehPlate = v) }
    fun setNewVehMake(v: String) = _s.update { it.copy(newVehMake = v) }
    fun setNewVehModel(v: String) = _s.update { it.copy(newVehModel = v) }

    /** Register the car and put the quote straight onto it. */
    fun saveNewVehicle() {
        val st = _s.value
        val plate = st.newVehPlate.trim()
        val cust = st.customerId ?: return
        if (plate.isBlank()) { _s.update { it.copy(error = "Enter a plate") }; return }
        _s.update { it.copy(busy = true, error = null) }
        viewModelScope.launch {
            runCatching {
                val tenant = catalog.tenantId() ?: error("Not synced — pull the catalogue first")
                api.insertVehicle(
                    mu.carfection.pos.core.network.NewVehicleDto(
                        tenant, cust, plate,
                        st.newVehMake.trim().ifBlank { null },
                        st.newVehModel.trim().ifBlank { null },
                    ),
                )
            }.onSuccess { v ->
                val had = _s.value.cars.isNotEmpty()
                _s.update { it.copy(busy = false, newVehOpen = false, pickVehicles = it.pickVehicles + v) }
                // A car added to a quotation that already covers one JOINS it, rather than
                // replacing it — otherwise adding Yogen's third car would drop the first two.
                if (had) addQuoteCar(v) else pickQuoteVehicle(v)
            }.onFailure { e ->
                // Name the holder rather than dead-ending on "already exists" — that is what
                // drove staff to invent placeholder plates in the first place.
                // Match the unique-violation SIGNAL, never the bare word "plate": supabase-kt
                // appends the request URL (…/vehicles?select=id,plate,…) to every error message,
                // so contains("plate") fired on EVERY failure — an expired session then read as
                // "already registered" for a plate nobody holds. "duplicate" / "plate_normalized"
                // only ever appear in a genuine 23505 on vehicles_active_plate_key.
                val msg = e.message ?: ""
                val dup = msg.contains("duplicate", true) || msg.contains("plate_normalized", true)
                val owner = if (dup) api.vehicleOwnerByPlate(plate) else null
                _s.update {
                    it.copy(
                        busy = false,
                        error = when {
                            owner != null -> "$plate is already on $owner's card."
                            dup -> "$plate is already registered to another customer."
                            else -> e.uiMessage()
                        },
                    )
                }
            }
        }
    }

    fun toggleNewCust(open: Boolean) = _s.update {
        // Seed the name from whatever they already typed in the search box — they have just
        // told us who they are looking for.
        it.copy(newCustOpen = open, newCustName = if (open) it.pickQuery.trim() else "", newCustPhone = "", newCustEmail = "", error = null)
    }
    fun setNewCustName(v: String) = _s.update { it.copy(newCustName = v) }
    fun setNewCustPhone(v: String) = _s.update { it.copy(newCustPhone = v) }
    fun setNewCustEmail(v: String) = _s.update { it.copy(newCustEmail = v) }

    /**
     * Create the customer and carry straight on to their car — the point is to not leave the
     * quote. The phone is captured here so the WhatsApp field is prefilled when it is sent.
     */
    fun saveNewCustomer(force: Boolean = false) {
        val st = _s.value
        val name = st.newCustName.trim()
        if (name.isBlank()) { _s.update { it.copy(error = "Enter a name") }; return }
        // Same guard Intake has: nothing in the schema stops a second copy of a person, and a
        // duplicate here is how a quote ends up on a record that holds none of the history.
        if (!force) {
            _s.update { it.copy(busy = true, error = null) }
            viewModelScope.launch {
                val hit = api.findExistingCustomer(name, st.newCustPhone.trim().ifBlank { null })
                if (hit != null) {
                    val entity = mu.carfection.pos.core.database.CustomerEntity(hit.id, hit.name, hit.phone, hit.email ?: st.newCustEmail.trim().ifBlank { null })
                    runCatching { catalog.cacheCustomer(entity) }
                    _s.update { it.copy(busy = false, newCustOpen = false, newCustName = "", newCustPhone = "", newCustEmail = "") }
                    pickQuoteCustomer(entity)
                } else {
                    _s.update { it.copy(busy = false) }
                    saveNewCustomer(force = true)
                }
            }
            return
        }
        _s.update { it.copy(busy = true, error = null) }
        viewModelScope.launch {
            runCatching {
                val tenant = catalog.tenantId() ?: error("Not synced — pull the catalogue first")
                api.insertCustomer(
                    mu.carfection.pos.core.network.NewCustomerDto(
                        tenantId = tenant, name = name,
                        phone = st.newCustPhone.trim().ifBlank { null },
                        email = st.newCustEmail.trim().ifBlank { null },
                    ),
                )
            }.onSuccess { c ->
                val entity = mu.carfection.pos.core.database.CustomerEntity(c.id, c.name, c.phone, c.email)
                // Into the local cache too, so the very next search finds them instead of
                // inviting whoever is standing there to create them a second time.
                runCatching { catalog.cacheCustomer(entity) }
                _s.update { it.copy(busy = false, newCustOpen = false, newCustName = "", newCustPhone = "", newCustEmail = "") }
                pickQuoteCustomer(entity)
            }.onFailure { e -> _s.update { it.copy(busy = false, error = e.uiMessage()) } }
        }
    }

    /**
     * The customer signed a while back and has now brought the car in.
     *
     * Converts the SAME quote they agreed to, so the price, the lines and the signature are the
     * ones on record. The RPC is idempotent — a second tap returns the same job rather than
     * putting the car on the board twice.
     */
    /** Void a signed quote the customer never returned for. Retires it from the list. */
    fun voidThisQuote() {
        val id = _s.value.quoteId ?: return
        if (_s.value.busy) return
        _s.update { it.copy(busy = true, error = null, confirmDelete = false) }
        viewModelScope.launch {
            runCatching { api.voidQuote(id) }
                .onSuccess { _s.update { it.copy(busy = false) }; back() }
                .onFailure { e -> _s.update { it.copy(busy = false, error = e.uiMessage()) } }
        }
    }

    /**
     * The customer signed earlier and has now come back: raise the job from the
     * quote they actually signed. Carries everything the accept panel agreed —
     * the crew, the booked date/time, and the deposit — so nothing picked then
     * is silently dropped now (JOB-a73c: scheduled, no time, no deposit bill).
     * The original signature stands; none is taken here.
     */
    fun createJobFromQuote() {
        val s0 = _s.value
        val id = s0.quoteId ?: return
        if (s0.busy) return
        val crew = s0.crew
        // The picked moment, or nothing — unlike the accept panel, a returning
        // customer with no date stays unscheduled rather than defaulting to now.
        val scheduled = s0.startAt?.let { Instant.ofEpochMilli(it).toString() }
        val deposit = s0.depositCents.takeIf { it > 0 }
        _s.update { it.copy(busy = true, error = null) }
        viewModelScope.launch {
            runCatching {
                val jobId = api.convertQuoteToJob(id, crew.firstOrNull(), scheduledAt = scheduled)
                // convertQuoteToJob only sets the LEAD; the rest of the crew rides in
                // job_technicians the same way the accept-and-start-now path attaches them —
                // otherwise picking a crew here silently drops everyone but the first.
                catalog.tenantId()?.let { tenant ->
                    crew.drop(1).forEach { uid -> runCatching { api.addJobTechnician(tenant, jobId, uid) } }
                }
                // Record what the return visit confirmed, so the quote keeps the
                // story even after the job owns the schedule. Best-effort.
                runCatching { api.setQuoteBooking(id, scheduled, deposit?.let { it / 100.0 }) }
                // A deposit is money against a bill, and the bill is this quote —
                // raised now so the deposit has something to pay into, exactly as
                // accept-and-start-now does. The money itself is NOT taken here.
                val depositInvoice = if (deposit != null) {
                    runCatching {
                        val inv = api.convertQuoteToInvoice(id)
                        if (inv.status == null || inv.status == "draft") api.issueBill(inv.id, "inv:${inv.id}", sessionId = till.current.value?.id)
                        inv.id
                    }.getOrNull()
                } else null
                if (s0.takesPayments) depositInvoice?.let { collectBus.request(it, deposit) }
                Triple(jobId, depositInvoice, deposit)
            }.onSuccess { (jobId, _, deposit) ->
                _s.update { st ->
                    st.copy(
                        busy = false, jobId = jobId, createdJobId = jobId,
                        jobs = listOf(QuoteJobRef(jobId, st.vehPlate, st.veh.ifBlank { "Vehicle" })),
                        bookedForAt = s0.startAt, bookedDepositCents = deposit ?: 0,
                        // Deliberately NOT depositPending: that flag walks straight to
                        // Checkout, which is only right when the customer is standing
                        // here paying now. A returning customer's bill waits in
                        // TO COLLECT (the toast says so); the latched CollectBus
                        // request still dials the pad in whenever Checkout opens it.
                        depositPending = false,
                    )
                }
                loadQuotes()
                loadSupersededBills(id)
            }.onFailure { e -> _s.update { it.copy(busy = false, error = e.uiMessage()) } }
        }
    }

    /**
     * Does this quote have WORK on it?
     *
     * Work on a car goes to the jobs board; goods over the counter are a sale and belong
     * nowhere near the bays. A typed-in line states which it is (the ad-hoc sheet asks
     * every time); a catalogue line is answered by its product. A line that states
     * neither is read as work — that is what ad-hoc lines were before the sheet asked,
     * and the same fallback the database uses. It errs towards a job on purpose: a job
     * card raised in error is dismissed in one tap, whereas work with no card is work
     * nobody is tracking.
     */
    fun hasService(s: QuoteState): Boolean {
        // NOT KNOWN YET is not the same as NO WORK. A quote whose lines are still loading —
        // or whose load failed, which is what the shop sees when the tablet drops off the
        // network — has an empty list, and reading that as "goods only" hid Intake and Job
        // on a service quote and would have billed it instead of putting the car on the
        // board. Same reason the per-line fallback says 'service': the cost of guessing
        // wrong towards work is a job card dismissed in one tap.
        if (!s.linesLoaded || s.lines.isEmpty()) return true
        return s.lines.any { l ->
            (l.lineKind ?: s.products.firstOrNull { it.id == l.productId }?.kind ?: "service") == "service"
        }
    }

    // The panel opens on what the quote actually contains rather than on "yes" every time.
    // Still a toggle: a service quote signed today for work booked next month turns it off,
    // and the rare products-only job turns it on.
    /**
     * UPDATE — the whole ceremony a revision does not need.
     *
     * A revision is a price that was already agreed once: the customer signed the original,
     * the car is already on the board with its technician and its slot. Walking that back
     * through "start the work / assign a crew / sign again" asks four questions whose
     * answers have not changed, so this saves the corrected lines and accepts them directly.
     * convert_quote_to_job coalesces the technician, the booking and the signature, so
     * passing nothing leaves all three exactly as they were.
     *
     * The one thing that is NOT quiet is the money: where the job already carries an issued
     * or paid bill, accepting re-prices it — the old bill is voided and re-raised at the new
     * total, with any deposit carried across. That is named before it happens.
     */
    fun askUpdate() {
        val s = _s.value
        if (s.busy || s.updateChecking) return
        val job = s.jobId
        if (job == null) { confirmUpdate(); return }   // nothing billed to retire
        _s.update { it.copy(updateChecking = true, error = null) }
        viewModelScope.launch {
            val bill = api.fetchJobLiveBill(job)
            if (bill == null) { _s.update { it.copy(updateChecking = false) }; confirmUpdate() }
            else _s.update { it.copy(updateChecking = false, updateBill = bill, updateConfirmOpen = true) }
        }
    }

    fun cancelUpdate() = _s.update { it.copy(updateConfirmOpen = false, updateBill = null) }

    /**
     * Save the corrected lines, then accept them. Against the job when there is one — that
     * is the branch that retires the old bill and re-raises it — otherwise a plain accept.
     * No signature is passed: agreed_via records HOW it was agreed instead, so the document
     * says "revised" rather than carrying a blank where evidence should be.
     */
    fun confirmUpdate() {
        val s = _s.value
        if (s.busy) return
        val cid = s.customerId ?: run { _s.update { it.copy(error = "No customer on this quote") }; return }
        discountBlockReason(s)?.let { reason -> _s.update { it.copy(error = reason, updateConfirmOpen = false) }; return }
        _s.update { it.copy(busy = true, error = null, updateConfirmOpen = false) }
        viewModelScope.launch {
            staleDraftRow(s)?.let { stopOnStale(it); return@launch } // see StaleDraft.kt
            runCatching {
                val quoteId =
                    if (s.status == "draft" || s.amending)
                        api.saveQuoteDraft(s.quoteId, cid, s.vehicleId, linesJson(s), docDiscountKind(s), docDiscountValue(s), s.discountReason, intakeJson(s)).id
                    else s.quoteId ?: error("This quote hasn't been saved yet")
                if (s.jobId != null) api.convertQuoteToJobs(quoteId, technicianId = null, agreedVia = "revision")
                else api.acceptQuoteOnly(quoteId, agreedVia = "revision")
                quoteId
            }.onSuccess { id ->
                _s.update { it.copy(busy = false, status = "accepted", savedRef = QUOTE_UPDATED_MSG, updateBill = null) }
                loadQuotes()
                loadSupersededBills(id)
            }.onFailure { e ->
                _s.update { it.copy(busy = false, updateBill = null, error = e.uiMessage("Couldn't update this quotation")) }
            }
        }
    }

    fun openAccept() = _s.update {
        // Refused BEFORE the customer signs, not after: a pad that takes a signature and then
        // says no is worse than a button that explains itself.
        if (isSplitVisit(it) && !hasService(it)) splitBlockReason(it)?.let { reason -> return@update it.copy(error = reason) }
        it.copy(acceptOpen = true, startJobNow = hasService(it), agreedVia = null)
    }

    /** Signing here, or agreed elsewhere. Picking a channel puts the pad away. */
    fun setAgreedVia(via: String?) = _s.update { it.copy(agreedVia = via) }

    fun askDecline() = _s.update { it.copy(declineOpen = true, declineReason = "", error = null) }
    fun cancelDecline() = _s.update { it.copy(declineOpen = false, declineReason = "") }
    fun setDeclineReason(t: String) = _s.update { it.copy(declineReason = t.take(200)) }

    /**
     * The customer turned it down. Declined, not void: void is for paperwork raised in
     * error, and mixing the two is how "how many quotes do we lose?" stopped being
     * answerable. Cashiers may record it — the person who sent the quote hears the answer.
     */
    fun declineThisQuote() {
        val id = _s.value.quoteId ?: return
        if (_s.value.busy) return
        val reason = _s.value.declineReason.trim().ifBlank { null }
        _s.update { it.copy(busy = true, error = null, declineOpen = false) }
        viewModelScope.launch {
            runCatching { api.declineQuote(id, reason) }
                .onSuccess { _s.update { it.copy(busy = false, status = "declined", declineReason = "") }; loadQuotes(); back() }
                .onFailure { e -> _s.update { it.copy(busy = false, error = e.uiMessage()) } }
        }
    }
    fun closeAccept() = _s.update { it.copy(acceptOpen = false) }
    /**
     * Tap a technician to put them on the job, tap again to take them off. The first one
     * picked is the lead; picking that one off promotes whoever is next, so the job always
     * has a lead as long as anyone is on it.
     */
    fun pickTech(id: String) = _s.update {
        it.copy(crew = if (id in it.crew) it.crew - id else it.crew + id)
    }

    // ── when the car is booked in for ────────────────────────────────────────────
    // startAt == null means "start now". Picking a date keeps the time already chosen
    // (or the next half-hour); picking a time keeps the date (or today).
    fun openDatePicker() = _s.update { it.copy(datePickerOpen = true) }
    fun openTimePicker() = _s.update { it.copy(timePickerOpen = true) }
    fun closePickers() = _s.update { it.copy(datePickerOpen = false, timePickerOpen = false) }
    fun startNow() = _s.update { it.copy(startAt = null, datePickerOpen = false, timePickerOpen = false) }

    /** How long the work should take. Null clears it — "we don't know yet" is a real answer. */
    fun pickEstimate(minutes: Int?) = _s.update { it.copy(estimateMinutes = minutes) }

    // ── days + hours estimate picker ──────────────────────────────────────────────
    fun estimateDays(s: QuoteState): Int = (s.estimateMinutes ?: 0) / 1440
    fun estimateHours(s: QuoteState): Int = ((s.estimateMinutes ?: 0) % 1440) / 60

    /** Set the estimate from a days + hours pick. 0/0 clears it. Capped at the DB's 30 days. */
    fun setEstimate(days: Int, hours: Int) = _s.update {
        val mins = (days.coerceIn(0, 30) * 1440) + (hours.coerceIn(0, 23) * 60)
        it.copy(estimateMinutes = if (mins <= 0) null else mins.coerceAtMost(43200))
    }
    fun bumpEstimateDays(s: QuoteState, delta: Int) = setEstimate(estimateDays(s) + delta, estimateHours(s))
    fun bumpEstimateHours(s: QuoteState, delta: Int) = setEstimate(estimateDays(s), estimateHours(s) + delta)

    /**
     * What the customer leaves on signing. Tapping the chosen share again clears it — no
     * deposit is the normal case, and the shop must never be nudged into asking for one.
     */
    fun pickDepositPct(pct: Int?) = _s.update { st ->
        if (pct == null) st.copy(depositCents = 0)
        else st.copy(depositCents = (totals(st).totalCents * pct / 100) / 100 * 100)
    }

    /** Switch the deposit input between % chips and a typed Rs amount; clears the current pick. */
    fun setDepositMode(m: DiscountMode) = _s.update { it.copy(depositMode = m, depositAmtText = "", depositCents = 0) }

    /** A typed Rs deposit — the amount is the source of truth, clamped to the bill total. */
    fun setDepositAmtText(t: String) = _s.update { st ->
        val txt = moneyText(t)
        val cents = (parseMoneyToCents(txt) ?: 0L).coerceIn(0L, totals(st).totalCents)
        st.copy(depositAmtText = txt, depositCents = cents)
    }

    /** The share of the total this deposit represents, for highlighting the chip that set it. */
    fun depositPct(s: QuoteState): Int? {
        val total = totals(s).totalCents
        if (s.depositCents <= 0 || total <= 0) return null
        return DEPOSIT_CHOICES.firstOrNull { (total * it / 100) / 100 * 100 == s.depositCents }
    }

    companion object {
        /** A wash to a full day's ceramic — the shop's real spread of jobs. */
        val ESTIMATE_CHOICES = listOf(30, 60, 120, 240, 480)

        /** The splits a detailing shop actually asks for on signing. */
        val DEPOSIT_CHOICES = listOf(25, 50, 75)

        /** 90 → "1h 30m"; 1560 → "1d 2h". Spoken in days/hours, never "ninety minutes". */
        fun estimateLabel(minutes: Int): String {
            val d = minutes / 1440
            val h = (minutes % 1440) / 60
            val m = minutes % 60
            return listOfNotNull(
                if (d > 0) "${d}d" else null,
                if (h > 0) "${h}h" else null,
                if (m > 0 && d == 0) "${m}m" else null,
            ).joinToString(" ").ifEmpty { "0" }
        }
    }

    private fun currentStart(s: QuoteState): ZonedDateTime =
        s.startAt?.let { Instant.ofEpochMilli(it).atZone(ZoneId.systemDefault()) }
            ?: ZonedDateTime.now().let { it.plusMinutes((30 - it.minute % 30).toLong()).withSecond(0).withNano(0) }

    /** [utcMillis] is what the Material date picker hands back: midnight UTC on the chosen day. */
    fun pickDate(utcMillis: Long) = _s.update { s ->
        val day = Instant.ofEpochMilli(utcMillis).atZone(ZoneOffset.UTC).toLocalDate()
        val at = currentStart(s)
        s.copy(
            startAt = day.atTime(at.hour, at.minute).atZone(ZoneId.systemDefault()).toInstant().toEpochMilli(),
            datePickerOpen = false,
        )
    }

    fun pickTime(hour: Int, minute: Int) = _s.update { s ->
        val at = currentStart(s)
        s.copy(
            startAt = at.withHour(hour).withMinute(minute).withSecond(0).withNano(0).toInstant().toEpochMilli(),
            timePickerOpen = false,
        )
    }

    /** Labels for the two picker buttons — "Today"/"Tomorrow" read better than a bare date. */
    fun startDateLabel(s: QuoteState): String {
        val at = s.startAt?.let { Instant.ofEpochMilli(it).atZone(ZoneId.systemDefault()).toLocalDate() } ?: return "Today"
        val today = LocalDate.now()
        return when (at) {
            today -> "Today"
            today.plusDays(1) -> "Tomorrow"
            else -> at.format(DateTimeFormatter.ofPattern("EEE d MMM"))
        }
    }

    fun startTimeLabel(s: QuoteState): String =
        s.startAt?.let { Instant.ofEpochMilli(it).atZone(ZoneId.systemDefault()).format(DateTimeFormatter.ofPattern("HH:mm")) } ?: "Now"

    /** What gets written to jobs.scheduled_at — the picked moment, or now. */
    private fun scheduledIso(s: QuoteState): String =
        Instant.ofEpochMilli(s.startAt ?: System.currentTimeMillis()).toString()

    /** Open the job this quote already produced on the Jobs board (a quote maps to one job). */
    fun viewJob(jobId: String? = null) { (jobId ?: _s.value.jobId)?.let { openJobBus.request(it) } }

    /**
     * Read back every job card this quotation produced — one per car it covered.
     *
     * Read, never inferred: a quotation reopened tomorrow, or on the other tablet, or one
     * raised before any of this existed, still knows all of its cards. A late reply is
     * dropped unless the same quotation is still open, so it can never land on another.
     */
    /**
     * Whether a bill from a quotation this one replaced is still standing. Best-effort:
     * a warning that cannot be fetched must not stop the quote from opening — the RPCs
     * refuse the double-bill regardless, so this is what the operator SEES, not the guard.
     */
    private fun loadSupersededBills(quoteId: String) = viewModelScope.launch {
        val rows = runCatching { api.supersededBills(quoteId) }.getOrNull() ?: return@launch
        _s.update { st -> if (st.quoteId != quoteId) st else st.copy(supersededBills = rows) }
    }

    private fun loadQuoteJobs(quoteId: String) = viewModelScope.launch {
        // A split visit has ONE job, opened from its first quote (the group id) — the other
        // company's quote owns none of its own, so read the visit's job through the group.
        val group = _s.value.checkoutGroupId?.takeIf { _s.value.quoteId == quoteId && it != quoteId }
        val rows = jobsForQuoteOrVisit(quoteId, group, api::fetchJobsForQuote)
        if (rows.isEmpty()) return@launch
        _s.update { st ->
            if (st.quoteId != quoteId) st
            else st.copy(
                jobs = quoteJobRefs(rows),
                // documents.job_id named only the first card; if it named none, the board's
                // own link is still the truth about whether this quotation produced work.
                jobId = st.jobId ?: rows.first().id,
            )
        }
    }

    private fun linesJson(s: QuoteState): JsonArray = buildJsonArray {
        s.lines.forEachIndexed { i, l -> add(quoteLineJson(l, i)) }
    }

    /**
     * What reception recorded, per car, as `documents.intake` holds it:
     * {"cars":[{vehicle_id, markers, photos}]}.
     *
     * Saved onto the DRAFT so the acceptance transaction stamps each car's job itself.
     * Null when this quote came from no intake — save_draft then preserves whatever the
     * document already holds instead of blanking it.
     */
    private fun intakeJson(s: QuoteState): JsonObject? {
        val h = s.intake ?: return null
        return buildJsonObject {
            put("cars", buildJsonArray {
                h.cars.forEach { c ->
                    add(buildJsonObject {
                        put("vehicle_id", c.vehicleId)
                        put("markers", c.markers)
                        put("photos", buildJsonArray { c.photoPaths.forEach { p -> add(buildJsonObject { put("path", p) }) } })
                    })
                }
            })
            h.workRequest?.let { request ->
                put("work_request", buildJsonObject {
                    put("services", buildJsonArray { request.services.forEach(::add) })
                    request.tyreSize?.let { put("tyre_size", it) }
                    request.wheelPosition?.let { put("wheel_position", it) }
                    request.quantity?.let { put("quantity", it) }
                    request.priority?.let { put("priority", it) }
                    request.odometer?.let { put("odometer", it) }
                    request.concern?.let { put("concern", it) }
                    put("keys_received", request.keysReceived)
                })
            }
        }
    }

    fun askDelete() = _s.update { it.copy(confirmDelete = true, error = null) }
    fun cancelDelete() = _s.update { it.copy(confirmDelete = false) }

    /**
     * Discard this draft. Only ever a draft: an issued or accepted quote is a document the
     * customer has been shown, and the DB refuses to delete one regardless of what is asked.
     * An unsaved draft (no id) has nothing on the server, so it just closes.
     */
    fun deleteDraft() {
        val s = _s.value
        if (s.status != "draft") { _s.update { it.copy(confirmDelete = false, error = "Only a draft can be discarded.") }; return }
        val id = s.quoteId
        if (id == null) { _s.update { it.copy(confirmDelete = false) }; back(); return }
        _s.update { it.copy(busy = true, confirmDelete = false, error = null) }
        viewModelScope.launch {
            runCatching { api.deleteDraftDocument(id) }
                .onSuccess {
                    _s.update { it.copy(busy = false) }
                    back()
                    loadQuotes()
                }
                .onFailure { e ->
                    // Something real was raised FROM this draft — a bill, a revision, a copy —
                    // and points back at it through documents.source_document_id. Say that,
                    // rather than leaking "violates foreign key constraint …" to the shop.
                    val fk = (e.message ?: "").contains("foreign key", true) || (e.message ?: "").contains("violates", true)
                    _s.update {
                        it.copy(busy = false, error = if (fk) "Another document was raised from this quote and still refers back to it, so it can't be discarded." else e.uiMessage())
                    }
                }
        }
    }

    /**
     * Change who a DRAFT is for. The picker is the same one a standalone quote starts from, and
     * the change persists on the next save — saveQuoteDraft already sends customer_id and
     * vehicle_id. Refused on anything issued: that document has been shown to a customer.
     */
    fun changeCustomer() {
        if (_s.value.status != "draft") { _s.update { it.copy(error = "This quote is already issued — its customer can't be changed.") }; return }
        reopenPicker()
    }

    fun saveDraft() {
        val s = _s.value
        if (s.busy) return // double-tap = two inserted drafts when quoteId is null
        if (sendLocked(s)) { _s.update { it.copy(error = SENDING_WAIT) }; return }
        if (!s.linesLoaded) { _s.update { it.copy(error = "Items still loading — wait a moment, or reopen the quote.") }; return }
        val cid = s.customerId ?: run { _s.update { it.copy(error = "No customer on this quote") }; return }
        _s.update { it.copy(busy = true, error = null) }
        viewModelScope.launch {
            runCatching { api.saveQuoteDraft(s.quoteId, cid, s.vehicleId, linesJson(s), docDiscountKind(s), docDiscountValue(s), s.discountReason, intakeJson(s)) }
                .onSuccess { d ->
                    _s.update {
                        it.copy(
                            busy = false, quoteId = d.id, savedRef = d.number ?: "Draft saved",
                            status = d.status ?: it.status,
                            // save_draft hands the row back AFTER draft_follows_lines ran: the
                            // company a hand-typed line added next will be stamped with.
                            docCompanyId = d.legalEntityId ?: it.docCompanyId,
                            // signed is deliberately untouched: a revise keeps the
                            // agreement (20260910000130) — the signature, the status
                            // and the booking all carry, only the figures move.
                        )
                    }
                }
                .onFailure { e -> _s.update { it.copy(busy = false, error = e.uiMessage()) } }
        }
    }

    /** [signaturePng] is the client's acceptance signature drawn on the pad — required by the UI. */
    fun create(signaturePng: ByteArray?) {
        val s = _s.value
        if (s.busy) return // double-tap on a fresh quote = two quotes -> two jobs
        if (sendLocked(s)) { _s.update { it.copy(error = SENDING_WAIT) }; return }
        val cid = s.customerId ?: return
        if ((s.status == "draft" || s.amending) && !s.linesLoaded) { _s.update { it.copy(error = "Items still loading — wait a moment before accepting.") }; return }
        // The database is the authority (app.assert_discount_allowed, raised from inside
        // issue_document) — this mirrors it so the discount is refused HERE rather than after
        // the client has signed, and so an offline accept is never queued only to fail the
        // same guard on replay. The UI disables this button on the same condition.
        discountBlockReason(s)?.let { reason -> _s.update { it.copy(error = reason) }; return }
        splitBlockReason(s)?.let { reason -> _s.update { it.copy(error = reason) }; return }
        _s.update { it.copy(busy = true, error = null) }
        viewModelScope.launch {
            // The screen says draft but the server already issued it (a send whose delivery
            // failed, or another device): saving would write the cart over the issued quote and
            // the split below would be refused — "only a draft can be split by company".
            staleDraftRow(s)?.let { stopOnStale(it); return@launch }
            // Split one quote per company on the way to signing (see [reopenAfterSplit]).
            var splitDone = false
            runCatching {
                // The signature uploads first — if it can't be stored, nothing is accepted.
                val sigPath = signaturePng?.let {
                    val tenant = catalog.tenantId() ?: error("Not synced — pull the catalogue first")
                    api.uploadSignature(tenant, it)
                }
                // A draft — or a quote reopened with Revise — gets the builder's edits
                // persisted first. Any other issued/accepted quote converts as-is; the
                // RPC is idempotent and hands back the same job.
                val savedId =
                    if (s.status == "draft" || s.amending) api.saveQuoteDraft(s.quoteId, cid, s.vehicleId, linesJson(s), docDiscountKind(s), docDiscountValue(s), s.discountReason, intakeJson(s)).id
                    else s.quoteId ?: error("This quote hasn't been saved yet")
                // Two companies sell what is on this draft: issue it as one quote per company
                // first (the same issue_checkout the send uses) — accepting it as it stands would
                // number ONE quote spanning both. The accept below then covers the whole visit.
                val quoteId =
                    if (splitBeforeAccept(draftCheck(s.status, s.amending, serverStatus = null), s.status, spansCompanies(s)))
                        api.issueQuoteAcrossCompanies(savedId, "quote-accept:$savedId")
                            .also { ids -> splitDone = ids.size > 1 }
                            .firstOrNull() ?: savedId
                    else savedId
                // Signed, but the work is not starting today — no job, no card on the board.
                // "Create job" on this quote raises it whenever the customer comes back.
                if (!s.startJobNow) {
                    api.acceptQuoteOnly(quoteId, sigPath, s.who.takeUnless { it.isBlank() || it == "—" }, s.agreedVia)
                    // GOODS ONLY: the signature is not a promise of future work, it is a purchase.
                    // When the customer is here paying now (signed at the pad on a paying
                    // till) the pad still opens on it — but the bill is raised as a DRAFT
                    // and waits: Checkout issues it as the money is taken, exactly as it
                    // already does for a job's own draft bill. A phone order for pickup
                    // later (agreed by WhatsApp/phone/email, or any accept on a tablet
                    // that takes no money) has nobody at the till, so issuing it on the
                    // spot would book a fiscal number and a stock movement for money nobody
                    // has paid — it stays a draft in TO COLLECT until collection instead
                    // (see [shouldDeferGoodsBill]). Best-effort: a billing hiccup must not
                    // un-accept a signed quote — "Bill now" on this quote picks it up,
                    // idempotently, under the same key.
                    val goodsBill = if (shouldDeferGoodsBill(hasService(s), s.startJobNow)) {
                        runCatching { api.convertQuoteToInvoice(quoteId) }.getOrNull()
                    } else null
                    // convert hands back the line's STANDING bill when there already is one:
                    // an already-issued bill is yesterday's done deal, not a draft to wait on.
                    val goodsIssued = goodsBill != null && goodsBill.status != null && goodsBill.status != "draft"
                    // The walk to the pad is for money changing hands NOW: the customer in
                    // front of the operator, on a till that takes it. A phone agreement has
                    // nobody here to pay — walking there would bounce the operator to a pad
                    // with no customer behind it, so those orders wait in TO COLLECT instead.
                    val walkToPad = goodsBill != null && _s.value.takesPayments && s.agreedVia == null
                    if (walkToPad) goodsBill?.let {
                        collectBus.request(it.id, s.depositCents.takeIf { d -> d > 0 })
                    }
                    // Finish the job the success path below would have done. Returning early
                    // from runCatching skips it entirely, which left busy stuck true — every
                    // control gated on it then read "Saving…"/"Working…" for ever, with the
                    // quote actually accepted on the server and no way to tell from the screen.
                    _s.update {
                        it.copy(
                            busy = false, quoteId = quoteId, status = "accepted",
                            acceptOpen = false, intake = null, signed = sigPath != null || it.agreedVia != null,
                            jobId = null, jobs = emptyList(), createdJobId = null,
                            // A draft is not a bill yet — only an already-issued bill flips
                            // this. The draft shows in the bills card below as open, and the
                            // footer names it as waiting for collection.
                            billed = it.billed || goodsIssued,
                            bills = goodsBill?.let { d ->
                                it.bills.filterNot { b -> b.id == d.id } +
                                    BillRef(d.id, d.number, d.status ?: "draft", rupeesToCents(d.totalIncl))
                            } ?: it.bills,
                            // Reuses the deposit hand-off: on a paying till with the customer
                            // here, this walks the operator straight to Checkout with the pad
                            // already waiting (it issues the draft as the money lands).
                            depositPending = walkToPad,
                            // No walk means nobody is standing at a pad: say where the bill
                            // waits. A draft has no number yet, so it names the wait rather
                            // than a document — the dialog reads it as "Billed on collection".
                            createdInvoiceRef = if (goodsBill != null && !walkToPad) goodsBill.number ?: "Draft raised" else null,
                            sendBusy = false, sendDone = null, sendError = null,
                        )
                    }
                    // What was agreed for the return visit lives on the quote now, so
                    // "Create job" honours the date and the deposit whenever the
                    // customer comes back — even on the other tablet. Best-effort:
                    // the quote is accepted regardless — but the local mirror only
                    // follows a CONFIRMED write, never a failed one, or this tablet
                    // would show a booking the server (and the other tablet) lack.
                    if (s.startAt != null || s.depositCents > 0) {
                        runCatching {
                            api.setQuoteBooking(
                                quoteId,
                                s.startAt?.let { Instant.ofEpochMilli(it).toString() },
                                s.depositCents.takeIf { it > 0 }?.let { it / 100.0 },
                            )
                        }.onSuccess {
                            _s.update { it.copy(bookedForAt = s.startAt, bookedDepositCents = s.depositCents) }
                        }
                    }
                    loadQuotes()
                    // The bill above is best-effort by design — a hiccup must not un-accept a
                    // signed quote — and one of the things it now fails on is a bill left
                    // standing by a quotation this one replaced. Swallowed, that reads as an
                    // accepted quote with no bill and no reason given: the exact silence this
                    // whole change exists to end. Re-read, so the warning card appears and
                    // names what is blocking it. (loadSupersededBills fires on quote OPEN;
                    // this state was reached without one.)
                    loadSupersededBills(quoteId)
                    return@runCatching Triple(quoteId, null, null)
                }
                // ONE JOB PER CAR. A quote covering one car returns one job, from the very
                // same path it always took — the RPC delegates it. Yogen's three come back as
                // three cards, each already carrying its own damage report and photos, stamped
                // inside the acceptance transaction rather than by a follow-up call.
                val jobIds = api.convertQuoteToJobs(quoteId, s.crew.firstOrNull(), signaturePath = sigPath, signedName = s.who.takeUnless { it.isBlank() || it == "—" }, agreedVia = s.agreedVia)
                val jobId = jobIds.firstOrNull() ?: error("The quote was accepted but no job came back")
                // Book the cars in, with how long they should take. Safe to retry: the
                // conversion is idempotent, so a failed schedule write re-runs against the
                // same jobs.
                jobIds.forEach { id -> runCatching { api.setJobSchedule(id, scheduledIso(s), s.estimateMinutes) } }

                // convert_quote_to_jobs set the LEAD on each; everyone else picked on the accept
                // panel goes into job_technicians. Best-effort per person: a crew member failing
                // to attach must not fail an accepted quote that already has its jobs.
                catalog.tenantId()?.let { tenant ->
                    jobIds.forEach { id ->
                        s.crew.drop(1).forEach { uid ->
                            runCatching { api.addJobTechnician(tenant, id, uid) }
                        }
                    }
                }

                // A deposit is money against a bill, and the bill is this quote. Raise it now so
                // there is something to pay into; the customer then settles the balance when they
                // collect the car. The money itself is NOT taken here — the pad takes it, with the
                // cash in hand, and the cashier can still change the figure.
                val depositInvoice = if (s.depositCents > 0) {
                    runCatching {
                        val inv = api.convertQuoteToInvoice(quoteId)
                        if (inv.status == null || inv.status == "draft") api.issueBill(inv.id, "inv:${inv.id}", sessionId = till.current.value?.id)
                        inv.id
                    }.getOrNull()
                } else null

                Triple(quoteId, jobId, depositInvoice)
            }.onSuccess { (quoteId, jobId, depositInvoice) ->
                // The condition record is NOT stamped here any more. It rides on the quote
                // (save_draft → documents.intake) and convert_quote_to_jobs writes each car's
                // markers and photos onto that car's job inside the acceptance transaction.
                // This used to be a best-effort follow-up call: with one car a dropped request
                // silently lost the damage report, and with three there was no way to say which
                // car's report was lost. One writer, one transaction.
                // Hand the bill to Checkout with the deposit already dialled in. The cashier
                // still presses the button — the customer's money is theirs to take, not ours.
                // On a quotation tablet there is no Checkout: the invoice is raised all the
                // same and waits in TO COLLECT on the paying till.
                if (_s.value.takesPayments) depositInvoice?.let { collectBus.request(it, _s.value.depositCents) }

                // signed = true: the tablet's accept flow requires the client's signature.
                // The amend ends here: a signed quote locks again, or the next
                // keystroke would silently un-sign the deal just agreed.
                _s.update {
                    it.copy(
                        busy = false, quoteId = quoteId, status = "accepted", createdJobId = jobId, jobId = jobId,
                        acceptOpen = false, intake = null, signed = true,
                        sendBusy = false, sendDone = null, sendError = null,
                        depositPending = depositInvoice != null,
                        amending = false,
                    )
                }
                // Three cars accepted means three cards; the screen offers each one.
                if (splitDone) reopenAfterSplit(quoteId) else loadQuoteJobs(quoteId)
            }.onFailure { e -> _s.update { it.copy(busy = false, error = e.uiMessage()) } }
        }
    }

    /**
     * Open this quote's bill: persist the quote, copy it into a draft invoice, and hand back
     * the SAME draft every time.
     *
     * convert_quote_to_invoice is idempotent per quote, so the customer who walks the shop
     * three times has one bill that grows, not three invoices. It only stops being addable
     * once someone issues it, and then it is a numbered fiscal document and frozen.
     */
    fun convertToInvoice() {
        val s = _s.value
        if (s.busy) return // double-tap on a fresh quote = two quotes -> two invoices
        if (sendLocked(s)) { _s.update { it.copy(error = SENDING_WAIT) }; return }
        val cid = s.customerId ?: run { _s.update { it.copy(error = "No customer on this quote") }; return }
        if (s.lines.isEmpty()) { _s.update { it.copy(error = "Add a line before billing") }; return }
        splitBlockReason(s, billing = true)?.let { reason -> _s.update { it.copy(error = reason) }; return }
        _s.update { it.copy(busy = true, error = null) }
        viewModelScope.launch {
            staleDraftRow(s)?.let { stopOnStale(it); return@launch } // see StaleDraft.kt
            // A split visit's bill holds BOTH companies' quoted lines (app.quote_pair_invoice):
            // the other quote's count as quoted too, not as extras added at the counter.
            var siblingKeys: List<Pair<String?, String>> = emptyList()
            runCatching {
                // same freeze rule as accept: drafts — and quotes reopened with
                // Revise — are re-saved, everything else converts as-is
                val quoteId =
                    if (s.status == "draft" || s.amending) api.saveQuoteDraft(s.quoteId, cid, s.vehicleId, linesJson(s), docDiscountKind(s), docDiscountValue(s), s.discountReason, intakeJson(s)).id
                    else s.quoteId ?: error("This quote hasn't been saved yet")
                val draft = api.convertQuoteToInvoice(quoteId)
                // Already issued (by the board, say) — nothing to add to, hand it back as it stands.
                if (draft.status != null && draft.status != "draft") return@runCatching Pair(draft, emptyList<QuoteLine>())
                val billLines = api.fetchQuoteLines(draft.id).map { storedLine(it, _s.value.pricesInclVat, _s.value.products, _s.value.carwashPct, _s.value.policyDefaults) }
                siblingKeys = runCatching {
                    pairSiblingIds(s.checkoutGroupId, quoteId, _s.value.quotes.map { it.id to it.checkoutGroupId })
                        .flatMap { id -> api.fetchQuoteLines(id).map { l -> l.productId to l.title } }
                }.getOrDefault(emptyList())
                // A split visit's bill carries each quote's own discount on the side; the panel
                // prices with those. A failed read shows the panel without them (issuing still
                // applies them) rather than blocking the bill.
                val stored = if (_s.value.companies.size > 1) runCatching { api.fetchStoredCompanyDiscounts(draft.id) }.getOrDefault(emptyMap()) else emptyMap()
                _s.update { st ->
                    st.copy(billCompanyDiscounts = stored.mapValues { (_, d) ->
                        CompanyDiscount(d.kind, if (d.kind == "amount") Math.round(d.value * 100).toDouble() else d.value)
                    })
                }
                Pair(draft, billLines)
                // Raising the bill accepts the quote on the server too (convert_quote_to_invoice,
                // 20260804000010) — carry that here, or the screen keeps offering to re-save and
                // re-bill a draft the server no longer has.
            }.onSuccess { (draft, lines) ->
                if (lines.isEmpty() && draft.status != null && draft.status != "draft") {
                    // Issued: a numbered fiscal document, frozen. Nothing more can go on it,
                    // and raising a second invoice behind the operator's back would only hide
                    // that. A customer who has already settled and wants one more thing is a
                    // counter sale, which Checkout already does.
                    _s.update {
                        it.copy(
                            busy = false, acceptOpen = false, status = "accepted", billed = true,
                            bills = it.bills.filterNot { b -> b.id == draft.id } +
                                BillRef(draft.id, draft.number, draft.status, rupeesToCents(draft.totalIncl)),
                            error = "${draft.number ?: "This bill"} is already issued, so nothing can be added to it. Ring the extras up in Checkout as a counter sale.",
                            // The bill owns the price now — the quote locks again.
                            amending = false,
                        )
                    }
                } else {
                    _s.update {
                        it.copy(
                            // The quote's own lines panel gets out of the way: the bill is what
                            // is being worked on now, and it wants the same side of the screen.
                            busy = false, acceptOpen = false, linesOpen = false, status = "accepted",
                            billOpen = true, billDocId = draft.id, billLines = lines,
                            // The bill owns the price from here: the quote locks again, so
                            // a later tweak can't price the bill stale behind its back.
                            amending = false,
                            // The quote's lines were copied across first — labelled "quoted",
                            // still editable. Matched by content, not position: a quoted line
                            // removed on an earlier visit must not turn an extra into "quoted".
                            billQuotedCount = quotedPrefixLength(it.lines.map { l -> l.productId to l.title } + siblingKeys, lines.map { l -> l.productId to l.title }),
                            // billDocId just (re)bound to draft.id — an approval taken out for a
                            // PRIOR visit's bill (already closed, see closeBill) must not be read
                            // as covering this one. When draft.id is the SAME still-draft bill
                            // reopened mid-visit, closeBill already cleared this, so there is
                            // nothing to lose; when it differs, this is exactly the reset needed.
                            billApprovedMaxCents = null,
                        )
                    }
                }
            }
                .onFailure { e -> _s.update { it.copy(busy = false, error = e.uiMessage()) } }
        }
    }

    // ── the bill basket ──────────────────────────────────────────────────────
    /** Read the live bill and keep whatever is on it beyond the quote's own lines. */
    private suspend fun loadBillExtras() {
        val st = _s.value
        val bill = st.bills.firstOrNull { it.isDraft } ?: st.bills.firstOrNull()
        if (bill == null || !st.linesLoaded) return
        val lines = runCatching { api.fetchQuoteLines(bill.id) }.getOrNull() ?: return
        _s.update { cur ->
            // The operator may have opened another quote while this was in flight; the bill
            // it was read from has to still be one of THIS quote's.
            if (cur.bills.none { it.id == bill.id }) cur
            else cur.copy(
                bills = cur.bills.map { b ->
                    if (b.id != bill.id) b
                    else b.copy(extras = lines.drop(quotedPrefixLength(cur.lines.map { l -> l.productId to l.title }, lines.map { l -> l.productId to l.title })).map { storedLine(it, cur.pricesInclVat, cur.products, cur.carwashPct, cur.policyDefaults) })
                },
            )
        }
    }

    fun addToBill(p: ProductEntity) = _s.update { st ->
        if (!st.billOpen) st else st.copy(
            billLines = st.billLines + quoteLine(p.id, p.name, p.sellingPriceCents, p.vatRatePct, gross = st.pricesInclVat, discountPolicy = policyOf(p.discountPolicy, p.kind, st.policyDefaults), carwashPct = st.carwashPct, policyDefaults = st.policyDefaults, priceInclusive = p.priceInclusive),
        )
    }

    fun addAdhocToBill(name: String, priceCents: Long, vatRate: Double = 15.0, isService: Boolean = false, companyId: String? = null) = _s.update { st ->
        if (!st.billOpen || name.isBlank() || priceCents <= 0) st.copy(adhocOpen = false)
        else st.copy(
            adhocOpen = false,
            billLines = st.billLines + QuoteLine(
                null, name.trim(), centsToPlainText(priceCents), typedLineVat(st.companies, companyId, vatRate),
                companyId = companyId,
                priceIsGross = st.pricesInclVat, lineKind = if (isService) "service" else "product",
                discountPolicy = policyOf(null, if (isService) "service" else "product", st.policyDefaults),
                carwashPct = st.carwashPct, policyDefaults = st.policyDefaults,
                priceInclusive = st.pricesInclVat,
                vehicleId = st.lineCarId,
            ),
        )
    }

    /** Every line on a draft bill is worked on the same way — quoted or added at the
     *  counter (see [billLineEditable] for the owner's rule). */
    private fun billEditable(st: QuoteState, i: Int) = billLineEditable(i, st.billLines.size)

    private fun mapBillLine(i: Int, f: (QuoteLine) -> QuoteLine) = _s.update { st ->
        if (!billEditable(st, i)) st
        else st.copy(billLines = st.billLines.mapIndexed { j, l -> if (j == i) f(l) else l })
    }

    fun openBillLines() = _s.update { it.copy(billLinesOpen = true) }

    /** Closing collapses whatever was open, so the basket behind the panel does not come back
     *  with an editor unfolded across it. */
    fun closeBillLines() = _s.update { st ->
        st.copy(billLinesOpen = false, billLines = st.billLines.map { it.copy(expanded = false) })
    }

    fun toggleBillLine(i: Int) = _s.update { st ->
        if (!billEditable(st, i)) st
        else st.copy(billLines = st.billLines.mapIndexed { j, l -> l.copy(expanded = j == i && !l.expanded) })
    }

    fun setBillQty(i: Int, q: Int) = _s.update { st ->
        if (!billEditable(st, i)) st
        else if (q <= 0) st.copy(billLines = st.billLines.filterIndexed { j, _ -> j != i }, billQuotedCount = quotedCountAfterRemoval(i, st.billQuotedCount))
        else st.copy(billLines = st.billLines.mapIndexed { j, l -> if (j == i) l.copy(qty = q) else l })
    }

    fun setBillPrice(i: Int, t: String) = mapBillLine(i) { it.copy(priceText = moneyText(t), priceInclusive = it.priceIsGross) }
    fun setBillUnitLabel(i: Int, t: String) = mapBillLine(i) { it.copy(unitLabel = t.take(24)) }
    fun setBillLineDiscMode(i: Int, m: DiscountMode) = mapBillLine(i) { it.copy(discountMode = m) }
    fun setBillDiscount(i: Int, d: Int) = mapBillLine(i) { it.copy(discountPct = d) }
    fun setBillLineDiscAmt(i: Int, t: String) = mapBillLine(i) { it.copy(discountAmtText = moneyText(t)) }

    /** Same rule as [setLineBullets]: bullets only, and never over something richer. */
    fun setBillLineBullets(i: Int, bullets: List<String>) = _s.update { st ->
        val line = st.billLines.getOrNull(i) ?: return@update st
        if (!billEditable(st, i) || !isBulletsOnly(parseRichDoc(line.richJson))) return@update st
        val doc = bulletsToRichDoc(bullets)
        st.copy(
            billLines = st.billLines.mapIndexed { j, l ->
                if (j != i) l else l.copy(richJson = doc?.let { richDocToJson(it) }, description = doc?.let { richToPlainText(it) })
            },
        )
    }

    fun removeBillLine(i: Int) = _s.update { st ->
        if (!billEditable(st, i)) st else st.copy(billLines = st.billLines.filterIndexed { j, _ -> j != i }, billQuotedCount = quotedCountAfterRemoval(i, st.billQuotedCount))
    }

    fun billTotals(s: QuoteState): DocDiscountTotals =
        if (splitBill(s)) splitBillTotals(s) else lineTotals(s, s.billLines)

    /**
     * This bill is a split visit's: one invoice per company, each with its OWN quote's discount
     * (template_overrides, applied by issue_checkout). The open quote's discount is only one of
     * them — the panel used to take it off every company's lines, so opened from the tyres quote
     * the services were discounted too, and from the services quote no discount showed at all.
     */
    private fun splitBill(s: QuoteState): Boolean =
        s.companies.size > 1 && (!s.checkoutGroupId.isNullOrEmpty() || s.billCompanyDiscounts.isNotEmpty())

    /** The bill as issue_checkout will issue it: per company, each company's own discount — only
     *  when it really bills more than one company (as checkoutDiscountsFrom decides at issue). */
    private fun splitBillTotals(s: QuoteState): DocDiscountTotals =
        visitBillTotals(
            s.billLines.map { it.toDocLineIn() },
            { i -> lineCompanyId(s.billLines[i].productId, s.productCompany, s.companies, own = s.billLines[i].companyId) },
            s.companies, s.billCompanyDiscounts,
        )

    /**
     * What a set of lines comes to, priced the way this document prices.
     *
     * Anything showing money has to go through here. A hand-rolled `qty × unitCents` on the
     * quote's ALSO ON THEIR BILL section printed Rs 17,391.30 against a Rs 20,000 shelf
     * price: unitCents is always the NET, and that sum both forgot to gross it up and
     * ignored the line's discount.
     */
    fun lineTotals(s: QuoteState, lines: List<QuoteLine>): DocDiscountTotals = computeDocTotals(
        lines.map {
            DocLineIn(
                qty = it.qty.toDouble(), unitCents = it.unitCents,
                discountKind = if (it.discountMode == DiscountMode.AMT) "amount" else "percent",
                discountPct = it.discountPct.toDouble(),
                discountAmtInclCents = if (it.discountMode == DiscountMode.AMT) it.discountAmtCents else 0L,
                vatRatePct = it.vatRate,
                priceInclusive = it.priceInclusive,
            )
        },
        // The quote's order-level discount, because the BILL carries it: convert_quote_to_invoice
        // copies discount_kind/value onto the invoice and copies the lines undiscounted, and
        // save_draft leaves both alone when the payload does not mention them. Passing null here
        // (on the belief that the discount was baked into the lines) showed the counter a total
        // higher than the invoice it was about to raise — Rs 13,200 against a real Rs 11,880.
        orderKind = docDiscountKind(s), orderPct = basketPct(s).toDouble(), orderAmtInclCents = basketAmtCents(s),
    )

    /** Back out of the bill without issuing it. The quote's own draft invoice stays on the
     *  server — convert_quote_to_invoice is idempotent, so billing again returns the same
     *  one — and a second bill was never a document in the first place. */
    fun closeBill() = _s.update {
        it.copy(
            billOpen = false, billLinesOpen = false, billLines = emptyList(), billDocId = null, billDiscountReason = "", billCompanyDiscounts = emptyMap(),
            // The bill just closed is the document this was approved for — clear it rather
            // than risk it surviving onto a bill raised on a later visit under the same quote.
            billApprovedMaxCents = null, overrideTarget = if (it.overrideTarget == "bill") null else it.overrideTarget,
        )
    }

    /**
     * Put what they are taking on the bill, and leave it there.
     *
     * ONE bill per visit. The car is still in the workshop, the customer is still walking
     * around, and they will be back with something else — so the bill stays a draft and
     * keeps accumulating. Issuing it on every trip to the counter is how one customer
     * walked away owing three separate invoices for one afternoon.
     *
     * Nothing is collected and nothing is numbered. Checkout issues it when the money is
     * taken, exactly as it already does for a job's own bill.
     */
    fun saveTheBill() = writeTheBill(issue = false, takePayment = false)

    /** They are settling at the counter instead: number it and open the payment pad. */
    fun issueTheBill(takePayment: Boolean = true) = writeTheBill(issue = true, takePayment = takePayment)

    private fun writeTheBill(issue: Boolean, takePayment: Boolean) {
        val s = _s.value
        val id = s.billDocId ?: return
        val cid = s.customerId ?: return
        if (s.busy) return
        if (s.billLines.isEmpty()) { _s.update { it.copy(error = "Nothing on this bill") }; return }
        // Saving is a draft either way (see the class doc above) and may hold an over-limit
        // discount so the cashier can go and fetch approval; ISSUING is the fiscal gate, so
        // only that path is blocked here — same split as issue_document vs save_draft.
        if (issue) billDiscountBlockReason(s)?.let { reason -> _s.update { it.copy(error = reason) }; return }
        _s.update { it.copy(busy = true, error = null) }
        viewModelScope.launch {
            runCatching {
                val doc = buildJsonObject {
                    put("id", id)
                    put("doc_type", "invoice"); put("customer_id", cid)
                    if (s.vehicleId != null) put("vehicle_id", s.vehicleId) else put("vehicle_id", JsonNull)
                    // No `origin`: convert_quote_to_invoice already stamped where this bill
                    // came from, and save_draft overwrites the column when it is sent.
                    // discount_kind/value are deliberately NOT sent — the bill carries whatever
                    // convert_quote_to_invoice copied from the quote, and save_draft leaves them
                    // alone when the payload doesn't mention them (see lineTotals' own note).
                    // The reason IS sent: it is this document's own, for lines added here.
                    val reason = s.billDiscountReason.trim()
                    if (reason.isEmpty()) put("discount_reason", JsonNull) else put("discount_reason", reason)
                }
                val saved = api.saveDraft(doc, billLinesJson(s))
                // Keyed on the document, not the quote: a voided bill must be re-issuable, and a
                // key spent on the void one would refuse its replacement for ever.
                if (!issue) saved
                else {
                    // One invoice per company on a shop with several: the screen shows the visit's
                    // bill as one entry ("INV-12 + WS-3", their sum); the pad opens on the first.
                    val bills = api.issueBill(saved.id, "inv:${saved.id}", sessionId = till.current.value?.id)
                    val first = bills.first()
                    saved.copy(
                        id = first.id, status = first.status,
                        number = bills.mapNotNull { it.number }.joinToString(" + ").ifEmpty { null },
                        totalIncl = bills.sumOf { it.totalIncl },
                    )
                }
            }.onSuccess { doc ->
                _s.update {
                    it.copy(
                        busy = false, billOpen = false, billLinesOpen = false,
                        billLines = emptyList(), billDocId = null, billQuotedCount = 0, billCompanyDiscounts = emptyMap(),
                        billApprovedMaxCents = null, // this bill is done; nothing to carry forward
                        billed = it.billed || issue,
                        // Only an issued bill takes over the screen. A saved one says so where
                        // the operator was looking for it: on the quote, beside the totals.
                        createdInvoiceRef = if (issue) doc.number ?: "Invoice issued" else null,
                        bills = it.bills.filterNot { b -> b.id == doc.id } +
                            BillRef(
                                doc.id, doc.number, doc.status, rupeesToCents(doc.totalIncl),
                                extras = s.billLines.drop(s.billQuotedCount),
                            ),
                    )
                }
                if (issue && takePayment && _s.value.takesPayments) collectBus.request(doc.id, null)
                loadQuotes()
            }.onFailure { e -> _s.update { it.copy(busy = false, error = e.uiMessage()) } }
        }
    }

    /** The same payload a quote line sends. It used to be a second, thinner copy that
     *  hard-coded `description` to null and never sent `unit_label` — so a line written
     *  at the counter reached the invoice stripped of what it said it included. */
    private fun billLinesJson(s: QuoteState): JsonArray = buildJsonArray {
        s.billLines.forEachIndexed { i, l -> add(quoteLineJson(l, i)) }
    }

    // Also consumes depositPending: the auto-walk to Checkout reads it, and a flag
    // left true re-fires the walk on every return to the quotes tab — QUOTES became
    // unvisitable after any accept-with-deposit, bouncing straight back to Checkout.
    fun clearToast() = _s.update { it.copy(savedRef = null, createdJobId = null, createdInvoiceRef = null, sendDone = null, sendError = null, sendBusy = false, depositPending = false) }

    /** "Send to customer": the Worker renders the quotation PDF and delivers it by
     *  [channel] ("email" | "whatsapp").
     *
     *  A DRAFT can be sent — that is the point of a quotation. The customer has to
     *  read a price before they can agree to one, so the server issues the draft on
     *  the way out and hands back the number it was given. Sending does NOT accept
     *  it: the signature pad still does that.
     *
     *  An unsaved builder saves first, exactly as [create] does, so Send and Accept
     *  behave alike from a fresh quote. */
    fun sendToCustomer(channel: String, to: String, note: String = ""): Boolean {
        val s = _s.value
        if (to.isBlank() || s.sendBusy) return false
        if (sendLocked(s)) { _s.update { it.copy(sendError = SENDING_WAIT) }; return false }
        val cid = s.customerId ?: run { _s.update { it.copy(sendError = "No customer on this quote") }; return false }
        if (s.quoteId == null && !s.linesLoaded) { _s.update { it.copy(sendError = "Items still loading — wait a moment.") }; return false }
        if (s.quoteId == null && s.lines.isEmpty()) { _s.update { it.copy(sendError = "Add a line before sending.") }; return false }
        // Sending issues the draft on the way out (same gate as Accept) — see discountBlockReason.
        discountBlockReason(s)?.let { reason -> _s.update { it.copy(sendError = reason) }; return false }
        // The send runs in the background (core/data/SendTray): the window closes at once and a
        // card at the top says how it went — the PDF alone takes ~8 s to build (2026-12-02).
        // This screen still applies the result while it is open (a send numbers a draft).
        val group = (s.checkoutGroupId?.let { g -> s.quotes.count { it.checkoutGroupId == g } } ?: 0) > 1
        val parts = companyParts(s).size.takeIf { it > 1 && (s.status == "draft" || s.amending) }
            ?: s.checkoutGroupId?.let { g -> s.quotes.count { it.checkoutGroupId == g } }?.takeIf { it > 1 } ?: 1
        val via = if (channel == "email") "by email" else "on WhatsApp"
        var savedId: String? = null
        val lock = s.quoteId ?: "new:$cid"
        val firstTry: suspend () -> QuoteSend = firstTry@{
            // Sent from elsewhere (or by an earlier send whose delivery failed): re-saving the
            // screen would write it over the issued quote. Reload instead (StaleDraft.kt) — only
            // while it is still the quote on screen.
            staleDraftRow(s)?.let { row ->
                if (_s.value.quoteId == s.quoteId) stopOnStale(row)
                return@firstTry QuoteSend(null, mu.carfection.pos.core.network.SendOutcome(staleDraftMessage(row.number)))
            }
            val saved = runCatching {
                if (s.status == "draft" || s.amending) api.saveQuoteDraft(s.quoteId, cid, s.vehicleId, linesJson(s), docDiscountKind(s), docDiscountValue(s), s.discountReason, intakeJson(s)).id
                else s.quoteId ?: error("This quote hasn't been saved yet")
            }.getOrElse { e -> return@firstTry QuoteSend(null, mu.carfection.pos.core.network.SendOutcome(e.uiMessage())) }
            savedId = saved
            // Learn the id the MOMENT it exists, so the guard below can stay strict. Without
            // this, a send started from an unsaved builder and answered after the operator
            // moved on would match a state whose quoteId is null — stamping this quote's id,
            // number and "Sent ✓" onto whatever quote is on screen, and pointing the next
            // Save or Accept at the wrong document.
            _s.update {
                val st = if (it.sendingQuote == lock) it.copy(sendingQuote = saved) else it
                if (st.quoteId == null && st.customerId == cid) st.copy(quoteId = saved) else st
            }
            // A quote already issued one per company resends the whole visit — the customer
            // always gets every company's quote together, as the back office's "Resend both" does.
            val out = runCatching { sendApi.send(saved, channel, to.trim(), note.trim().take(300), session.deviceId(), group) }
                .getOrElse { mu.carfection.pos.core.network.SendOutcome(it.message ?: "Network error") }
            QuoteSend(saved, out)
        }
        val pending = tray.start(
            // A new quote has no id yet: never let two new quotes to one address pass for one send.
            key = "quote:${s.quoteId ?: "new:$cid:${System.nanoTime()}"}:$channel:${to.trim()}",
            sending = (if (parts > 1) "Sending $parts quotations" else "Sending ${s.ref?.takeIf { s.status != "draft" } ?: "the quotation"}") + " $via to ${to.trim()}…",
            sent = { r -> if (r.out.issuedParts > 1 || group) "${maxOf(r.out.issuedParts, parts)} quotations sent $via ✓" else (r.out.issuedNumber ?: s.ref?.takeIf { s.status != "draft" } ?: "Quotation") + " sent $via ✓" },
            // Not saved: Retry would write the lines as they were at the tap over any edit since.
            error = { r -> r.out.error?.let { e -> if (r.saved == null) "$e — send it again from the quote." else e } },
            retryable = { r -> r.saved != null },
            // Once saved (and numbered), Retry resends every company's quote, never a second save.
            retryBlock = {
                val id = savedId ?: return@start QuoteSend(null, mu.carfection.pos.core.network.SendOutcome("Send it again from the quote."))
                QuoteSend(id, runCatching { sendApi.send(id, channel, to.trim(), note.trim().take(300), session.deviceId(), true) }
                    .getOrElse { mu.carfection.pos.core.network.SendOutcome(it.message ?: "Network error") })
            },
            block = firstTry,
        )
        _s.update { it.copy(sendBusy = true, sendError = null, sendDone = null, sendingQuote = lock) }
        viewModelScope.launch {
            val r = runCatching { pending.await() }.getOrNull()
            // Unlock whatever this send locked, whichever quote is on screen now.
            _s.update { if (it.sendingQuote == lock || (r?.saved != null && it.sendingQuote == r.saved)) it.copy(sendingQuote = null) else it }
            if (r?.saved == null) { _s.update { it.copy(sendBusy = false, sendError = r?.out?.error) }; return@launch }
            val saved = r.saved
            val out = r.out
            _s.update { cur ->
                // A late result must not stamp a DIFFERENT quote's dialog (the
                // operator may have dismissed and accepted another quote meanwhile).
                if (cur.quoteId != saved) cur
                // Issued on the way out, then the delivery failed: the quote is no longer a
                // draft, whatever else went wrong. Keeping the DRAFT chip is what let Accept
                // re-save the cart over it and ask for a second split (see StaleDraft.kt).
                else if (out.error != null && out.issuedStatus != null) cur.copy(
                    sendBusy = false, sendError = out.error,
                    status = out.issuedStatus,
                    ref = out.issuedNumber ?: cur.ref,
                    checkoutGroupId = if (out.issuedParts > 1) saved else cur.checkoutGroupId,
                )
                else if (out.error == null) cur.copy(
                    sendBusy = false,
                    sendDone = when {
                        out.issuedParts > 1 || group -> "${if (out.issuedParts > 1) out.issuedParts else (s.quotes.count { it.checkoutGroupId == s.checkoutGroupId })} quotes sent ${if (channel == "email") "by email" else "on WhatsApp"} ✓"
                        channel == "email" -> "Sent by email ✓"
                        else -> "Sent on WhatsApp ✓"
                    },
                    // The send issued it: drop the DRAFT chip and show the number, or the
                    // builder stays editable over a quote the server has already frozen.
                    status = out.issuedStatus ?: cur.status,
                    ref = out.issuedNumber ?: cur.ref,
                    // Issued one per company: the draft's id IS the visit's group (issue_checkout),
                    // so Accept/Bill stand down and a resend goes to every company's quote.
                    checkoutGroupId = if (out.issuedParts > 1) saved else cur.checkoutGroupId,
                    // remember what worked so re-opening prefills the corrected value
                    customerEmail = if (channel == "email") to.trim() else cur.customerEmail,
                    customerPhone = if (channel == "whatsapp") to.trim() else cur.customerPhone,
                ) else cur.copy(sendBusy = false, sendError = out.error)
            }
            if (out.error == null && out.issuedNumber != null && out.issuedParts <= 1) loadQuotes()
            // Split one per company, or failed with no word on whether it was issued (a lost
            // reply): the screen may no longer match the server — read the quote back as it
            // now stands, keeping what the send said.
            else if (s.status == "draft" && !s.amending && (out.issuedParts > 1 || out.error != null)) {
                val row = serverQuote(saved)
                // Same late-reply rule: only while this quote is still the one on screen (back()
                // keeps quoteId, so the mode matters too — never pull the list back into a builder).
                if (row != null && row.status != "draft" && _s.value.quoteId == saved && _s.value.mode == QuoteMode.BUILDER) reopenFromServer(row) { st ->
                    st.copy(sendError = out.error, sendDone = if (out.error == null) sendDoneText(out, channel) else null)
                } else if (out.issuedNumber != null) loadQuotes()
            }
        }
        return true
    }

    private data class QuoteSend(val saved: String?, val out: mu.carfection.pos.core.network.SendOutcome)

    private fun sendDoneText(out: mu.carfection.pos.core.network.SendOutcome, channel: String): String = when {
        out.issuedParts > 1 -> "${out.issuedParts} quotes sent ${if (channel == "email") "by email" else "on WhatsApp"} ✓"
        channel == "email" -> "Sent by email ✓"
        else -> "Sent on WhatsApp ✓"
    }

    /** The server's copy of this quote, or null when it has none / cannot be read (see [draftCheck]). */
    private suspend fun serverQuote(id: String?): QuoteRowDto? =
        id?.let { qid -> runCatching { api.fetchQuotes().firstOrNull { it.id == qid } }.getOrNull() }

    /** The screen's DRAFT that the server has since issued, or null when the screen can be trusted. */
    private suspend fun staleDraftRow(s: QuoteState): QuoteRowDto? {
        if (s.status != "draft" || s.amending || s.quoteId == null) return null
        val row = serverQuote(s.quoteId) ?: return null
        return row.takeIf { draftCheck(s.status, s.amending, it.status) == DraftCheck.STALE }
    }

    /** Reload [row] into the builder exactly as the server holds it (status, number, lines), then [after]. */
    private fun reopenFromServer(row: QuoteRowDto, after: (QuoteState) -> QuoteState = { it }) {
        openQuote(row)
        _s.update(after)
        loadQuotes()
    }

    /**
     * Accept just split the visit one quote per company and signed it. The screen still holds
     * EVERY company's lines, now under the first company's quote alone — so Revise → save wrote
     * the other company's lines onto that quote too, and the visit's bill charged them twice
     * (TTQ-00012 took TSQ-00014's alignment: Rs 6,085 for Rs 5,285 of work, reproduced on the
     * TEST tyre sandbox, rolled back). And with no group id on screen, a resend went out as the
     * first company's quote only. Reload it as the server holds it — its own lines, the visit's
     * group, the quote list — keeping what the accept itself said. Sending already does this.
     */
    private fun reopenAfterSplit(quoteId: String) = viewModelScope.launch {
        val row = serverQuote(quoteId) ?: serverQuote(quoteId)
        val now = _s.value
        if (now.quoteId != quoteId || now.mode != QuoteMode.BUILDER) return@launch
        if (row == null) {
            // Unreadable for now: at least fence the visit, and say how to get the true lines.
            _s.update { it.copy(checkoutGroupId = quoteId, error = "Signed. Reopen this quote from the list before changing it.") }
            loadQuotes()
            return@launch
        }
        reopenFromServer(row) { st ->
            st.copy(
                createdJobId = now.createdJobId, jobId = now.jobId ?: st.jobId,
                depositPending = now.depositPending, createdInvoiceRef = now.createdInvoiceRef,
                signed = now.signed || st.signed,
            )
        }
    }

    /** Stop an action on a stale draft: nothing is saved, the quote is reloaded, the operator is told. */
    private fun stopOnStale(row: QuoteRowDto) = reopenFromServer(row) {
        val msg = staleDraftMessage(row.number)
        it.copy(busy = false, error = msg, sendBusy = false, sendError = if (it.sendOpen) msg else null)
    }
}
