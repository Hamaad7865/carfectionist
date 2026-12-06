package mu.carfection.pos.core.network

import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import mu.carfection.pos.core.data.CompanyDiscountSpec
import mu.carfection.pos.core.money.DocLineIn
import mu.carfection.pos.core.money.computeDocTotals
import mu.carfection.pos.core.money.rupeesToCents

/*
 * Issuing a draft at a shop with several companies — the tablet twin of the web's
 * lib/supabase/issue-across-companies.ts (readCompanyDiscounts + toCheckoutDiscounts).
 *
 * A visit quoted one quote per company is billed as ONE draft holding every company's lines
 * (convert_quote_to_invoice, 20261126000010). Each quote's own discount does not sit in the
 * draft's discount columns — a bill discount cannot cover two companies — but in
 * template_overrides.companyDiscounts, keyed by company, amounts in CENTS. issue_checkout only
 * applies what it is handed in p_discounts, so a caller that hands it nothing issues the visit
 * at full price: the customer pays more than the quotes they signed.
 */

/** template_overrides' key for the per-company discounts (web: COMPANY_DISCOUNTS_KEY). */
const val COMPANY_DISCOUNTS_KEY = "companyDiscounts"
/** A mixed-company "One quote" draft must not be split when it is issued or sent. */
const val KEEP_QUOTE_TOGETHER_KEY = "keepQuoteTogether"

fun keepsQuoteTogether(overrides: JsonElement?): Boolean =
    (((overrides as? JsonObject)?.get(KEEP_QUOTE_TOGETHER_KEY) as? JsonPrimitive)?.content == "true")

/**
 * The per-company discounts stored on a draft, as issue_checkout takes them: those of the
 * companies the draft still bills ([plan], from checkout_document_ids, company order) — an entry
 * for a company whose lines have gone is ignored. Applied when only ONE company is left too: a
 * split visit whose bill lost the other company's lines still owes its remaining quote's discount
 * (issued without it, Rs 4,600 for a quote signed at Rs 4,140 — TEST sandbox, rolled back,
 * 2026-11-30). A one-company draft with its OWN bill discount ([ownDiscount]) keeps that one.
 * Same rule as the web's discountsForIssue. A percent travels as itself; an amount in RUPEES.
 */
fun checkoutDiscountsFrom(overrides: JsonElement?, plan: List<String>, ownDiscount: Boolean = false): List<CompanyDiscountSpec> {
    if (plan.isEmpty() || (plan.size == 1 && ownDiscount)) return emptyList()
    val stored = storedCompanyDiscounts(overrides)
    return plan.mapNotNull { stored[it] }
}

/** The draft carries its own bill discount (discount_kind and a value above zero). */
fun hasOwnDiscount(kind: String?, value: Double): Boolean = kind != null && value > 0

/**
 * The discounts a draft bill will be issued with, by company, for the bill panel's totals: the
 * stored per-company ones — or, on a draft with its OWN bill discount, that one under the draft's
 * company (issue_document applies it; a stored entry beside it is a stale copy).
 */
fun billDiscountsOf(
    overrides: JsonElement?,
    ownKind: String?,
    ownValue: Double,
    ownReason: String?,
    draftCompanyId: String?,
): Map<String, CompanyDiscountSpec> {
    if (hasOwnDiscount(ownKind, ownValue) && (ownKind == "percent" || ownKind == "amount")) {
        return if (draftCompanyId == null) emptyMap()
        else mapOf(draftCompanyId to CompanyDiscountSpec(draftCompanyId, ownKind, ownValue, ownReason?.trim()?.takeIf { it.isNotEmpty() }))
    }
    return storedCompanyDiscounts(overrides)
}

/**
 * Every well-formed per-company discount stored on a draft, by company — amounts in RUPEES, as
 * issue_checkout takes them. Which of them apply is the caller's: only the companies the split
 * will bill, and only when it bills more than one ([checkoutDiscountsFrom]).
 */
fun storedCompanyDiscounts(overrides: JsonElement?): Map<String, CompanyDiscountSpec> {
    val stored = ((overrides as? JsonObject)?.get(COMPANY_DISCOUNTS_KEY) as? JsonObject) ?: return emptyMap()
    return stored.entries.mapNotNull { (id, el) ->
        val d = el as? JsonObject ?: return@mapNotNull null
        val kind = (d["kind"] as? JsonPrimitive)?.takeIf { it.isString }?.content
        if (kind != "percent" && kind != "amount") return@mapNotNull null
        val raw = (d["value"] as? JsonPrimitive)?.content?.toDoubleOrNull() ?: return@mapNotNull null
        if (!raw.isFinite() || raw <= 0 || (kind == "percent" && raw > 100)) return@mapNotNull null
        val value = if (kind == "amount") Math.round(raw) / 100.0 else raw
        val reason = (d["reason"] as? JsonPrimitive)?.takeIf { it.isString }?.content?.trim()?.takeIf { it.isNotEmpty() }
        id to CompanyDiscountSpec(legalEntityId = id, kind = kind, value = value, reason = reason)
    }.toMap()
}

/**
 * What to do with a draft about to be issued at a shop with several companies, read from its
 * row as the server holds it now ([status], [checkoutGroupId]).
 *
 * The screen asking for the issue can be behind the server: the job board raised the bill and
 * the till issued it, or a reply was lost and the retry comes through another door under another
 * key. issue_checkout replays only its OWN key, so a second key on an issued bill reached
 * split_by_company, which refuses — "only a draft can be split by company (this one is issued)".
 * The web hands back what was issued instead (issuedGroup); so does the tablet.
 */
enum class IssueStep {
    /** A draft (with its stored per-company discounts) — or an issued bill that was never split,
     *  which is left to the database's own refusal, as the web leaves it. */
    ISSUE,
    /** Already issued as one bill per company: hand back the group. */
    ISSUED_GROUP,
}

fun issueStep(status: String?, checkoutGroupId: String?): IssueStep =
    if (status != null && status != "draft" && checkoutGroupId != null) IssueStep.ISSUED_GROUP else IssueStep.ISSUE

/** A group's live bills in company order (sort_order, then id) — the order issue_checkout returns
 *  them in, so [0] is the group's first, the draft's own id. Unknown companies sort last. */
fun inCompanyOrder(bills: List<CheckoutBillDto>, companies: List<CompanyDto>): List<CheckoutBillDto> {
    val rank = companies.associate { it.id to it.sortOrder }
    return bills.sortedWith(compareBy({ rank[it.legalEntityId] ?: Int.MAX_VALUE }, { it.legalEntityId ?: "" }))
}

/**
 * What a split visit's DRAFT bill comes to once it is issued — the figure the Checkout pad must
 * ask for. Null when the draft's own total already is that figure (one company, or no stored
 * discount).
 *
 * The draft's total_incl leaves the quotes' discounts out: they ride in template_overrides and
 * only issue_checkout applies them (checkoutDiscountsFrom). A pad that asked for total_incl took
 * the payment for MORE than the issued bills owe, and record_checkout_payment refused it —
 * "payment 12110.00 exceeds outstanding balance 12010.00" (TEST tyre sandbox, rolled back,
 * 2026-11-30). Each company's bill is priced as the database will price it: its own lines (the
 * company each is stamped with) and its own discount, by the tablet's mirror of the generated
 * columns ([computeDocTotals], as the counter's tillBills). A preview — the database still
 * rounds, so a full payment takes the issued bills' own balance (SaleRepository.collectOnInvoice).
 *
 * [plan] is the companies the split bills, in company order (checkout_document_ids). A line
 * stamped with a company outside it goes on the first bill.
 */
fun splitVisitDueCents(lines: List<DraftSplitLineDto>, plan: List<String>, discounts: List<CompanyDiscountSpec>): Long? {
    if (plan.isEmpty() || discounts.isEmpty() || lines.isEmpty()) return null
    val byCompany = lines.groupBy { l -> l.legalEntityId?.takeIf { it in plan } ?: plan.first() }
    return plan.sumOf { id ->
        val own = byCompany[id].orEmpty()
        if (own.isEmpty()) return@sumOf 0L
        val d = discounts.firstOrNull { it.legalEntityId == id }
        computeDocTotals(
            own.map { it.docLine },
            orderKind = d?.kind,
            orderPct = if (d?.kind == "percent") d.value else 0.0,
            orderAmtInclCents = if (d?.kind == "amount") Math.round(d.value * 100) else 0L,
        ).totalCents
    }
}

private val DraftSplitLineDto.docLine: DocLineIn
    get() = DocLineIn(
        qty = qty,
        unitCents = rupeesToCents(unitPrice),
        discountKind = if (discountKind == "amount") "amount" else "percent",
        discountPct = discountPct,
        discountAmtInclCents = if (discountKind == "amount") rupeesToCents(discountAmount) else 0L,
        vatRatePct = vatRate,
        priceInclusive = priceIncludesVat,
    )
