package mu.carfection.pos.feature.quote

import mu.carfection.pos.core.network.CustomerDto
import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * The email (and mobile) a quote's Send pop-up offers for the customer picked on it.
 *
 * The tablet's own customer list did not keep emails, and picking a customer never passed
 * one on, so "Send by email" came up empty even for a customer whose email was on file
 * (tyre centre, 2026-11-28). The picked customer's contact is now read from the server, so
 * an email added in Contacts a minute ago is offered too.
 */
class PickedCustomerContactTest {

    private val picked = QuoteState(customerId = "c1", customerEmail = null, customerPhone = "5 712 3344")

    @Test
    fun `the email on file is offered`() {
        val s = picked.withFreshContact("c1", CustomerDto("c1", "Shei", "5 712 3344", "shei@example.mu"))
        assertEquals("shei@example.mu", s.customerEmail)
    }

    @Test
    fun `a newer mobile on file replaces the one the tablet had`() {
        val s = picked.withFreshContact("c1", CustomerDto("c1", "Shei", "5 900 0000", null))
        assertEquals("5 900 0000", s.customerPhone)
    }

    @Test
    fun `no email on file keeps whatever the tablet had`() {
        val s = picked.copy(customerEmail = "old@example.mu").withFreshContact("c1", CustomerDto("c1", "Shei", null, " "))
        assertEquals("old@example.mu", s.customerEmail)
        assertEquals("5 712 3344", s.customerPhone)
    }

    @Test
    fun `an answer for a customer no longer on the quote changes nothing`() {
        val moved = picked.copy(customerId = "c2")
        assertEquals(moved, moved.withFreshContact("c1", CustomerDto("c1", "Shei", "5 900 0000", "shei@example.mu")))
    }

    @Test
    fun `no answer changes nothing`() {
        assertEquals(picked, picked.withFreshContact("c1", null))
    }
}
