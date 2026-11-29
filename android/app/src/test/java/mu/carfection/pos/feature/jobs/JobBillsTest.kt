package mu.carfection.pos.feature.jobs

import mu.carfection.pos.core.network.CompanyDto
import mu.carfection.pos.core.network.FlowInvoiceRefDto
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/**
 * A split visit's job carries one bill PER COMPANY. The job card used to read only the first one
 * the embed listed: "Collect balance" latched that bill's balance alone (or vanished when it was
 * the paid one), and View / Print / Send covered one company's invoice of the two.
 */
class JobBillsTest {
    private val tyres = CompanyDto("t-tyres", "Tyres", isDefault = true, sortOrder = 0)
    private val services = CompanyDto("s-services", "Services", vatRegistered = false, sortOrder = 1)
    private val companies = listOf(services, tyres)

    private fun bill(id: String, company: String?, status: String, total: Double, paid: Double = 0.0, type: String = "invoice") =
        FlowInvoiceRefDto(id = id, number = id.uppercase(), docType = type, status = status, totalIncl = total, amountPaid = paid, legalEntityId = company)

    @Test fun `the visit's bills come in company order, drafts and voids left out`() {
        val inv = listOf(
            bill("ts1", services.id, "issued", 150.0),
            bill("void", tyres.id, "void", 999.0),
            bill("tt1", tyres.id, "paid", 11_860.0, 11_860.0),
            bill("draft", tyres.id, "draft", 50.0),
            bill("quote", tyres.id, "issued", 1.0, type = "quotation"),
        )
        assertEquals(listOf("tt1", "ts1"), jobBills(inv, companies).map { it.id })
    }

    @Test fun `collect owes every company's open bill, opening on the first one`() {
        val inv = listOf(
            bill("ts1", services.id, "issued", 150.0),
            bill("tt1", tyres.id, "partly_paid", 11_860.0, 1_860.0),
        )
        val owing = jobOwing(inv, companies)!!
        assertEquals("tt1", owing.openOn.id)
        assertEquals(1_000_000L + 15_000L, owing.outstandingCents)
    }

    @Test fun `a paid first bill no longer hides the other company's balance`() {
        val inv = listOf(
            bill("tt1", tyres.id, "paid", 11_860.0, 11_860.0),
            bill("ts1", services.id, "issued", 150.0),
        )
        val owing = jobOwing(inv, companies)!!
        assertEquals("ts1", owing.openOn.id)
        assertEquals(15_000L, owing.outstandingCents)
    }

    @Test fun `nothing owed - nothing to collect`() {
        val inv = listOf(bill("tt1", tyres.id, "paid", 100.0, 100.0), bill("v", services.id, "void", 50.0))
        assertNull(jobOwing(inv, companies))
    }

    @Test fun `a one-company job reads exactly as before`() {
        val inv = listOf(bill("inv1", null, "issued", 1_000.0, 200.0))
        assertEquals(80_000L, jobOwing(inv, emptyList())!!.outstandingCents)
        assertEquals(listOf("inv1"), jobBills(inv, emptyList()).map { it.id })
    }
}
