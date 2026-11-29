package mu.carfection.pos.feature.quote

import mu.carfection.pos.core.network.SendOutcome
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The tyre centre's bug: "only a draft can be split by company — this one is issued".
 *
 * Send issued (and split) the quote on the server, the delivery failed, the tablet kept its DRAFT
 * chip, and Accept → create job re-saved the cart over the issued quote and asked for a second
 * split. The server's status — not the screen's — decides whether to save or split.
 */
class StaleDraftTest {

    @Test
    fun `a draft the server still holds as a draft is saved and split`() {
        val c = draftCheck("draft", amending = false, serverStatus = "draft")
        assertEquals(DraftCheck.SAVE, c)
        assertTrue(splitBeforeAccept(c, "draft", spansCompanies = true))
    }

    @Test
    fun `a draft the server has already issued is neither saved nor split`() {
        val c = draftCheck("draft", amending = false, serverStatus = "issued")
        assertEquals(DraftCheck.STALE, c)
        assertFalse(splitBeforeAccept(c, "draft", spansCompanies = true))
    }

    @Test
    fun `accepted or declined on the server is just as stale`() {
        assertEquals(DraftCheck.STALE, draftCheck("draft", false, "accepted"))
        assertEquals(DraftCheck.STALE, draftCheck("draft", false, "declined"))
    }

    @Test
    fun `an issued quote on screen converts as it stands`() {
        val c = draftCheck("issued", amending = false, serverStatus = "issued")
        assertEquals(DraftCheck.AS_IS, c)
        assertFalse(splitBeforeAccept(c, "issued", spansCompanies = true))
    }

    @Test
    fun `a revise in progress still saves - and never splits`() {
        val c = draftCheck("issued", amending = true, serverStatus = "issued")
        assertEquals(DraftCheck.SAVE, c)
        assertFalse(splitBeforeAccept(c, "issued", spansCompanies = true))
    }

    @Test
    fun `an unsaved builder or a failed read goes on the screen's word`() {
        assertEquals(DraftCheck.SAVE, draftCheck("draft", false, serverStatus = null))
    }

    @Test
    fun `a one-company draft is saved but not split`() {
        assertFalse(splitBeforeAccept(DraftCheck.SAVE, "draft", spansCompanies = false))
    }

    /** Mirrors what sendToCustomer now applies: the number lands even when delivery failed. */
    private fun applySend(s: QuoteState, saved: String, out: SendOutcome): QuoteState =
        if (s.quoteId != saved) s
        else s.copy(
            sendBusy = false,
            sendError = out.error,
            status = out.issuedStatus ?: s.status,
            ref = out.issuedNumber ?: s.ref,
            checkoutGroupId = if (out.issuedParts > 1) saved else s.checkoutGroupId,
        )

    @Test
    fun `a send that issued the quote but failed to deliver still retires the draft chip`() {
        val s = QuoteState(status = "draft", quoteId = "q1", ref = "Draft")
        val out = SendOutcome("Couldn't render the PDF", issuedNumber = "TTQ-00011 + TSQ-00013", issuedStatus = "issued", issuedParts = 2)

        val after = applySend(s, "q1", out)

        assertEquals("issued", after.status)
        assertEquals("TTQ-00011 + TSQ-00013", after.ref)
        assertEquals("q1", after.checkoutGroupId)
        assertEquals("Couldn't render the PDF", after.sendError)
        // …so Accept afterwards takes the issued quote as it stands.
        assertEquals(DraftCheck.AS_IS, draftCheck(after.status, after.amending, serverStatus = "issued"))
    }
}
