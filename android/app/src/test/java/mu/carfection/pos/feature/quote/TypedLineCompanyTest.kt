package mu.carfection.pos.feature.quote

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonPrimitive
import mu.carfection.pos.core.data.CartLine
import mu.carfection.pos.core.data.expandSaleLines
import mu.carfection.pos.core.database.ProductEntity
import mu.carfection.pos.core.network.CompanyDto
import mu.carfection.pos.core.network.QuoteLineDto
import mu.carfection.pos.core.sync.OfflineSaleLine
import mu.carfection.pos.core.sync.toOffline
import mu.carfection.pos.core.sync.toSpec
import mu.carfection.pos.feature.counter.companyIdOf
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Test

/**
 * "Billed by" on a hand-typed line (owner request 2026-11-30, bug 8): a typed alignment can be
 * billed by the service company (no VAT) instead of always the main VAT company. save_draft keeps
 * the pick (20261130000010) — but it re-inserts every line on every save, so each path that
 * rebuilds lines must carry the company back, or the next save quietly resets it.
 */
class TypedLineCompanyTest {
    private val tyres = CompanyDto("co-tyre", "Tyre Centre Ltd", isDefault = true, vatRegistered = true, sortOrder = 0)
    private val services = CompanyDto("co-svc", "Wheel Services Ltd", vatRegistered = false, sortOrder = 1)
    private val companies = listOf(services, tyres)

    @Test fun `the line's own pick wins, then the draft's company, then the main one`() {
        assertEquals("co-svc", lineCompanyId(null, emptyMap(), companies, own = "co-svc"))
        assertEquals("co-svc", lineCompanyId(null, emptyMap(), companies, draftCompanyId = "co-svc"))
        assertEquals("co-tyre", lineCompanyId(null, emptyMap(), companies, own = "co-gone"))
        // A catalogue line never moves off its product's company.
        assertEquals("co-tyre", lineCompanyId("p", mapOf("p" to "co-tyre"), companies, own = "co-svc"))
    }

    @Test fun `the picker starts on the draft's company, else the main - and is absent on one company`() {
        assertEquals("co-tyre", typedLineStartCompany(companies))
        assertEquals("co-svc", typedLineStartCompany(companies, "co-svc"))
        assertNull(typedLineStartCompany(listOf(tyres)))
    }

    @Test fun `a line at the non-VAT company carries no VAT`() {
        assertEquals(0.0, typedLineVat(companies, "co-svc", 15.0), 0.0)
        assertEquals(15.0, typedLineVat(companies, "co-tyre", 15.0), 0.0)
        assertEquals(15.0, typedLineVat(companies, null, 15.0), 0.0)
    }

    @Test fun `a quote's typed line sends its company and a reload keeps it`() {
        val typed = QuoteLine(null, "Alignment", "800", 0.0, companyId = "co-svc")
        assertEquals("co-svc", quoteLineJson(typed, 0)["legal_entity_id"]?.jsonPrimitive?.content)
        val catalogue = QuoteLine("p", "Tyre", "2600", 15.0, companyId = "co-svc")
        assertFalse(quoteLineJson(catalogue, 0).containsKey("legal_entity_id"))
        assertFalse(quoteLineJson(QuoteLine(null, "Wash", "500", 15.0), 0).containsKey("legal_entity_id"))

        val back = storedLine(QuoteLineDto(productId = null, title = "Alignment", legalEntityId = "co-svc"), gross = false, products = emptyList())
        assertEquals("co-svc", back.companyId)
        val product = storedLine(QuoteLineDto(productId = "p", title = "Tyre", legalEntityId = "co-tyre"), gross = false, products = emptyList())
        assertNull(product.companyId)
    }

    private fun adhoc(company: String?) = CartLine(
        ProductEntity(
            id = CartLine.ADHOC_PREFIX + "1", name = "Rim straightening", kind = "adhoc", sellingPriceCents = 1_000_00, vatRatePct = 0.0,
            barcode = null, isStocked = false, category = null, lowStockThreshold = null, legalEntityId = company,
        ),
        1.0,
    )

    @Test fun `a till typed line bills under the pick, and the sale and an offline replay send it`() {
        assertEquals("co-svc", companyIdOf(adhoc("co-svc"), companies))
        assertEquals("co-tyre", companyIdOf(adhoc(null), companies))
        assertEquals("co-svc", companyIdOf(adhoc(null), companies, draftCompanyId = "co-svc"))

        val spec = expandSaleLines(listOf(adhoc("co-svc"))).specs.single()
        assertEquals("co-svc", spec.legalEntityId)
        assertEquals("co-svc", spec.toOffline().toSpec().legalEntityId)
    }

    @Test fun `an offline sale queued before the field existed still decodes`() {
        val old = """[{"productId":null,"title":"Wash","qty":1.0,"unitCents":50000,"vatRatePct":15.0}]"""
        assertNull(Json.decodeFromString<List<OfflineSaleLine>>(old).single().legalEntityId)
    }
}
