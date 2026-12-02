package mu.carfection.pos.core.share

/**
 * Mauritius-aware phone normalising for WhatsApp — a straight port of normalizePhoneMU in
 * apps/web/src/lib/phone.ts (keep the two in step; PhoneMUTest copies phone.test.ts).
 * Returns international digits (country code + number, no "+", no spaces), or null when the
 * input can't be a real phone. Local 8-digit mobiles and 7-digit landlines get 230.
 */
object PhoneMU {
    fun normalize(raw: String?): String? {
        val trimmed = raw?.trim().orEmpty()
        if (trimmed.isEmpty()) return null

        val plus = trimmed.startsWith("+")
        var digits = trimmed.filter { it in '0'..'9' }
        if (digits.isEmpty()) return null

        if (plus) {
            // "+230 5258 8854", "+33 6 12 34 56 78" — already international.
        } else if (digits.startsWith("00")) {
            digits = digits.substring(2) // 00230… → 230…
        } else if (digits.length == 8 || digits.length == 7) {
            digits = "230$digits" // local MU: 8-digit mobile / 7-digit landline
        }
        // else: the country code was typed without "+" (e.g. 23052588854)

        if (digits.length < 10 || digits.length > 15) return null // E.164 bounds
        return digits
    }
}
