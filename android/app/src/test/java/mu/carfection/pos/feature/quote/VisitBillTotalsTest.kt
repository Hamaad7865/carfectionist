package mu.carfection.pos.feature.quote

import mu.carfection.pos.core.money.DocLineIn
import mu.carfection.pos.core.network.CompanyDto
import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * The quote screen's bill panel on a split visit. It used to take the OPEN quote's discount off
 * every line of the bill — so opened from the tyres quote, the services company's fitting was
 * discounted too; opened from the services quote, the tyres' discount vanished. issue_checkout
 * applies each company's own (template_overrides.companyDiscounts), and the panel now does too.
 *
 * Fixture: the TEST tyre sandbox visit — 4 × Rs 2,600 net tyres + 15% VAT, one Rs 150 fitting at
 * the non-VAT services company.
 */
class VisitBillTotalsTest {
    private val tyres = CompanyDto("t-tyres", "Tyres Ltd", isDefault = true, vatRegistered = true, sortOrder = 0)
    private val services = CompanyDto("s-services", "Services", vatRegistered = false, sortOrder = 1)
    private val companies = listOf(services, tyres)

    private fun line(unitCents: Long, qty: Double = 1.0, vat: Double = 15.0) =
        DocLineIn(qty = qty, unitCents = unitCents, discountKind = "percent", discountPct = 0.0, discountAmtInclCents = 0, vatRatePct = vat)

    private val lines = listOf(line(260_000, qty = 4.0), line(15_000, vat = 15.0))
    private val companyOf = { i: Int -> if (i == 0) tyres.id else services.id }

    @Test fun `each company's own discount comes off its own bill only`() {
        val t = visitBillTotals(lines, companyOf, companies, mapOf(tyres.id to CompanyDiscount("percent", 10.0)))
        // Tyres Rs 11,960 less 10% = Rs 10,764; the fitting stays Rs 150 (no VAT: the services
        // company charges none). The old bill-wide 10% said Rs 10,899.
        assertEquals(1_091_400L, t.totalCents)
        assertEquals(119_600L, t.orderDiscountInclCents)
    }

    @Test fun `an amount off is the issued figure - the sandbox repro's Rs 12,010`() {
        val t = visitBillTotals(lines, companyOf, companies, mapOf(tyres.id to CompanyDiscount("amount", 10_000.0)))
        assertEquals(1_201_000L, t.totalCents)
    }

    @Test fun `both companies' discounts apply, each to its own lines`() {
        val t = visitBillTotals(
            lines, companyOf, companies,
            mapOf(tyres.id to CompanyDiscount("amount", 10_000.0), services.id to CompanyDiscount("percent", 10.0)),
        )
        assertEquals(1_186_000L + 13_500L, t.totalCents)
    }

    @Test fun `the services line never carries VAT, even though the line says 15 percent`() {
        val t = visitBillTotals(lines, companyOf, companies, emptyMap())
        assertEquals(0L, t.lineVatCents[1])
        assertEquals(1_211_000L, t.totalCents)
    }

    @Test fun `a bill that ends up on one company keeps that company's discount - as it is issued`() {
        // Showing Rs 11,960 here while the customer signed for Rs 11,860 is how the overcharge hid.
        val onlyTyres = listOf(line(260_000, qty = 4.0))
        val t = visitBillTotals(onlyTyres, { tyres.id }, companies, mapOf(tyres.id to CompanyDiscount("amount", 10_000.0)))
        assertEquals(1_186_000L, t.totalCents)
        // The other company's discount, its lines gone, comes off nothing.
        val u = visitBillTotals(onlyTyres, { tyres.id }, companies, mapOf(services.id to CompanyDiscount("percent", 10.0)))
        assertEquals(1_196_000L, u.totalCents)
    }
}
