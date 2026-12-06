package mu.carfection.pos.core.network

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import mu.carfection.pos.core.data.CompanyDiscountSpec
import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * A split visit's bill keeps each quote's discount (template_overrides.companyDiscounts, cents)
 * — the tablet used to issue it with none, so TTQ-00012's Rs 100 off came out as a Rs 4,485
 * TTINV instead of Rs 4,385 (reproduced on the TEST tyre sandbox, rolled back, 2026-11-29).
 */
class CheckoutIssueTest {
    private val tyres = "865ff849-tyres"
    private val services = "78480b4b-services"

    private fun overrides(s: String): JsonElement = Json.parseToJsonElement(s)

    @Test fun `each company's stored discount goes to issue_checkout, amounts in rupees`() {
        val o = overrides("""{"companyDiscounts":{"$tyres":{"kind":"amount","value":10000,"reason":" loyal "},"$services":{"kind":"percent","value":10,"reason":null}}}""")
        assertEquals(
            listOf(
                CompanyDiscountSpec(tyres, "amount", 100.0, "loyal"),
                CompanyDiscountSpec(services, "percent", 10.0, null),
            ),
            checkoutDiscountsFrom(o, listOf(tyres, services)),
        )
    }

    @Test fun `a bill left with one company still takes that company's quoted discount`() {
        // A split visit whose services lines were all removed: issued without it, the tyres were
        // Rs 4,600 against a quote signed at Rs 4,140 (TEST sandbox, rolled back, 2026-11-30).
        val o = overrides("""{"companyDiscounts":{"$tyres":{"kind":"amount","value":10000}}}""")
        assertEquals(listOf(CompanyDiscountSpec(tyres, "amount", 100.0, null)), checkoutDiscountsFrom(o, listOf(tyres)))
        // …unless the bill carries its own discount: that one is what issue_document applies.
        assertEquals(emptyList<CompanyDiscountSpec>(), checkoutDiscountsFrom(o, listOf(tyres), ownDiscount = true))
        // A company no longer on the bill takes nothing.
        assertEquals(emptyList<CompanyDiscountSpec>(), checkoutDiscountsFrom(o, listOf(services)))
    }

    @Test fun `nothing is sent when the draft holds no discounts`() {
        assertEquals(emptyList<CompanyDiscountSpec>(), checkoutDiscountsFrom(overrides("""{"x":1}"""), listOf(tyres, services)))
        assertEquals(emptyList<CompanyDiscountSpec>(), checkoutDiscountsFrom(null, listOf(tyres, services)))
        assertEquals(emptyList<CompanyDiscountSpec>(), checkoutDiscountsFrom(overrides("""{"companyDiscounts":{"$tyres":{"kind":"amount","value":10000}}}"""), emptyList()))
    }

    @Test fun `the deliberate one quote mode survives a reopen`() {
        assertEquals(true, keepsQuoteTogether(overrides("""{"keepQuoteTogether":true}""")))
        assertEquals(false, keepsQuoteTogether(overrides("""{"keepQuoteTogether":false}""")))
        assertEquals(false, keepsQuoteTogether(overrides("""{"companyDiscounts":{}}""")))
        assertEquals(false, keepsQuoteTogether(null))
    }

    @Test fun `the bill panel prices with the stored discounts, or the bill's own`() {
        val o = overrides("""{"companyDiscounts":{"$tyres":{"kind":"percent","value":5}}}""")
        assertEquals(mapOf(tyres to CompanyDiscountSpec(tyres, "percent", 5.0, null)), billDiscountsOf(o, null, 0.0, null, tyres))
        assertEquals(
            mapOf(tyres to CompanyDiscountSpec(tyres, "amount", 250.0, "loyal")),
            billDiscountsOf(o, "amount", 250.0, " loyal ", tyres),
        )
        assertEquals(emptyMap<String, CompanyDiscountSpec>(), billDiscountsOf(null, null, 0.0, null, tyres))
    }

    @Test fun `a stale or malformed entry is ignored, as the web ignores it`() {
        val o = overrides(
            """{"companyDiscounts":{"gone":{"kind":"percent","value":5},"$tyres":{"kind":"percent","value":150},""" +
                """"$services":{"kind":"bogus","value":5}}}""",
        )
        assertEquals(emptyList<CompanyDiscountSpec>(), checkoutDiscountsFrom(o, listOf(tyres, services)))
    }

    @Test fun `a draft is issued - an issued split is handed back, never split again`() {
        assertEquals(IssueStep.ISSUE, issueStep("draft", null))
        assertEquals(IssueStep.ISSUE, issueStep("draft", "group"))
        assertEquals(IssueStep.ISSUE, issueStep(null, null))
        assertEquals(IssueStep.ISSUED_GROUP, issueStep("issued", "group"))
        assertEquals(IssueStep.ISSUED_GROUP, issueStep("partly_paid", "group"))
        // Never split: the database's own refusal stands (the web's issue-across-companies.test.ts).
        assertEquals(IssueStep.ISSUE, issueStep("issued", null))
    }

    @Test fun `a group comes back in company order`() {
        val companies = listOf(CompanyDto(services, "S", sortOrder = 1), CompanyDto(tyres, "T", isDefault = true, sortOrder = 0))
        val bills = listOf(
            CheckoutBillDto("b", "TSINV-1", "issued", "invoice", legalEntityId = services),
            CheckoutBillDto("a", "TTINV-1", "issued", "invoice", legalEntityId = tyres),
        )
        assertEquals(listOf("TTINV-1", "TSINV-1"), inCompanyOrder(bills, companies).map { it.number })
    }

    // The TEST tyre sandbox repro (rolled back, 2026-11-30): 4 x TEST Tyre 175/65 R14 at Rs 2,600
    // net + 15% VAT, one tyre fitting at Rs 150 (services: no VAT), Rs 100 off the tyre quote.
    // The draft's own total said Rs 12,110.00; issued, the bills owed TTINV 11,860 + TSINV 150.
    private val visit = listOf(
        DraftSplitLineDto(legalEntityId = tyres, qty = 4.0, unitPrice = 2600.0, vatRate = 15.0),
        DraftSplitLineDto(legalEntityId = services, qty = 1.0, unitPrice = 150.0, vatRate = 0.0),
    )

    @Test fun `a split visit's draft is due what its bills will owe, each quote's discount off`() {
        val due = splitVisitDueCents(visit, listOf(tyres, services), listOf(CompanyDiscountSpec(tyres, "amount", 100.0, "loyal")))
        assertEquals(1_201_000L, due) // Rs 12,010.00 — the figure the database issued
        val pct = splitVisitDueCents(visit, listOf(tyres, services), listOf(CompanyDiscountSpec(services, "percent", 10.0, null)))
        assertEquals(1_196_000L + 13_500L, pct) // tyres untouched (Rs 11,960), fitting 10% off (Rs 135)
    }

    @Test fun `a bill left with one company is due its quoted discount off`() {
        val tyresOnly = visit.take(1)
        val off = listOf(CompanyDiscountSpec(tyres, "amount", 100.0, null))
        assertEquals(1_186_000L, splitVisitDueCents(tyresOnly, listOf(tyres), off)) // Rs 11,960 less Rs 100
    }

    @Test fun `no preview when the draft's own total already is the figure`() {
        val off = listOf(CompanyDiscountSpec(tyres, "amount", 100.0, null))
        assertEquals(null, splitVisitDueCents(visit, emptyList(), off))
        assertEquals(null, splitVisitDueCents(visit, listOf(tyres, services), emptyList())) // nothing stored
        assertEquals(null, splitVisitDueCents(emptyList(), listOf(tyres, services), off))
    }

    @Test fun `a line stamped outside the plan goes on the first bill`() {
        val stray = visit + DraftSplitLineDto(legalEntityId = null, qty = 1.0, unitPrice = 100.0, vatRate = 15.0)
        assertEquals(1_201_000L + 11_500L, splitVisitDueCents(stray, listOf(tyres, services), listOf(CompanyDiscountSpec(tyres, "amount", 100.0, null))))
    }
}
