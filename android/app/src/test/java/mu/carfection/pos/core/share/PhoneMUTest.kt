package mu.carfection.pos.core.share

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** Mirrors apps/web/src/lib/phone.test.ts — same inputs, same answers. */
class PhoneMUTest {
    @Test fun `a local 8-digit mobile gets 230`() {
        assertEquals("23057123456", PhoneMU.normalize("5712 3456"))
        assertEquals("23052588854", PhoneMU.normalize("5258-8854"))
    }
    @Test fun `a 7-digit landline gets 230`() = assertEquals("2304541234", PhoneMU.normalize("454 1234"))
    @Test fun `plus numbers are already international`() {
        assertEquals("23052588854", PhoneMU.normalize("+230 5258 8854"))
        assertEquals("33612345678", PhoneMU.normalize("+33 6 12 34 56 78"))
    }
    @Test fun `00 is replaced by the plus`() = assertEquals("23052588854", PhoneMU.normalize("0023052588854"))
    @Test fun `a country code typed without plus passes through`() = assertEquals("23052588854", PhoneMU.normalize("23052588854"))
    @Test fun `junk and out-of-range are null`() {
        assertNull(PhoneMU.normalize(null))
        assertNull(PhoneMU.normalize(""))
        assertNull(PhoneMU.normalize("   "))
        assertNull(PhoneMU.normalize("abc"))
        assertNull(PhoneMU.normalize("12"))
        assertNull(PhoneMU.normalize("+1234567890123456")) // 16 digits
    }
}
