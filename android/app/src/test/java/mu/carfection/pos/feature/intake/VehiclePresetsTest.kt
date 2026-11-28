package mu.carfection.pos.feature.intake

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class VehiclePresetsTest {
    @Test fun `every make with models is a preset make`() {
        assertTrue(VEHICLE_MODELS.keys.all { it in VEHICLE_MAKES })
    }

    @Test fun `typing a make lists its models`() {
        val toyota = suggestModels("toyota", "")
        assertTrue(toyota.containsAll(listOf("Vitz", "Yaris Cross", "Corolla Cross")))
        assertTrue(modelsFor("Toyota").containsAll(listOf("Vitz", "Yaris Cross", "Corolla Cross")))
        assertEquals(modelsFor("Land Rover"), modelsFor("land rover"))
    }

    @Test fun `model suggestions narrow as the customer types`() {
        assertEquals(listOf("Corolla", "Corolla Cross"), suggestModels("Toyota", "coro"))
        assertEquals(listOf("Yaris Cross", "Corolla Cross"), suggestModels("Toyota", "cross"))
        assertEquals(listOf("Corolla Cross"), suggestModels("Toyota", "corollacr"))
        // A year in the box is not part of the model name.
        assertEquals(listOf("Vitz"), suggestModels("Toyota", "vit 2019"))
    }

    @Test fun `nothing offered once the box already names a model or make`() {
        assertEquals(emptyList<String>(), suggestModels("Toyota", "Vitz"))
        assertEquals(emptyList<String>(), suggestMakes("Toyota"))
        assertEquals(emptyList<String>(), suggestModels("Unknown", ""))
    }

    @Test fun `make suggestions match the start of any word`() {
        assertEquals(listOf("Toyota"), suggestMakes("toy"))
        assertTrue("Land Rover" in suggestMakes("rov"))
    }
}
