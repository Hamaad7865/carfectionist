package mu.carfection.pos.feature.quote

/**
 * Is the DRAFT on this tablet's screen still a draft on the server?
 *
 * Sending a draft quotation issues it on the server (and, in a two-company shop, splits it into
 * one quote per company — issue_checkout) BEFORE it is delivered. When the delivery then failed,
 * or the reply never came back, or another device or the back office sent it meanwhile, the
 * tablet still showed "draft". Pressing Accept → create job then:
 *
 *  1. re-saved the whole cart onto the issued quote (save_draft edits an issued quote in place) —
 *     so the first company's quote took back the other company's lines, which its own quote
 *     already holds: the alignment was charged twice; and
 *  2. asked issue_checkout to split it again under a new key, which the database refuses:
 *     "only a draft can be split by company (this one is issued)".
 *
 * So before a save or a split, the server's status decides. [serverStatus] null = unknown
 * (not saved yet, or the read failed) — the screen is then all there is to go on.
 */
enum class DraftCheck {
    /** Still a draft (or a Revise in progress): save the builder, issue it as before. */
    SAVE,
    /** Issued/accepted all along: nothing to save — use the quote as it stands. */
    AS_IS,
    /** The screen says draft but the server has moved on: reload it, save nothing. */
    STALE,
}

fun draftCheck(localStatus: String, amending: Boolean, serverStatus: String?): DraftCheck = when {
    // A Revise edits an issued quote on purpose — save_draft's edit-in-place exists for it.
    amending -> DraftCheck.SAVE
    localStatus != "draft" -> DraftCheck.AS_IS
    serverStatus == null || serverStatus == "draft" -> DraftCheck.SAVE
    else -> DraftCheck.STALE
}

/** Only a quote that is a draft ON THE SERVER, and sold by two companies, is split before signing. */
fun splitBeforeAccept(check: DraftCheck, localStatus: String, spansCompanies: Boolean): Boolean =
    check == DraftCheck.SAVE && localStatus == "draft" && spansCompanies

/** Said when [DraftCheck.STALE] stops an action: the quote is reloaded as the server holds it. */
fun staleDraftMessage(number: String?): String =
    "This quote was already issued${number?.let { " as $it" } ?: ""} when it was sent — it has been reloaded as sent. Check it, then try again."
