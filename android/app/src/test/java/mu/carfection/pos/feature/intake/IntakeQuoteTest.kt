package mu.carfection.pos.feature.intake

import mu.carfection.pos.core.data.IntakeItem
import mu.carfection.pos.core.database.ProductEntity
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class IntakeQuoteTest {
    private fun product(id: String, name: String, kind: String, cents: Long, width: Int? = null) = ProductEntity(
        id = id, name = name, kind = kind, sellingPriceCents = cents, vatRatePct = 15.0, barcode = null,
        isStocked = kind != "service", category = null, lowStockThreshold = null,
        tyreWidth = width, tyreProfile = width?.let { 65 }, tyreRim = width?.let { 14.0 },
    )

    // The tyre sandbox's catalogue, as it is: no puncture repair item.
    private val catalogue = listOf(
        product("fit", "Tyre fitting (per tyre)", "service", 25000),
        product("bal", "Wheel balancing (per wheel)", "service", 20000),
        product("ali", "Wheel alignment", "service", 80000),
        product("tyre", "Michelin Energy", "product", 300000, width = 185),
    )

    @Test fun `each main service finds its catalogue item, or none`() {
        assertEquals("fit", serviceProductFor(TyreIntakeService.REPLACEMENT, catalogue)?.id)
        assertEquals("bal", serviceProductFor(TyreIntakeService.BALANCING, catalogue)?.id)
        assertEquals("ali", serviceProductFor(TyreIntakeService.ALIGNMENT, catalogue)?.id)
        assertNull(serviceProductFor(TyreIntakeService.PUNCTURE, catalogue))
    }

    @Test fun `a tyre change prices tyres, fitting and balancing per tyre, alignment once`() {
        val s = IntakeState(
            tyreServices = setOf(TyreIntakeService.REPLACEMENT, TyreIntakeService.BALANCING, TyreIntakeService.ALIGNMENT),
            tyreQuantity = 2,
            extras = listOf(IntakeItem("tyre", 2)),
        )
        val rows = intakeRows(s, catalogue)
        assertEquals(listOf("tyre", "fit", "bal", "ali"), rows.map { it.product?.id })
        assertEquals(listOf(2, 2, 2, 1), rows.map { it.qty })
        assertEquals(listOf(IntakeItem("tyre", 2), IntakeItem("fit", 2), IntakeItem("bal", 2), IntakeItem("ali", 1)), intakeItems(rows))
    }

    @Test fun `balancing without a tyre change counts the axle picked`() {
        val s = IntakeState(tyreServices = setOf(TyreIntakeService.BALANCING), wheelPosition = WheelPosition.FRONT)
        assertEquals(2, intakeRows(s, catalogue).single().qty)
    }

    @Test fun `a quantity set by hand beats the wheel count`() {
        val s = IntakeState(
            tyreServices = setOf(TyreIntakeService.BALANCING, TyreIntakeService.ALIGNMENT),
            serviceQty = mapOf(TyreIntakeService.BALANCING to 3, TyreIntakeService.ALIGNMENT to 2),
        )
        assertEquals(listOf(IntakeItem("bal", 3), IntakeItem("ali", 2)), intakeItems(intakeRows(s, catalogue)))
    }

    @Test fun `an unpriced service stays on the list but not on the quote`() {
        val rows = intakeRows(IntakeState(tyreServices = setOf(TyreIntakeService.PUNCTURE)), catalogue)
        assertEquals("Puncture repair", rows.single().name)
        assertEquals(emptyList<IntakeItem>(), intakeItems(rows))
    }

    @Test fun `the same service ticked and picked is one line`() {
        val s = IntakeState(tyreServices = setOf(TyreIntakeService.ALIGNMENT), extras = listOf(IntakeItem("ali", 1)))
        assertEquals(listOf(IntakeItem("ali", 2)), intakeItems(intakeRows(s, catalogue)))
    }

    @Test fun `the total is the quote's figure, VAT on top of the net price`() {
        val lines = intakeQuoteLines(listOf(IntakeItem("tyre", 2), IntakeItem("ali", 1)), catalogue, IntakePricing())
        // (3,000 × 2 + 800) net + 15% VAT = Rs 7,820.
        assertEquals(782000L, intakeTotals(lines, catalogue, emptyList()).totalCents)
    }
}
