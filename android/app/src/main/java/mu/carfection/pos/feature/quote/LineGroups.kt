package mu.carfection.pos.feature.quote

/*
 * A quote's lines told apart as goods (tyres, parts) and services (fitting, balancing, …),
 * so the lines sheet and the per-company totals can say "Tyres" and "Services" instead of
 * a company's legal name (owner, 2026-11-28).
 */

/** True when line [i] is work rather than goods. A line nothing can name counts as work. */
internal fun QuoteState.isServiceLine(i: Int): Boolean {
    val l = lines.getOrNull(i) ?: return true
    return (l.lineKind ?: products.firstOrNull { it.id == l.productId }?.kind ?: "service") == "service"
}

/** "Tyres" when any of these goods lines is a tyre, otherwise "Products". */
internal fun QuoteState.goodsLabel(indexes: List<Int>): String {
    val tyre = indexes.any { i ->
        val id = lines.getOrNull(i)?.productId
        id != null && products.firstOrNull { it.id == id }?.tyreSize != null
    }
    return if (tyre) "Tyres" else "Products"
}

/** What a set of lines holds, as a heading: "Tyres", "Services" or "Tyres & services". */
internal fun QuoteState.groupLabel(indexes: List<Int>): String {
    val goods = indexes.filterNot { isServiceLine(it) }
    val hasService = goods.size < indexes.size
    return when {
        goods.isEmpty() -> "Services"
        !hasService -> goodsLabel(goods)
        else -> "${goodsLabel(goods)} & services"
    }
}
