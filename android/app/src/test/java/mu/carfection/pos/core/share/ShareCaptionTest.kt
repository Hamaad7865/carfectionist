package mu.carfection.pos.core.share

import org.junit.Assert.assertEquals
import org.junit.Test

/** The same three fixtures as apps/web/src/lib/whatsapp-share.test.ts — change both together. */
class ShareCaptionTest {
    @Test fun `one invoice - shop, number, total`() = assertEquals(
        "Garage De L'Est — Invoice INV-0012 — Total Rs 32,000.00",
        shareCaption("Garage De L'Est", listOf("INV-0012"), 3_200_000),
    )
    @Test fun `two companies - both numbers`() = assertEquals(
        "Garage De L'Est — Invoices INV-0012, SRV-0003 — Total Rs 32,450.50",
        shareCaption("Garage De L'Est", listOf("INV-0012", "SRV-0003"), 3_245_050),
    )
    @Test fun `no number yet is left out, not printed blank`() = assertEquals(
        "Garage De L'Est — Total Rs 50.00",
        shareCaption(" Garage De L'Est ", listOf(null), 5_000),
    )

    @Test fun `one link goes on its own line under the caption`() = assertEquals(
        "Shop — Total Rs 50.00\nhttps://x/d/t1",
        shareMessage("Shop — Total Rs 50.00", listOf("INV-1"), listOf("https://x/d/t1")),
    )
    @Test fun `several bills each get their number beside the link`() = assertEquals(
        "Shop\nINV-1: https://x/d/a\nSRV-2: https://x/d/b",
        shareMessage("Shop", listOf("INV-1", "SRV-2"), listOf("https://x/d/a", "https://x/d/b")),
    )
}
