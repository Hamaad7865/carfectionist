package mu.carfection.pos.feature.intake

import mu.carfection.pos.core.data.IntakeItem
import mu.carfection.pos.core.database.ProductEntity
import mu.carfection.pos.core.money.CARWASH_MAX_PCT
import mu.carfection.pos.core.money.DEFAULT_POLICIES
import mu.carfection.pos.core.money.DocDiscountTotals
import mu.carfection.pos.core.money.DocLineIn
import mu.carfection.pos.core.money.PolicyDefaults
import mu.carfection.pos.core.money.computeDocTotals
import mu.carfection.pos.core.money.policyOf
import mu.carfection.pos.core.network.CompanyDto
import mu.carfection.pos.feature.quote.QuoteLine
import mu.carfection.pos.feature.quote.lineCompanyId
import mu.carfection.pos.feature.quote.quoteLine

// The tyre intake prices the visit (owner, 2026-11-28): the four main services are ticked,
// tyres and any other service are added from the catalogue, and "Start quotation" opens a
// quote that already carries those lines. Everything here is shared by the intake's running
// total and the quote builder, so the figure shown at intake is the figure on the quote.

/**
 * Words that find each main service's catalogue item. The catalogue has no code for them,
 * so the name decides; the shortest match wins ("Wheel balancing" over "Wheel balancing kit").
 * Fitting prices a tyre replacement.
 */
private val SERVICE_KEYWORDS = mapOf(
    TyreIntakeService.REPLACEMENT to listOf("fitting"),
    TyreIntakeService.PUNCTURE to listOf("puncture"),
    TyreIntakeService.BALANCING to listOf("balanc"),
    TyreIntakeService.ALIGNMENT to listOf("alignment", "align"),
)

/** The catalogue service that prices [service], or null when the shop has none. */
fun serviceProductFor(service: TyreIntakeService, products: List<ProductEntity>): ProductEntity? =
    SERVICE_KEYWORDS.getValue(service).firstNotNullOfOrNull { key ->
        products.filter { it.kind == "service" && it.name.contains(key, ignoreCase = true) }.minByOrNull { it.name.length }
    }

/** A service charged per tyre or per wheel ("Tyre fitting (per tyre)") is counted per wheel. */
fun isPerWheel(p: ProductEntity) =
    p.name.contains("per tyre", true) || p.name.contains("per wheel", true) || p.name.contains("/tyre", true) || p.name.contains("/wheel", true)

/** One row of the intake's quote: a ticked main service ([service] set) or a picked extra. */
data class IntakeRow(
    val service: TyreIntakeService?,
    val product: ProductEntity?, // null: a ticked service the catalogue has no price for
    val qty: Int,
) {
    val name: String get() = product?.name ?: service?.label.orEmpty()
}

/** The wheels a per-wheel service is charged for: the tyres being fitted, else the axle picked. */
fun intakeWheels(s: IntakeState): Int =
    if (TyreIntakeService.REPLACEMENT in s.tyreServices) s.tyreQuantity else s.wheelPosition.defaultTyreQuantity

/** Tyres first, then the ticked services in tile order, then the extra services. */
fun intakeRows(s: IntakeState, products: List<ProductEntity>): List<IntakeRow> {
    val byId = products.associateBy { it.id }
    val extras = s.extras.mapNotNull { e -> byId[e.productId]?.let { IntakeRow(null, it, e.qty) } }
    val main = TyreIntakeService.entries.filter { it in s.tyreServices }.map { svc ->
        val p = serviceProductFor(svc, products)
        IntakeRow(svc, p, s.serviceQty[svc] ?: if (p != null && isPerWheel(p)) intakeWheels(s) else 1)
    }
    return extras.filter { it.product?.kind != "service" } + main + extras.filter { it.product?.kind == "service" }
}

/** What goes on the quote: every priced row, the same item twice merged into one line. */
fun intakeItems(rows: List<IntakeRow>): List<IntakeItem> =
    rows.mapNotNull { r -> r.product?.let { IntakeItem(it.id, r.qty) } }
        .groupBy { it.productId }.map { (id, xs) -> IntakeItem(id, xs.sumOf { it.qty }) }

/** The shop's pricing rules a line is built with — the quote builder's own. */
data class IntakePricing(
    val inclVat: Boolean = false,
    val carwashPct: Double = CARWASH_MAX_PCT.toDouble(),
    val policyDefaults: PolicyDefaults = DEFAULT_POLICIES,
    val companies: List<CompanyDto> = emptyList(),
)

/** [items] as quote lines, built exactly as the builder's own "add product" builds one. */
fun intakeQuoteLines(items: List<IntakeItem>, products: List<ProductEntity>, pricing: IntakePricing): List<QuoteLine> {
    val byId = products.associateBy { it.id }
    return items.mapNotNull { item ->
        val p = byId[item.productId] ?: return@mapNotNull null
        quoteLine(
            p.id, p.name, p.sellingPriceCents, p.vatRatePct, qty = item.qty, gross = pricing.inclVat,
            discountPolicy = policyOf(p.discountPolicy, p.kind, pricing.policyDefaults),
            carwashPct = pricing.carwashPct, policyDefaults = pricing.policyDefaults, priceInclusive = p.priceInclusive,
        )
    }
}

/**
 * The quote's figures for [lines] before any discount. At a two-company shop a line sold by
 * the non-VAT company carries no VAT, exactly as the quote builder and the database treat it.
 */
fun intakeTotals(lines: List<QuoteLine>, products: List<ProductEntity>, companies: List<CompanyDto>): DocDiscountTotals {
    val productCompany = products.associate { it.id to it.legalEntityId }
    return computeDocTotals(
        lines.map { l ->
            val company = lineCompanyId(l.productId, productCompany, companies, own = l.companyId)?.let { id -> companies.firstOrNull { it.id == id } }
            DocLineIn(
                qty = l.qty.toDouble(), unitCents = l.unitCents, discountKind = "percent", discountPct = 0.0,
                discountAmtInclCents = 0L,
                vatRatePct = if (companies.size > 1 && company?.vatRegistered == false) 0.0 else l.vatRate,
                priceInclusive = l.priceInclusive,
            )
        },
        orderKind = null, orderPct = 0.0, orderAmtInclCents = 0L,
    )
}

/** One of [p] as the quote prices it (VAT and the company's VAT status included). */
fun intakeUnitCents(p: ProductEntity, pricing: IntakePricing): Long =
    intakeTotals(intakeQuoteLines(listOf(IntakeItem(p.id, 1)), listOf(p), pricing), listOf(p), pricing.companies).totalCents
