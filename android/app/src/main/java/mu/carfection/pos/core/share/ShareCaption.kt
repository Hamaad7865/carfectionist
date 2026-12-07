package mu.carfection.pos.core.share

import mu.carfection.pos.core.money.formatMUR

/**
 * The words that go with an invoice sent from this tablet's WhatsApp — the same sentence the web
 * builds in apps/web/src/lib/whatsapp-share.ts (ShareCaptionTest holds both to one fixture):
 * "Garage De L'Est — Invoice INV-0012 — Total Rs 32,000.00". A sale with one bill per company
 * names them all ("Invoices INV-0012, SRV-0003"); a bill with no number yet is left out.
 */
fun shareCaption(shopName: String, invoiceNumbers: List<String?>, totalCents: Long): String {
    val numbers = invoiceNumbers.mapNotNull { it?.trim()?.takeIf(String::isNotEmpty) }
    val parts = mutableListOf(shopName.trim())
    if (numbers.isNotEmpty()) parts += "${if (numbers.size == 1) "Invoice" else "Invoices"} ${numbers.joinToString(", ")}"
    parts += "Total ${formatMUR(totalCents)}"
    return parts.filter { it.isNotEmpty() }.joinToString(" — ")
}

/** The caption plus the invoice link(s) — one bare link, or "INV-0012: link" per bill when there are several. */
fun shareMessage(caption: String, invoiceNumbers: List<String?>, links: List<String>): String {
    if (links.isEmpty()) return caption
    val lines = if (links.size == 1) links else links.mapIndexed { i, url ->
        invoiceNumbers.getOrNull(i)?.trim()?.takeIf(String::isNotEmpty)?.let { "$it: $url" } ?: url
    }
    return (listOf(caption) + lines).joinToString("\n")
}
