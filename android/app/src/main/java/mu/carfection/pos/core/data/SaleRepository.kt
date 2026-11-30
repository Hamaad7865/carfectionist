package mu.carfection.pos.core.data

import kotlinx.serialization.json.add
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import mu.carfection.pos.core.database.ProductEntity
import mu.carfection.pos.core.money.AllowanceLineInput
import mu.carfection.pos.core.money.DiscountPolicy
import mu.carfection.pos.core.money.DocLineIn
import mu.carfection.pos.core.money.LineInput
import mu.carfection.pos.core.money.centsToRupees
import mu.carfection.pos.core.money.CARWASH_MAX_PCT
import mu.carfection.pos.core.money.DEFAULT_POLICIES
import mu.carfection.pos.core.money.PolicyDefaults
import mu.carfection.pos.core.money.computeTotals
import mu.carfection.pos.core.money.grossCents
import mu.carfection.pos.core.money.lineAllowanceCents
import mu.carfection.pos.core.money.lineExclCents
import mu.carfection.pos.core.money.netFromGrossCents
import mu.carfection.pos.core.money.netWithinGross
import mu.carfection.pos.core.money.parseMoneyToCents
import mu.carfection.pos.core.money.pctOfCents
import mu.carfection.pos.core.money.policyOf
import mu.carfection.pos.core.money.rupeesToCents
import mu.carfection.pos.core.network.NewCustomerDto
import mu.carfection.pos.core.network.PosApi
import java.util.UUID
import javax.inject.Inject
import javax.inject.Singleton
import kotlin.coroutines.cancellation.CancellationException

enum class DiscountMode { PCT, AMT }

/**
 * The customer an unnamed counter sale is billed to. One spelling, shared: the offline
 * path resolves it against the cached customer list, and a mismatch there would mint a
 * duplicate "Walk-in" customer on every outage instead of reusing the real one.
 */
const val WALK_IN_CUSTOMER = "Walk-in customer"

data class CartLine(
    val product: ProductEntity,
    val qty: Double,
    val discountMode: DiscountMode = DiscountMode.PCT,
    val discountPct: Int = 0, // PCT mode
    val discountAmtText: String = "", // AMT mode — raw input, parsed to cents
    val expanded: Boolean = false, // UI: line row opened for qty/discount editing
    val oversellOk: Boolean = false, // cashier confirmed selling past available stock (asked once per sale)
    // The owner's live discount rules, stamped when the line is added and re-stamped on a
    // settings sync (CounterViewModel). Defaulted to the constants so a copy() that forgets
    // them, or a test that omits them, clamps exactly as the shop did before the cap became
    // editable — the same fallback the DB and the web use.
    val carwashPct: Double = CARWASH_MAX_PCT.toDouble(),
    val policyDefaults: PolicyDefaults = DEFAULT_POLICIES,
    /** True: sellingPriceCents IS the VAT-inclusive figure exactly as typed, and the ledger
     *  extracts the VAT (price_includes_vat, 20260812000020) — a typed 1000 stays 1000.00.
     *  Set on ad-hoc lines when the shop quotes gross; catalogue lines stay net. */
    val priceInclusive: Boolean = false,
) {
    /** Ad-hoc (typed) lines carry a synthetic local id — they save with product_id = null. */
    val isAdhoc: Boolean get() = product.id.startsWith(ADHOC_PREFIX)

    /** The line before its own discount, in the ledger's net cents. */
    val lineExclCents: Long get() =
        if (priceInclusive) netFromGrossCents(lineExclCents(qty, product.sellingPriceCents), product.vatRatePct)
        else lineExclCents(qty, product.sellingPriceCents)

    /** The same line at the shelf price the cashier and the customer see. On a flagged
     *  line the stored unit IS that price — shown as typed, never re-derived. */
    val lineGrossCents: Long get() =
        if (priceInclusive) lineExclCents(qty, product.sellingPriceCents)
        else grossCents(lineExclCents, product.vatRatePct)

    /**
     * 'none' | 'carwash' | 'free' — the most this line may be discounted, from the product's
     * own discount_policy (an ad-hoc line's synthetic product carries kind="adhoc", which
     * — like a real service — is neither 'product' nor 'consumable', so [policyOf] withholds
     * a discount the same way it would for a service with no stated kind at all).
     */
    val discountPolicy: DiscountPolicy
        get() = policyOf(product.discountPolicy, product.kind, policyDefaults)

    /**
     * Rs discount in cents as TYPED — i.e. VAT-inclusive, what comes off the bill, matching the
     * basket discount and the web's order discount. Clamped to the line's gross, so a line can
     * never go negative — and, on a carwash line, to [lineAllowanceCents], so a typed figure can
     * never ask for more than the owner's 5% rule permits.
     */
    val discountAmtCents: Long
        get() {
            val typed = (parseMoneyToCents(discountAmtText) ?: 0L).coerceIn(0L, lineGrossCents)
            if (discountPolicy != "carwash") return typed
            val cap = lineAllowanceCents(AllowanceLineInput(qty, product.sellingPriceCents, product.vatRatePct, discountPolicy, priceInclusive = priceInclusive), carwashPct)
            return typed.coerceAtMost(cap)
        }

    /** This line as one document row: [DocLineIn] is the DB's own line-discount arithmetic. */
    val docLine: DocLineIn
        get() = DocLineIn(
            qty = qty,
            unitCents = product.sellingPriceCents,
            discountKind = if (discountMode == DiscountMode.AMT) "amount" else "percent",
            discountPct = discountPct.toDouble(),
            discountAmtInclCents = if (discountMode == DiscountMode.AMT) discountAmtCents else 0L,
            vatRatePct = product.vatRatePct,
            priceInclusive = priceInclusive,
        )

    /** This line as the allowance module wants it — the same fields [docLine] assembles. */
    val allowanceInput: AllowanceLineInput
        get() = AllowanceLineInput(
            qty = qty,
            unitCents = product.sellingPriceCents,
            vatRatePct = product.vatRatePct,
            policy = discountPolicy,
            discountKind = if (discountMode == DiscountMode.AMT) "amount" else "percent",
            discountPct = discountPct.toDouble(),
            discountAmountCents = if (discountMode == DiscountMode.AMT) discountAmtCents else 0L,
            priceInclusive = priceInclusive,
        )

    companion object { const val ADHOC_PREFIX = "adhoc:" }
}

/**
 * One row of the document as it will be saved — shared by totals, receipt, and the draft JSON.
 * Every price here is POSITIVE: see [expandSaleLines].
 */
data class SaleLineSpec(
    val productId: String?,
    val title: String,
    val qty: Double,
    val unitCents: Long,
    val discountPct: Double,
    val vatRatePct: Double,
    val discountKind: String = "percent",
    val discountAmountInclCents: Long = 0, // VAT-INCLUSIVE, exactly as the cashier typed it
    /** price_includes_vat: the unit IS the typed gross; the DB extracts the VAT. */
    val priceInclusive: Boolean = false,
    /** A typed line's company, as the cashier picked it. Null on catalogue lines. */
    val legalEntityId: String? = null,
)

/**
 * The cart as one saveable draft: the rows, plus the basket discount carried on the DOCUMENT.
 * [orderDiscountValue] is a percentage for "percent" and RUPEES for "amount".
 *
 * [discountReason] rides along so an offline capture can replay it: app.assert_discount_allowed
 * re-checks the reason at issue time exactly as it did when the cashier typed it, and a sale
 * captured with a reason on file must not lose it just because the network was down.
 */
data class SaleDraft(
    val specs: List<SaleLineSpec>,
    val orderDiscountKind: String?,
    val orderDiscountValue: Double,
    val discountReason: String? = null,
    /** A shop with several companies: each company's own bill discount, sent to issue_checkout.
     *  The document then carries NO whole-sale discount (one cannot cover two companies). */
    val companyDiscounts: List<CompanyDiscountSpec> = emptyList(),
)

/** One company's bill discount for issue_checkout. [value] is a percentage for "percent" and
 *  RUPEES for "amount" — the same units as the document's own discount_value. */
data class CompanyDiscountSpec(
    val legalEntityId: String,
    val kind: String,
    val value: Double,
    val reason: String?,
)

/**
 * Expand the cart into the draft the invoice will carry.
 *
 * Discounts ride the DB's OWN columns — document_lines.discount_kind/discount_amount for a line,
 * documents.discount_kind/discount_value for the basket — never synthesised negative rows. The
 * previous scheme emitted a negative "Discount" line on the claim that "unit_price has no lower
 * bound"; that stopped being true on 2026-07-15, when 20260715000010_audit_fixes.sql added
 * document_lines_unit_price_nonneg CHECK (unit_price >= 0). Since then the DB has REJECTED every
 * discounted sale the counter tried to save, and no negative row has ever reached the table.
 *
 * Riding the real columns also ends the arithmetic drift: app.discounted_vat_groups is now the one
 * authority for what a discount takes off, so the tablet, the web counter and the quote builder
 * agree to the cent instead of each apportioning its own way.
 */
fun expandSaleLines(
    cart: List<CartLine>,
    basketMode: DiscountMode = DiscountMode.PCT,
    basketPct: Int = 0,
    basketAmtCents: Long = 0,
    discountReason: String? = null,
    companyDiscounts: List<CompanyDiscountSpec> = emptyList(),
): SaleDraft {
    // Per-company discounts replace the whole-sale one; never both (the server refuses both).
    require(companyDiscounts.isEmpty() || (basketPct == 0 && basketAmtCents == 0L)) {
        "Give each company's bill its own discount — a bill discount can't cover two companies."
    }
    val specs = cart.map { l ->
        SaleLineSpec(
            productId = if (l.isAdhoc) null else l.product.id,
            title = l.product.name,
            qty = l.qty,
            unitCents = l.product.sellingPriceCents,
            discountPct = if (l.discountMode == DiscountMode.PCT) l.discountPct.toDouble() else 0.0,
            vatRatePct = l.product.vatRatePct,
            discountKind = if (l.discountMode == DiscountMode.AMT) "amount" else "percent",
            // The typed figure goes over as-is: the DB divides it by (1 + rate/100) itself and
            // clamps the line at zero, so there is no client-side conversion left to round wrong.
            discountAmountInclCents = if (l.discountMode == DiscountMode.AMT) l.discountAmtCents else 0L,
            priceInclusive = l.priceInclusive,
            legalEntityId = if (l.isAdhoc) l.product.legalEntityId else null,
        )
    }
    // The basket discount is a DOCUMENT-level figure. The DB clamps it to the bill (least(v, gross)),
    // so "make it free" lands exactly on zero without a client clamp of its own.
    val kind = when {
        basketMode == DiscountMode.PCT && basketPct > 0 -> "percent"
        basketMode == DiscountMode.AMT && basketAmtCents > 0 -> "amount"
        else -> null
    }
    val value = when (kind) {
        "percent" -> basketPct.coerceIn(0, 100).toDouble()
        "amount" -> centsToRupees(basketAmtCents)
        else -> 0.0
    }
    return SaleDraft(specs, kind, value, discountReason?.trim()?.takeUnless { it.isEmpty() }, companyDiscounts)
}

enum class PayMethod(val rpcValue: String?, val label: String) {
    CASH("cash", "Cash"),
    CARD("card", "Card"),
    JUICE("juice", "Juice"),
    BANK("bank_transfer", "Bank"),
    // Like card/Juice/bank a cheque is a non-cash tender taken on an open till, but its
    // reference (the cheque number) is OPTIONAL — a blank one is sent as NULL, not "POS"
    // (record_payment learned that exception in 20260827000020).
    CHEQUE("cheque", "Cheque"),
    // A tender, not a discount (rule 4, 2026-08-10): the ledger row app.spend_points writes
    // IS the reference, so — like cash — it carries no external one. Offered only when the
    // bill names a customer; see CounterUiState.hasNamedCustomer.
    POINTS("points", "Points"),
    CREDIT(null, "Credit"), // on-account: issue only, balance = receivable
}

/**
 * Cash and points carry no external reference: cash because there is nothing to cite, points
 * because the ledger row IS the reference (record_payment's own points branch, 20260811000040).
 * Card, Juice and a bank transfer cite something outside the till and need one.
 */
private fun PayMethod.carriesNoExternalRef() = this == PayMethod.CASH || this == PayMethod.POINTS

/**
 * The external_ref to send for a payment: nothing for cash/points; the typed reference when
 * there is one; otherwise "POS" for card/Juice/bank (they must cite something) but NULL for a
 * cheque, whose number is optional.
 */
private fun PayMethod.externalRefToSend(typed: String?): String? = when {
    carriesNoExternalRef() -> null
    else -> typed?.trim().takeUnless { it.isNullOrEmpty() } ?: if (this == PayMethod.CHEQUE) null else "POS"
}

data class SaleResult(
    val invoiceId: String,
    val number: String?,
    val totalCents: Long,
    val changeCents: Long,
    val onAccount: Boolean,
    // Set only when this result is a COLLECT on an existing invoice (a deposit / part or
    // full payment). Lets the done panel reverse just this payment instead of credit-noting
    // the whole live invoice (audit #6). Null for a walk-in sale.
    val paymentId: String? = null,
    // A COLLECT's undo must never void the job's fiscal invoice — an on-account collect
    // walks the HANDOVER back (undo_on_account) and a paid collect reverses the payment.
    val fromCollect: Boolean = false,
    // Who owes the money — the BILL's customer on a collect. The walk-in cart's customer
    // text is unrelated state and used to mislabel the done panel ("owed by Walk-in").
    val debtor: String? = null,
    // A SPLIT records several payments — their ids, so the done panel's undo reverses each
    // one (a collect) rather than trying to reverse a single fake "split" id.
    val paymentIds: List<String> = emptyList(),
    // Set when the sale was rung with NO network: the device reference the customer's slip
    // carries until the sale reaches the server and is given a real number. While this is
    // set there is nothing on the server to void, reverse or credit-note — the sale exists
    // only on this tablet.
    val offlineRef: String? = null,
    // A two-company sale (tyre centre): one invoice per company, in company order, paid by one
    // payment across them. Empty on a one-company SHOP (Carfectionist) - [invoiceId]/[number]
    // are the whole story there, exactly as before. On a shop with several companies it holds
    // every bill, even a lone one (a services-only cart is one bill of the non-VAT company), so
    // the slip knows who issued it; the money paths only branch on size > 1. [invoiceId]/[number]
    // are the FIRST bill's and [totalCents] is the sale's total, every bill together.
    val bills: List<SaleBill> = emptyList(),
)

/** One company's invoice of a sale. */
/** Why points are refused on a several-company sale (record_checkout_payment refuses them across bills). */
const val POINTS_ACROSS_COMPANIES = "Points can't pay a sale here — this shop bills each company separately. Choose another method."

data class SaleBill(
    val id: String,
    val number: String?,
    val totalCents: Long,
    val legalEntityId: String?,
)

/**
 * One line of a SPLIT payment — a single method applied for a specific amount against the
 * bill (e.g. Rs 500 Juice + Rs 500 Cash on a Rs 1,000 invoice). Each tender becomes one
 * record_payment call; the last one closes the invoice and, if it carries a job, delivers it.
 */
data class Tender(
    val method: PayMethod,
    val amountCents: Long,           // applied to the invoice
    val tenderedCents: Long? = null, // cash only; >= amount, change = tendered - amount
    val ref: String? = null,         // card / juice / bank reference
)

/**
 * A settle that already reached `issue_document`. The RPC may have committed before the call
 * failed — a lost response is indistinguishable from a lost request — so an invoice may exist
 * under this sale's idempotency key.
 *
 * Re-sending the IDENTICAL request is safe: the server replays it. Sending a DIFFERENT basket
 * under the same key is not — `issue_document` and `record_payment` both replay purely on
 * (tenant_id, key) and ignore their other arguments, so the customer would settle against the
 * stale document. The caller must freeze the basket until this resolves.
 */
sealed class SettleUncertain(cause: Throwable) : Exception(cause.message, cause)

/** `issue_document` failed. Whether the invoice exists is unknown. */
class SaleIssueUncertain(cause: Throwable) : SettleUncertain(cause)

/**
 * Rejections that are DEFINITIVE: the server refused before anything costing money
 * committed. These must surface as plain errors — freezing the basket behind a false
 * "couldn't confirm the sale reached the server" left the cashier retrying a request
 * the server would deterministically refuse forever.
 */
private val DETERMINISTIC_ISSUE_REJECTIONS = listOf(
    "the day is closed",                    // app.assert_day_open
    "closed — reopen it",                   // day gate, dated variant
    "still on the day of",                  // app.assert_till_day_current — till left open since yesterday
    "unknown or closed cash session",       // the till went stale mid-sale
    "must be taken on an open till",        // till gate
    "no stock location",
    "cannot issue a document with no lines",
    "an invoice requires a customer",
    "insufficient privileges",
    // app.assert_discount_allowed (20260810000040/50) — the tablet's own discount clamp is
    // meant to stop these before a sale is ever queued (see Allowance.kt and the discount
    // guards in QuoteScreen/CounterScreen), so reaching the server at all here means the
    // policy changed, or a price drifted, between the till and this replay. Either way,
    // retrying identically will never succeed — the cashier has to ring it again.
    "discount exceeds allowance",
    "a reason is required for a carwash discount",
    // record_payment on a document that is not open for payment (draft, already paid,
    // cancelled). Nothing was taken, and no retry can change the document's status — so
    // it must NOT be dressed up as "the invoice was issued but the payment didn't
    // confirm", which froze the basket around a request the server refuses forever.
    "not open for payment",
    // Catalogue / till references baked into an offline capture that the server no
    // longer recognises. Retrying identically can never succeed — the sale needs a
    // person (re-ring on live data), and must NOT wedge the queue behind it.
    "unknown product on a line",
    "unknown stock location",
    "no stock location",
    // Tender arithmetic the server refused before committing anything.
    "payment amount must be positive",
    "amount must be positive",
    "tendered is less than amount",
    // Points are online-only; a replay carrying them (or a programme switched off /
    // emptied since capture) is refused before anything is taken.
    "a points payment needs a customer",
    "points have no value",
    "not enough points",
    "points are switched off",
    "spend_points still spends for an unreachable customer",
    "an on-account collect needs a customer",
    // Two-company checkout (20261123000010): refused before any number is drawn or money taken.
    "a bill discount cannot cover two companies",
    "sold by another company",
    "comes to Rs 0.00",
    "a discount names a company with nothing on this sale",
    "this sale was split before",
    "points pay one bill at a time",
    "one payment can only settle one customer's bills",
    // A bill two companies sell is issued per company (PosApi.issueDocument rewords the
    // database's "sold by another company"): refused before anything is numbered.
    "is issued per company",
)

internal fun isDeterministicRejection(e: Throwable): Boolean {
    val m = e.message ?: return false
    return DETERMINISTIC_ISSUE_REJECTIONS.any { m.contains(it, ignoreCase = true) }
}

/** The invoice was issued; `record_payment` failed. Retrying settles [invoiceId], idempotently. */
class SalePaymentUncertain(
    val invoiceId: String,
    val number: String?,
    cause: Throwable,
) : SettleUncertain(cause)

/**
 * The counter-sale write path: draft → issue → payment, all through the shared
 * idempotent RPCs. `saleKey` is minted once per sale and reused on retries, so
 * a flaky tap/network can never double-issue or double-charge (server replays
 * return the canonical stored result).
 *
 * That replay guarantee holds only while the request stays identical. Once a settle reaches
 * `issue_document` this throws [SettleUncertain] rather than a bare exception, so the caller
 * knows the basket is now pinned to whatever the server may hold under `saleKey`.
 */
@Singleton
class SaleRepository @Inject constructor(
    private val api: PosApi,
    private val catalog: CatalogRepository,
) {
    /** Draft id → the company its last save left on it (see TillBills.companyIdOf). Memory only:
     *  it matters for a retry of the sale on screen, under the same key. */
    private val draftCompanies = java.util.concurrent.ConcurrentHashMap<String, String>()

    /** The company the last save of this sale's draft left on it, or null (never saved / the main). */
    fun draftCompanyOf(saleKey: String): String? = draftCompanies[draftIdFor(saleKey)]

    companion object {
        /**
         * The deterministic draft/invoice id a counter sale will be issued under, derived
         * from its [saleKey] — the SAME formula [issueWalkInInvoice] uses, factored out so
         * an "Ask the owner" override taken out before the draft is ever saved still names
         * the exact document issue_document will later produce. No I/O, pure function of
         * the key, safe to call from a ViewModel with no repository instance at hand.
         */
        fun draftIdFor(saleKey: String): String =
            UUID.nameUUIDFromBytes("carfection:draft:$saleKey".toByteArray()).toString()
    }

    suspend fun completeSale(
        cart: List<CartLine>,
        method: PayMethod,
        tenderCents: Long?, // cash only
        externalRef: String?, // card/juice/bank
        customerId: String?, // required for CREDIT; optional otherwise
        walkInName: String?, // used when no customerId
        cashSessionId: String?, // open till (cash)
        saleKey: String,
        basketMode: DiscountMode = DiscountMode.PCT,
        basketPct: Int = 0,
        basketAmtCents: Long = 0,
        comment: String? = null, // internal note; stored on the invoice, never on the receipt
        // Why — required once the discount reaches into a carwash allowance. See Allowance.kt;
        // the tablet clamps and blocks Record payment before this is ever missing, but it still
        // has to travel to save_draft as discount_reason so issue_document's own check agrees.
        discountReason: String? = null,
        // The retry path: a previous attempt already ISSUED this sale's invoice (the
        // pendingSettle held its id). Skip draft+issue — re-issuing was impossible anyway
        // (each retry minted a new draft, and the idempotency guard rightly refused it,
        // trapping the cashier in a frozen basket) — and settle THAT invoice directly.
        knownInvoiceId: String? = null,
        // A shop with several companies: each company's own bill discount.
        companyDiscounts: List<CompanyDiscountSpec> = emptyList(),
    ): SaleResult {
        // A two-company sale's retry re-runs the whole road instead: the draft save refuses
        // ("cannot edit an issued document"), issue_checkout replays every bill under
        // "$saleKey:issue" and the group payment replays under "$saleKey:pay". Settling only
        // [knownInvoiceId] would leave the other company's bill unpaid.
        if (knownInvoiceId != null && !severalCompaniesOnRetry(knownInvoiceId)) {
            return settleIssued(knownInvoiceId, method, tenderCents, externalRef, cashSessionId, saleKey)
        }
        if (method == PayMethod.CREDIT) requireNotNull(customerId) { "Pick a customer for a credit sale." }
        if (method == PayMethod.POINTS && knownInvoiceId == null) refusePointsAcrossCompanies()

        val issued = issueWalkInInvoice(
            expandSaleLines(cart, basketMode, basketPct, basketAmtCents, discountReason, companyDiscounts),
            customerId, null, walkInName, cashSessionId, saleKey, comment,
        )
        val totalCents = issued.totalCents

        // Payment (skipped for on-account credit).
        if (method == PayMethod.CREDIT) {
            return SaleResult(issued.id, issued.number, totalCents, 0, onAccount = true, bills = issued.bills)
        }
        val tendered = if (method == PayMethod.CASH) (tenderCents ?: totalCents) else null
        if (issued.bills.size > 1) {
            // ONE payment across every company's bill, in one transaction; each bill gets what
            // it owes (the whole sale is paid, so the allocation has no choice to make).
            val group = try {
                api.recordCheckoutPayment(
                    invoiceIds = issued.bills.map { it.id },
                    method = requireNotNull(method.rpcValue),
                    amountRupees = centsToRupees(totalCents),
                    tenderedRupees = tendered?.let { centsToRupees(it) },
                    externalRef = method.externalRefToSend(externalRef),
                    cashSessionId = cashSessionId,
                    allocation = "proportional",
                    idempotencyKey = "$saleKey:pay",
                )
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                // Both bills are issued by now, whatever the refusal says: the basket must stay
                // frozen behind them (a live basket would re-charge the OLD bills on its next try).
                throw SalePaymentUncertain(issued.id, issued.number, e)
            }
            val change = if (method == PayMethod.CASH && tendered != null) (tendered - totalCents).coerceAtLeast(0) else 0
            return SaleResult(issued.id, issued.number, totalCents, change, onAccount = false, paymentIds = group.paymentIds, bills = issued.bills)
        }
        try {
            api.recordPayment(
                invoiceId = issued.id,
                method = requireNotNull(method.rpcValue),
                amountRupees = centsToRupees(totalCents),
                tenderedRupees = tendered?.let { centsToRupees(it) },
                externalRef = method.externalRefToSend(externalRef),
                cashSessionId = cashSessionId,
                idempotencyKey = "$saleKey:pay",
            )
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            throw SalePaymentUncertain(issued.id, issued.number, e)
        }
        val change = if (method == PayMethod.CASH && tendered != null) (tendered - totalCents).coerceAtLeast(0) else 0
        return SaleResult(issued.id, issued.number, totalCents, change, onAccount = false)
    }

    /** id/number/total of a freshly-issued (or retry-fetched) walk-in invoice. On a two-company
     *  sale [bills] holds every company's invoice and [id]/[number] are the first's, [totalCents]
     *  their sum; on a one-company sale [bills] is empty. */
    private data class IssuedInvoice(
        val id: String,
        val number: String?,
        val totalCents: Long,
        val bills: List<SaleBill> = emptyList(),
    )

    /** More than one issuing company: the sale is issued per company (issue_checkout). Asked of
     *  the server each time, as the web does - a lookup that fails is an ordinary, retryable
     *  error raised before anything costing money. */
    private suspend fun severalCompanies(): Boolean = api.fetchActiveCompanies().size > 1

    /** The same question on a RETRY, where an invoice is already issued: a failed lookup must
     *  keep the basket frozen behind that invoice, exactly like a failed payment. */
    private suspend fun severalCompaniesOnRetry(knownInvoiceId: String): Boolean = try {
        severalCompanies()
    } catch (e: CancellationException) {
        throw e
    } catch (e: Exception) {
        throw SalePaymentUncertain(knownInvoiceId, null, e)
    }

    /** Points pay one bill at a time (record_checkout_payment refuses them across bills), so on a
     *  shop with several companies they are refused HERE, before any bill is issued — refused
     *  after, they would leave the sale's bills standing unpaid. */
    private suspend fun refusePointsAcrossCompanies() {
        if (severalCompanies()) {
            throw IllegalStateException(POINTS_ACROSS_COMPANIES)
        }
    }

    /**
     * A customer the cashier typed while the tablet was offline, so the cache could not be
     * asked and the server could not be told. The id is minted on the tablet: inserting it
     * at replay is replay-safe, because a second attempt collides with the row the first
     * one wrote (primary key) rather than creating a twin.
     */
    data class NewOfflineCustomer(val id: String, val name: String)

    /**
     * Draft → issue a walk-in invoice from an already-expanded draft (no payment yet).
     * Extracted so single, split and OFFLINE-REPLAY settle paths share ONE issue path —
     * same deterministic draft id, same issue idempotency, same "cannot edit an issued
     * document" replay. The server total is authoritative (its rounding wins).
     *
     * It takes the [SaleDraft] rather than the cart because a replayed sale no longer has
     * a cart: it has the prices the customer actually paid, frozen when they paid them.
     */
    private suspend fun issueWalkInInvoice(
        draft: SaleDraft,
        customerId: String?,
        newCustomer: NewOfflineCustomer?,
        walkInName: String?,
        cashSessionId: String?,
        saleKey: String,
        comment: String?,
    ): IssuedInvoice {
        require(draft.specs.isNotEmpty()) { "Add at least one product." }

        // 1) Resolve the customer (invoices require one — same rule as the web).
        val custId = newCustomer?.let { pending ->
            val tenant = requireNotNull(catalog.tenantId()) { "Not synced yet — pull the catalogue first." }
            try {
                api.insertCustomerWithId(pending.id, tenant, pending.name)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                // Its own id can only collide with ITSELF — a previous replay that landed.
                if (!isDuplicateKey(e)) throw e
            }
            pending.id
        } ?: customerId ?: run {
            val name = walkInName?.trim().takeUnless { it.isNullOrEmpty() } ?: WALK_IN_CUSTOMER
            api.findCustomerByName(name)?.id ?: run {
                val tenant = requireNotNull(catalog.tenantId()) { "Not synced yet — pull the catalogue first." }
                api.insertCustomer(NewCustomerDto(tenantId = tenant, name = name)).id
            }
        }

        // 2) Draft with the cart lines (rupee prices; the DB is the rounding authority).
        // The draft id is DETERMINISTIC per sale: a retry re-locks the SAME draft row
        // (save_draft upserts by id), so failed attempts litter no orphan drafts and the
        // issue replay's same-document check lines up instead of refusing forever.
        val draftId = draftIdFor(saleKey)
        val draftSale = draft
        val draftDiscountKind = draftSale.orderDiscountKind
        val draftDiscountValue = draftSale.orderDiscountValue
        val doc = buildJsonObject {
            put("id", draftId)
            put("doc_type", "invoice")
            put("customer_id", custId)
            put("origin", "standalone")
            comment?.trim()?.takeIf { it.isNotEmpty() }?.let { put("comment", it) }
            // ALWAYS sent, JsonNull included. The counter reuses one deterministic draft id per
            // sale, and save_draft's UPDATE branch keeps the stored discount when the key is
            // absent — so omitting it after the cashier CLEARED a discount would silently
            // re-apply the one they just removed.
            if (draftDiscountKind == null) put("discount_kind", kotlinx.serialization.json.JsonNull)
            else put("discount_kind", draftDiscountKind)
            put("discount_value", draftDiscountValue)
            // Same "always sent" rule as discount_kind above, and for the same reason: a
            // cashier who typed a reason and then cleared it must actually clear it, not
            // have save_draft's absent-key branch quietly keep the old one.
            val reason = draftSale.discountReason?.trim()
            if (reason.isNullOrEmpty()) put("discount_reason", kotlinx.serialization.json.JsonNull)
            else put("discount_reason", reason)
        }
        val lines = buildJsonArray {
            draftSale.specs.forEachIndexed { i, sp ->
                add(buildJsonObject {
                    if (sp.productId == null) put("product_id", kotlinx.serialization.json.JsonNull) else put("product_id", sp.productId)
                    put("title", sp.title)
                    put("qty", sp.qty)
                    put("unit_price", centsToRupees(sp.unitCents))
                    put("discount_pct", sp.discountPct)
                    put("discount_kind", sp.discountKind)
                    put("discount_amount", centsToRupees(sp.discountAmountInclCents))
                    put("vat_rate", sp.vatRatePct)
                    put("sort_order", i)
                    put("price_includes_vat", sp.priceInclusive)
                    if (sp.productId == null && sp.legalEntityId != null) put("legal_entity_id", sp.legalEntityId)
                })
            }
        }
        // A draft costs nothing and carries no number: a failure here is safely retryable
        // with a different basket, so it propagates as an ordinary exception. One special
        // case: "cannot edit an issued document" means a PREVIOUS attempt already issued
        // this very draft and only the response was lost — fall through to the issue
        // replay, which returns that same document under "$saleKey:issue".
        val draft = try {
            api.saveDraft(doc, lines).also { saved ->
                // Where a hand-typed line lands if this sale is retried (TillBills.companyIdOf).
                if (saved.legalEntityId != null) draftCompanies[draftId] = saved.legalEntityId else draftCompanies.remove(draftId)
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            if (e.message?.contains("cannot edit an issued document") == true) null else throw e
        }

        // 3) Issue — draws the gapless INV number + fires stock movements. Point of no return.
        // Counter sales move the Shop's on-hand (walk-in front), never the Warehouse default.
        // Resolved before the point of no return, so a failed lookup is safely retryable.
        val shopLocationId = api.fetchShopLocationId()
        // A shop with ONE company (Carfectionist) keeps issue_document exactly. Two or more
        // (tyre centre) issue through issue_checkout - one invoice per company, the same key,
        // and a one-company cart still a single invoice. Decided before the point of no return.
        val several = severalCompanies()
        // Per-company discounts mean nothing to a one-company shop: refused HERE, before the point
        // of no return, as a plain error that leaves the basket live (inside the try below it
        // would read as an uncertain issue and freeze the basket on every retry).
        require(several || draftSale.companyDiscounts.isEmpty()) { "Per-company discounts need a shop with more than one company." }
        return try {
            // The till that rang it — this is what puts the sale under its service on the
            // cash-up. Same session the payment is booked to, so money and ticket agree.
            if (several) {
                val bills = api.issueCheckout(draft?.id ?: draftId, "$saleKey:issue", shopLocationId, cashSessionId, draftSale.companyDiscounts)
                    .map { SaleBill(it.id, it.number, rupeesToCents(it.totalIncl), it.legalEntityId) }
                val first = bills.first()
                // Every bill, even a lone one: a services-only cart is ONE bill of the non-VAT
                // company, and its slip must know that. Money paths only branch on size > 1.
                IssuedInvoice(first.id, first.number, bills.sumOf { it.totalCents }, bills)
            } else {
                val issued = api.issueDocument(draft?.id ?: draftId, "$saleKey:issue", shopLocationId, cashSessionId)
                IssuedInvoice(issued.id, issued.number, rupeesToCents(issued.totalIncl)) // server total is authoritative
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            // A definitive refusal (day closed, stale till, …) committed nothing costing
            // money — surface it plainly so the basket stays live and editable.
            if (isDeterministicRejection(e)) throw e
            throw SaleIssueUncertain(e)
        }
    }

    /**
     * A SPLIT walk-in sale: issue the invoice once, then record each tender (Juice, Cash, …)
     * against it. The last tender closes the bill. Retry-safe: a lost response after issue
     * freezes the basket (SalePaymentUncertain), and re-running with the same tenders replays
     * the issue and each per-index payment key idempotently, recording only what didn't land.
     */
    suspend fun completeSaleSplit(
        cart: List<CartLine>,
        tenders: List<Tender>,
        customerId: String?,
        walkInName: String?,
        cashSessionId: String?,
        saleKey: String,
        basketMode: DiscountMode = DiscountMode.PCT,
        basketPct: Int = 0,
        basketAmtCents: Long = 0,
        comment: String? = null,
        discountReason: String? = null,
        knownInvoiceId: String? = null,
        companyDiscounts: List<CompanyDiscountSpec> = emptyList(),
        /** Which bill each part fills first on a two-company sale: "proportional" or a company id. */
        allocation: String = "proportional",
    ): SaleResult {
        if (knownInvoiceId == null && tenders.any { it.method == PayMethod.POINTS }) refusePointsAcrossCompanies()
        val issued = if (knownInvoiceId != null && !severalCompaniesOnRetry(knownInvoiceId)) {
            val inv = try { api.fetchInvoice(knownInvoiceId) } catch (e: CancellationException) { throw e } catch (e: Exception) { throw SalePaymentUncertain(knownInvoiceId, null, e) }
                ?: throw SalePaymentUncertain(knownInvoiceId, null, IllegalStateException("invoice not found"))
            IssuedInvoice(inv.id, inv.number, rupeesToCents(inv.totalIncl))
        } else {
            issueWalkInInvoice(
                expandSaleLines(cart, basketMode, basketPct, basketAmtCents, discountReason, companyDiscounts),
                customerId, null, walkInName, cashSessionId, saleKey, comment,
            )
        }
        return recordTenders(issued.id, issued.number, targetCents = issued.totalCents, tenders, cashSessionId, saleKey, issued.bills, allocation)
    }

    /**
     * Settle a sale that was rung OFFLINE and is only now reaching the server.
     *
     * Deliberately the same road as a live split sale: same draft id derived from the same
     * [saleKey], same `$saleKey:issue` and `$saleKey:pay:i` keys. That is what makes a
     * replay safe to attempt any number of times — the server either applies it once or
     * hands back what it already applied. The only difference from a live sale is WHEN the
     * fiscal number is minted: now, rather than at the counter.
     *
     * [targetCents] is the total the tablet computed and PRINTED for the customer. It is
     * passed so the last tender absorbs any cent of drift against the server's own
     * arithmetic — the customer already paid the printed figure, so the invoice must land
     * exactly settled rather than a cent short and stuck in `partly_paid`.
     */
    suspend fun settleCapturedSale(
        draft: SaleDraft,
        tenders: List<Tender>,
        customerId: String?,
        newCustomer: NewOfflineCustomer?,
        walkInName: String?,
        cashSessionId: String?,
        saleKey: String,
        comment: String?,
    ): SaleResult {
        val issued = issueWalkInInvoice(draft, customerId, newCustomer, walkInName, cashSessionId, saleKey, comment)
        return recordTenders(issued.id, issued.number, targetCents = issued.totalCents, tenders, cashSessionId, saleKey, issued.bills)
    }

    /** What just-issued bills still owe, summed — the server's figure, its rounding included. */
    private fun owedOn(bills: List<mu.carfection.pos.core.network.CheckoutBillDto>): Long =
        bills.sumOf { (rupeesToCents(it.totalIncl) - rupeesToCents(it.amountPaid)).coerceAtLeast(0) }

    /** A replayed insert of a client-minted id collides with itself: that is success, not failure. */
    private fun isDuplicateKey(e: Throwable): Boolean {
        val m = e.message ?: return false
        return m.contains("23505") || m.contains("duplicate key", ignoreCase = true)
    }

    /**
     * Collect an EXISTING invoice's outstanding across several methods (split), or a partial
     * of it (a deposit spread over methods). The bill's balance is already server-authoritative
     * (dueCents came from the fetched invoice), and a partial is deliberate — so NO rounding
     * adjustment: record exactly the tenders entered.
     */
    suspend fun collectSplit(
        invoiceId: String,
        number: String?,
        tenders: List<Tender>,
        cashSessionId: String?,
        saleKey: String,
        /** The bill is still a DRAFT — see [collectOnInvoice]. Issuing is the last thing
         *  that happens before the money, and it has to happen HERE too: record_payment
         *  refuses a draft outright ("invoice is not open for payment (status draft)"),
         *  so a split — or ANY collect carrying points, which takes this same road —
         *  died on a bill the single-method path settles without complaint. */
        needsIssue: Boolean = false,
        /** The bill's ISSUED sister bills on a shop with several companies (the visit's other
         *  company's invoice), the bill itself included: each part is one payment across them. */
        group: List<SaleBill> = emptyList(),
        /** …filling them in proportion, or one company's bill first (record_checkout_payment). */
        allocation: String = "proportional",
        /** The tenders settle the whole balance (not a deposit) — see [collectOnInvoice]. */
        settleInFull: Boolean = false,
    ): SaleResult {
        // Points pay one bill at a time: refused before a split draft is issued or a sister-bill
        // group is charged — refused after, they would freeze the pad behind open bills.
        if (tenders.any { it.method == PayMethod.POINTS } &&
            (group.size > 1 || (needsIssue && api.checkoutDocumentCount(invoiceId) > 1))
        ) throw IllegalStateException(POINTS_ACROSS_COMPANIES)
        // Same key the single-method collect issues under, so the two paths replay each
        // other's issue rather than racing for a second fiscal number.
        // A shop with several companies issues the draft as one invoice per company: each part
        // is then ONE payment across them, filled in proportion (recordTenders' group road).
        val issued = if (!needsIssue) null else api.issueBill(invoiceId, "$saleKey:issue", sessionId = cashSessionId)
        val issuedNumber = issued?.firstOrNull()?.number ?: number
        val split = issued.orEmpty().takeIf { it.size > 1 }
        val bills = split?.map { SaleBill(it.id, it.number, rupeesToCents(it.totalIncl), it.legalEntityId) }
            ?: group.takeIf { it.size > 1 }.orEmpty()
        // A split visit settled in full lands on what its just-issued bills owe (the last part
        // absorbs a preview cent), never a cent over — the payment would be refused.
        val target = if (settleInFull) split?.let { owedOn(it) } else null
        return recordTenders(invoiceId, issuedNumber, targetCents = target, tenders, cashSessionId, saleKey, bills, allocation)
    }

    /**
     * Record a list of tenders against one invoice. When [targetCents] is given (a walk-in, whose
     * client cart total can drift from the server invoice total by a rounding cent), the LAST
     * tender is nudged by the delta so the invoice lands exactly paid — never a cent short
     * (which would leave it partly_paid and undelivered). Idempotent per tender index.
     */
    private suspend fun recordTenders(
        invoiceId: String,
        number: String?,
        targetCents: Long?,
        tenders: List<Tender>,
        cashSessionId: String?,
        saleKey: String,
        /** A two-company sale's bills: each tender is ONE payment spread across all of them. */
        bills: List<SaleBill> = emptyList(),
        /** …filling the bills in proportion, or one company's bill first (record_checkout_payment). */
        allocation: String = "proportional",
    ): SaleResult {
        require(tenders.isNotEmpty()) { "No payment entered." }
        // Close to the penny against the SERVER total (walk-in only): adjust the last tender.
        // Only apply a delta that keeps the last tender positive — a wild delta (client vs
        // server totals wildly out of step) would be a bug elsewhere, not something to paper
        // over by zeroing or negating a tender.
        val rawDelta = if (targetCents == null) 0L else targetCents - tenders.sumOf { it.amountCents }
        val delta = if (rawDelta != 0L && tenders.last().amountCents + rawDelta > 0L) rawDelta else 0L
        val adjusted = if (delta == 0L) tenders else tenders.toMutableList().also {
            val last = it.last()
            it[it.lastIndex] = last.copy(
                amountCents = last.amountCents + delta,
                tenderedCents = last.tenderedCents?.let { t -> (t + delta).coerceAtLeast(last.amountCents + delta) },
            )
        }
        var change = 0L
        val ids = mutableListOf<String>()
        adjusted.forEachIndexed { i, t ->
            try {
                if (bills.size > 1) {
                    // Each part lands on the bills in proportion to what each still owes;
                    // the last part closes them all. Same per-index key as a one-company split.
                    ids += api.recordCheckoutPayment(
                        invoiceIds = bills.map { it.id },
                        method = requireNotNull(t.method.rpcValue),
                        amountRupees = centsToRupees(t.amountCents),
                        tenderedRupees = t.tenderedCents?.let { centsToRupees(it) },
                        externalRef = t.method.externalRefToSend(t.ref),
                        cashSessionId = cashSessionId,
                        allocation = allocation,
                        idempotencyKey = "$saleKey:pay:$i",
                    ).paymentIds
                } else {
                    val pay = api.recordPayment(
                        invoiceId = invoiceId,
                        method = requireNotNull(t.method.rpcValue),
                        amountRupees = centsToRupees(t.amountCents),
                        tenderedRupees = t.tenderedCents?.let { centsToRupees(it) },
                        externalRef = t.method.externalRefToSend(t.ref),
                        cashSessionId = cashSessionId,
                        idempotencyKey = "$saleKey:pay:$i",
                    )
                    ids += pay.id
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                // A definitive refusal (stale till, day closed, …) committed nothing —
                // surface it plainly; only a LOST response earns the uncertain-retry flow.
                // Not on a two-company sale: its bills are already issued, so the basket stays
                // frozen behind them whatever the refusal says.
                if (bills.size <= 1 && isDeterministicRejection(e)) throw e
                throw SalePaymentUncertain(invoiceId, number, e)
            }
            if (t.method == PayMethod.CASH && t.tenderedCents != null) change += (t.tenderedCents - t.amountCents).coerceAtLeast(0)
        }
        return SaleResult(invoiceId, number, adjusted.sumOf { it.amountCents }, change, onAccount = false, paymentIds = ids, bills = bills)
    }

    /**
     * The tail of a sale whose invoice ALREADY exists (a retry after the payment call
     * failed). Fetches the invoice for the authoritative figures, then either recognises
     * it as already settled (the "failed" payment had in fact committed — the lost
     * response was the only casualty) or records the outstanding balance under the same
     * "$saleKey:pay" key, which replays safely.
     */
    private suspend fun settleIssued(
        invoiceId: String,
        method: PayMethod,
        tenderCents: Long?,
        externalRef: String?,
        cashSessionId: String?,
        saleKey: String,
    ): SaleResult {
        val inv = try {
            api.fetchInvoice(invoiceId)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            throw SalePaymentUncertain(invoiceId, null, e)
        } ?: throw SalePaymentUncertain(invoiceId, null, IllegalStateException("invoice not found"))

        val totalCents = rupeesToCents(inv.totalIncl)
        if (method == PayMethod.CREDIT) return SaleResult(invoiceId, inv.number, totalCents, 0, onAccount = true)
        val outstandingCents = (totalCents - rupeesToCents(inv.amountPaid)).coerceAtLeast(0)
        val tendered = if (method == PayMethod.CASH) (tenderCents ?: outstandingCents) else null
        if (outstandingCents == 0L) {
            val change = if (tendered != null) (tendered - totalCents).coerceAtLeast(0) else 0
            return SaleResult(invoiceId, inv.number, totalCents, change, onAccount = false)
        }
        try {
            api.recordPayment(
                invoiceId = invoiceId,
                method = requireNotNull(method.rpcValue),
                amountRupees = centsToRupees(outstandingCents),
                tenderedRupees = tendered?.let { centsToRupees(it) },
                externalRef = method.externalRefToSend(externalRef),
                cashSessionId = cashSessionId,
                idempotencyKey = "$saleKey:pay",
            )
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            throw SalePaymentUncertain(invoiceId, inv.number, e)
        }
        val change = if (method == PayMethod.CASH && tendered != null) (tendered - outstandingCents).coerceAtLeast(0) else 0
        return SaleResult(invoiceId, inv.number, totalCents, change, onAccount = false)
    }

    /**
     * Collect a payment on an EXISTING issued invoice (the "TO COLLECT" list) — no
     * new draft/issue, just record_payment against the open balance. Idempotent on
     * [payKey] so a flaky tap can't double-charge.
     */
    suspend fun collectOnInvoice(
        invoiceId: String,
        number: String?,
        amountCents: Long, // remaining balance
        method: PayMethod,
        tenderCents: Long?, // cash only
        externalRef: String?,
        cashSessionId: String?,
        payKey: String,
        /** The bill is still a DRAFT — raised when the car was marked ready, left open so
         *  anything the customer picks up on their way out can go on it. Issuing is the last
         *  thing that happens before the money: it takes the fiscal number, moves the stock,
         *  and stamps THIS till and trading day, which is where the sale actually happened. */
        needsIssue: Boolean = false,
        /** The bill's ISSUED sister bills (see [collectSplit]), the bill itself included. */
        group: List<SaleBill> = emptyList(),
        allocation: String = "proportional",
        /** The cashier is taking the whole balance, not a deposit: a draft issued as one bill per
         *  company is then paid what those bills owe, as the database priced them. */
        settleInFull: Boolean = false,
    ): SaleResult {
        require(method != PayMethod.CREDIT) { "Choose a payment method." }
        val tendered = if (method == PayMethod.CASH) (tenderCents ?: amountCents) else null

        // Keyed off the same saleKey as the payment, so a retry after a lost response
        // replays the issue rather than minting a second number.
        // A refused issue charged nothing (the bill is still a draft, the drawer has not
        // opened), so it propagates as a clean refusal rather than an uncertain payment.
        val issued = if (needsIssue) api.issueBill(invoiceId, "$payKey:issue", sessionId = cashSessionId) else null
        val issuedNumber = issued?.firstOrNull()?.number ?: number
        val split = issued?.takeIf { it.size > 1 }
        val bills = split?.map { SaleBill(it.id, it.number, rupeesToCents(it.totalIncl), it.legalEntityId) }
            ?: group.takeIf { it.size > 1 }
        if (bills != null) {
            // A split visit's draft, settled in full: the bills it was just issued as are what is
            // owed — each quote's discount applied by the database, which rounds. The pad asked
            // for its preview of that; a cent of drift either way must not turn a full payment
            // into a refused one ("payment exceeds outstanding balance") or a cent left open.
            val chargeCents = if (settleInFull && split != null) owedOn(split).takeIf { it > 0 } ?: amountCents else amountCents
            val handedCents = tendered?.let { maxOf(it, chargeCents) }
            // A shop with several companies: the visit is one invoice per company (just issued
            // from the draft, or issued earlier and found as sister bills). ONE payment across
            // them in one transaction — in proportion to what each owes, or the company the
            // cashier picked first.
            val group = try {
                api.recordCheckoutPayment(
                    invoiceIds = bills.map { it.id },
                    method = requireNotNull(method.rpcValue),
                    amountRupees = centsToRupees(chargeCents),
                    tenderedRupees = handedCents?.let { centsToRupees(it) },
                    externalRef = method.externalRefToSend(externalRef),
                    cashSessionId = cashSessionId,
                    allocation = allocation,
                    idempotencyKey = "$payKey:collect",
                )
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                throw SalePaymentUncertain(invoiceId, issuedNumber, e)
            }
            val change = if (method == PayMethod.CASH && handedCents != null) (handedCents - chargeCents).coerceAtLeast(0) else 0
            return SaleResult(invoiceId, issuedNumber, chargeCents, change, onAccount = false, paymentIds = group.paymentIds, bills = bills)
        }
        // The invoice already exists; a lost response after record_payment lands is
        // indistinguishable from a lost request. Surface it as SalePaymentUncertain (like
        // completeSale) so the caller freezes and the retry replays under "$payKey:collect".
        val payment = try {
            api.recordPayment(
                invoiceId = invoiceId,
                method = requireNotNull(method.rpcValue),
                amountRupees = centsToRupees(amountCents),
                tenderedRupees = tendered?.let { centsToRupees(it) },
                externalRef = method.externalRefToSend(externalRef),
                // ALL methods link to the till session (see completeSale) — device traceability.
                cashSessionId = cashSessionId,
                idempotencyKey = "$payKey:collect",
            )
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            throw SalePaymentUncertain(invoiceId, issuedNumber, e)
        }
        val change = if (method == PayMethod.CASH && tendered != null) (tendered - amountCents).coerceAtLeast(0) else 0
        return SaleResult(invoiceId, issuedNumber, amountCents, change, onAccount = false, paymentId = payment.id)
    }
}
