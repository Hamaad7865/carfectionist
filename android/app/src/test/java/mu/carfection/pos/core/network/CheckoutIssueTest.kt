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

    @Test fun `nothing is sent when the draft bills one company, or holds no discounts`() {
        val o = overrides("""{"companyDiscounts":{"$tyres":{"kind":"amount","value":10000}}}""")
        assertEquals(emptyList<CompanyDiscountSpec>(), checkoutDiscountsFrom(o, listOf(tyres)))
        assertEquals(emptyList<CompanyDiscountSpec>(), checkoutDiscountsFrom(overrides("""{"x":1}"""), listOf(tyres, services)))
        assertEquals(emptyList<CompanyDiscountSpec>(), checkoutDiscountsFrom(null, listOf(tyres, services)))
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
}
