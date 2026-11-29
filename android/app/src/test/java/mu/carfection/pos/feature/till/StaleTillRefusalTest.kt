package mu.carfection.pos.feature.till

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * "Count and close yesterday's till" is offered on exactly the refusal it fixes. The
 * strings are the servers' own, copied verbatim from the migrations that raise them.
 */
class StaleTillRefusalTest {

    @Test
    fun `the stale-till refusal offers the close`() {
        // open_cash_session + back_office_till, 20261001000010_shared_single_drawer.sql.
        assertTrue(isStaleTillRefusal("yesterday's till is still open — count and close it on the terminal first"))
    }

    @Test
    fun `a sealed day does not`() {
        assertFalse(isStaleTillRefusal("the day of 2026-08-08 is closed — reopen it before taking any more money"))
    }

    @Test
    fun `an already-open till does not`() {
        assertFalse(isStaleTillRefusal("the till is already open — join it instead of opening another"))
    }

    @Test
    fun `no error at all offers nothing`() {
        assertFalse(isStaleTillRefusal(null))
        assertFalse(isStaleTillRefusal(""))
    }

    @Test
    fun `the label names the day and where the till was opened`() {
        assertEquals("Sun 22 Nov on the web back office", staleTillLabel("2026-11-22", "back-office", "TAB-84A1"))
        assertEquals("Sat 28 Nov on this tablet", staleTillLabel("2026-11-28", "TAB-84A1", "TAB-84A1"))
        assertEquals("Wed 18 Nov on tablet TAB-EB65", staleTillLabel("2026-11-18", "TAB-EB65", "TAB-84A1"))
        assertEquals("Wed 18 Nov", staleTillLabel("2026-11-18", null, "TAB-84A1"))
    }

    @Test
    fun `an unreadable date is shown as it came`() {
        assertEquals("yesterday on this tablet", staleTillLabel("yesterday", "TAB-1", "TAB-1"))
    }
}
