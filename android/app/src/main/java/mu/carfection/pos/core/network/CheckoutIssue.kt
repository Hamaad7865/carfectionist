package mu.carfection.pos.core.network

import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import mu.carfection.pos.core.data.CompanyDiscountSpec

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

/**
 * The per-company discounts stored on a draft, as issue_checkout takes them: only for the
 * companies the split will bill ([plan], from checkout_document_ids, company order), and only
 * when it bills more than one — a stale entry left from an earlier edit is ignored, exactly as
 * the web ignores it. A percent travels as itself; an amount in VAT-inclusive RUPEES.
 */
fun checkoutDiscountsFrom(overrides: JsonElement?, plan: List<String>): List<CompanyDiscountSpec> {
    if (plan.size <= 1) return emptyList()
    val stored = ((overrides as? JsonObject)?.get(COMPANY_DISCOUNTS_KEY) as? JsonObject) ?: return emptyList()
    return plan.mapNotNull { id ->
        val d = stored[id] as? JsonObject ?: return@mapNotNull null
        val kind = (d["kind"] as? JsonPrimitive)?.takeIf { it.isString }?.content
        if (kind != "percent" && kind != "amount") return@mapNotNull null
        val raw = (d["value"] as? JsonPrimitive)?.content?.toDoubleOrNull() ?: return@mapNotNull null
        if (!raw.isFinite() || raw <= 0 || (kind == "percent" && raw > 100)) return@mapNotNull null
        val value = if (kind == "amount") Math.round(raw) / 100.0 else raw
        val reason = (d["reason"] as? JsonPrimitive)?.takeIf { it.isString }?.content?.trim()?.takeIf { it.isNotEmpty() }
        CompanyDiscountSpec(legalEntityId = id, kind = kind, value = value, reason = reason)
    }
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
