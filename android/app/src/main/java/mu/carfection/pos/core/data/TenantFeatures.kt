package mu.carfection.pos.core.data

/**
 * What a shop offers, by tenant — mirrors apps/web/src/lib/auth/roles.ts (TYRE_TENANTS,
 * hasWhatsApp). The deployment has ONE WhatsApp number and it is Carfectionist's; the tyre
 * centre asked for no WhatsApp at all, so its tablet offers none. The server refuses a
 * WhatsApp send for it too, so a stale build that still shows the button can't send.
 */
object TenantFeatures {
    /** Garage De L'Est (tyres + Service) and its TEST Tyre Sandbox. Keep in step with
     *  TYRE_TENANTS on the web. */
    private val TYRE_TENANTS = setOf(
        "1f060b86-ad63-4dc7-93fb-a1fdfae18b27",
        "44444444-4444-4444-8444-000000000004",
    )

    /** Not synced yet (null) reads as "has WhatsApp": nothing changes for Carfectionist. */
    fun hasWhatsApp(tenantId: String?): Boolean = tenantId == null || tenantId !in TYRE_TENANTS

    /**
     * The tyre centre's own way to WhatsApp a customer: the cashier taps Send in the WhatsApp
     * app installed ON THIS TABLET, on the shop's own number. Nothing goes through the server's
     * WhatsApp send (the Carfectionist number [hasWhatsApp] guards), so that gate stays shut.
     * Mirrors hasDeviceWhatsAppShare on the web. Not synced yet reads as FALSE — the opposite of
     * [hasWhatsApp] — so nothing new ever shows for Carfectionist.
     */
    fun hasDeviceWhatsAppShare(tenantId: String?): Boolean = tenantId != null && tenantId in TYRE_TENANTS

    /** Ceramic certificates & warranty are a detailing studio's — the tyre centre has none
     *  (mirrors hiddenModulesFor on the web). Not synced yet reads as "has it". */
    fun hasWarranty(tenantId: String?): Boolean = tenantId == null || tenantId !in TYRE_TENANTS
}
