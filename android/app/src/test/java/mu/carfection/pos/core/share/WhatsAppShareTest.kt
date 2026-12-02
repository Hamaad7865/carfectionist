package mu.carfection.pos.core.share

import mu.carfection.pos.core.data.TenantFeatures
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class WhatsAppShareTest {
    @Test fun `WhatsApp Business is tried first, then WhatsApp`() {
        assertEquals("com.whatsapp.w4b", WhatsAppShare.choosePackage(setOf("com.whatsapp", "com.whatsapp.w4b")))
        assertEquals("com.whatsapp", WhatsAppShare.choosePackage(setOf("com.whatsapp")))
    }
    @Test fun `neither installed is null, not a crash`() = assertNull(WhatsAppShare.choosePackage(emptySet()))
    @Test fun `the chat id is digits at s whatsapp net`() = assertEquals("23057123456@s.whatsapp.net", WhatsAppShare.jid("23057123456"))

    // The server WhatsApp gate must stay shut for the tyre centre; the device share is its own switch.
    private val tyre = "1f060b86-ad63-4dc7-93fb-a1fdfae18b27"
    private val tyreSandbox = "44444444-4444-4444-8444-000000000004"
    private val carfectionist = "11111111-1111-4111-8111-000000000001"

    @Test fun `the tyre centre gets the device share and still no server WhatsApp`() {
        for (t in listOf(tyre, tyreSandbox)) {
            assertTrue(TenantFeatures.hasDeviceWhatsAppShare(t))
            assertFalse(TenantFeatures.hasWhatsApp(t))
        }
    }
    @Test fun `Carfectionist keeps the server WhatsApp and gets no device share`() {
        assertTrue(TenantFeatures.hasWhatsApp(carfectionist))
        assertFalse(TenantFeatures.hasDeviceWhatsAppShare(carfectionist))
    }
    @Test fun `not synced yet is no device share`() {
        assertFalse(TenantFeatures.hasDeviceWhatsAppShare(null))
        assertTrue(TenantFeatures.hasWhatsApp(null)) // unchanged
    }
}
