package mu.carfection.pos.feature.quote

import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Test

/**
 * A brand-new quote must not keep the visit of the quote that was open before it.
 *
 * Opening a quote of a split visit stores the visit (checkout group) and the company the
 * quote was issued under. Starting a new quote afterwards — from intake or from the list —
 * kept both, so the new draft showed "THIS VISIT · 2 QUOTES" with the last visit's quotes,
 * and their "open →" led to the old, accepted quote (tyre centre, 2026-11-28).
 */
class NewQuoteForgetsVisitTest {

    private val afterASplitVisit = QuoteState(
        docCompanyId = "company-a", checkoutGroupId = "visit-1",
        overrideTarget = "quote-a", approvedMaxCents = 50_000, askOwnerBusy = true,
    )

    @Test
    fun `a new quote is in no visit yet`() {
        assertNull(afterASplitVisit.withoutLastVisit().checkoutGroupId)
    }

    @Test
    fun `a new quote is stored under no company yet - a typed line must not go to the last quote's company`() {
        assertNull(afterASplitVisit.withoutLastVisit().docCompanyId)
    }

    @Test
    fun `a new quote - from intake too - carries no owner approval taken for the last quote`() {
        val fresh = afterASplitVisit.withoutLastVisit()
        assertNull(fresh.approvedMaxCents)
        assertNull(fresh.overrideTarget)
        assertFalse(fresh.askOwnerBusy)
    }
}
