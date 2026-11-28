package mu.carfection.pos.feature.intake

// Vehicle presets — quick-pick chips so staff don't retype the common values. Every field
// stays free text; these only seed the chip rows. Kept in step with the web's lists in
// apps/web/src/lib/vehicle-presets.ts.

/** Body type — a detailing shop prices/plans by shape (a 4x4/SUV takes more than a sedan). */
val VEHICLE_CATEGORIES = listOf(
    "SUV", "Sedan", "Hatchback", "Pickup", "4x4", "Van", "MPV", "Coupe", "Convertible", "Motorcycle", "Other",
)

/** Common makes in Mauritius — Japanese/Korean heavy, a few European + Indian. */
val VEHICLE_MAKES = listOf(
    "Toyota", "Nissan", "Honda", "Hyundai", "Kia", "Suzuki", "Mitsubishi", "Mazda",
    "BMW", "Mercedes-Benz", "Audi", "Volkswagen", "Ford", "Peugeot", "Renault",
    "Land Rover", "Jeep", "Isuzu", "Mahindra", "Volvo", "Lexus", "MG", "BYD", "Chery",
)

val VEHICLE_COLORS = listOf(
    "Black", "White", "Silver", "Grey", "Blue", "Red", "Green", "Beige", "Gold", "Brown", "Maroon", "Orange", "Yellow",
)

/**
 * The models people actually drive here, per make, so a customer filling the intake types
 * "Toyota" and taps Vitz / Yaris Cross / Corolla Cross instead of spelling it. Still only a
 * suggestion: anything typed is kept. Same list as apps/web/src/lib/vehicle-presets.ts.
 */
val VEHICLE_MODELS: Map<String, List<String>> = mapOf(
    "Toyota" to listOf("Vitz", "Yaris", "Yaris Cross", "Aqua", "Passo", "Starlet", "Belta", "Corolla", "Corolla Cross", "Axio", "Fielder", "Prius", "Camry", "C-HR", "Raize", "Rush", "RAV4", "Urban Cruiser", "Fortuner", "Hilux", "Land Cruiser", "Land Cruiser Prado", "Hiace"),
    "Nissan" to listOf("March", "Note", "Tiida", "Sunny", "Almera", "Sylphy", "Leaf", "Juke", "Kicks", "Magnite", "Qashqai", "X-Trail", "Serena", "Navara", "NP300", "Patrol"),
    "Honda" to listOf("Fit", "Jazz", "City", "Grace", "Civic", "Accord", "Freed", "Vezel", "HR-V", "WR-V", "BR-V", "CR-V"),
    "Hyundai" to listOf("i10", "Grand i10", "i20", "Accent", "Elantra", "Venue", "Creta", "Kona", "Tucson", "Santa Fe", "Ioniq 5", "H-1"),
    "Kia" to listOf("Picanto", "Rio", "Pegas", "Soluto", "Cerato", "Stonic", "Sonet", "Seltos", "Sportage", "Sorento", "Niro", "Carnival", "EV6"),
    "Suzuki" to listOf("Alto", "Celerio", "Swift", "Dzire", "Baleno", "Ignis", "Ciaz", "Fronx", "Vitara", "Grand Vitara", "S-Cross", "Jimny", "Ertiga", "XL7", "Super Carry"),
    "Mitsubishi" to listOf("Mirage", "Attrage", "Xpander", "ASX", "Eclipse Cross", "Outlander", "Pajero", "Pajero Sport", "L200", "Triton"),
    "Mazda" to listOf("Mazda2", "Demio", "Mazda3", "Axela", "Mazda6", "CX-3", "CX-30", "CX-5", "CX-60", "BT-50"),
    "BMW" to listOf("1 Series", "2 Series", "3 Series", "4 Series", "5 Series", "X1", "X3", "X5", "i4", "iX"),
    "Mercedes-Benz" to listOf("A-Class", "B-Class", "C-Class", "E-Class", "CLA", "GLA", "GLB", "GLC", "GLE", "Vito", "Sprinter"),
    "Audi" to listOf("A1", "A3", "A4", "A6", "Q2", "Q3", "Q5", "Q7", "e-tron"),
    "Volkswagen" to listOf("Polo", "Golf", "Jetta", "Passat", "T-Cross", "T-Roc", "Tiguan", "Touareg", "ID.4", "Amarok"),
    "Ford" to listOf("Fiesta", "Focus", "EcoSport", "Puma", "Kuga", "Everest", "Ranger", "Transit"),
    "Peugeot" to listOf("108", "208", "2008", "301", "308", "3008", "508", "5008", "Partner"),
    "Renault" to listOf("Kwid", "Clio", "Sandero", "Logan", "Captur", "Duster", "Koleos", "Kangoo"),
    "Land Rover" to listOf("Defender", "Discovery", "Discovery Sport", "Range Rover", "Range Rover Sport", "Range Rover Evoque", "Range Rover Velar"),
    "Jeep" to listOf("Renegade", "Compass", "Cherokee", "Grand Cherokee", "Wrangler"),
    "Isuzu" to listOf("D-Max", "MU-X"),
    "Mahindra" to listOf("KUV100", "XUV300", "XUV500", "XUV700", "Scorpio", "Thar", "Pik Up"),
    "Volvo" to listOf("V40", "S60", "XC40", "XC60", "XC90"),
    "Lexus" to listOf("CT", "IS", "ES", "UX", "NX", "RX", "LX"),
    "MG" to listOf("MG3", "MG5", "MG4", "ZS", "HS"),
    "BYD" to listOf("Dolphin", "Atto 3", "Seal"),
    "Chery" to listOf("Tiggo 4", "Tiggo 7", "Tiggo 8"),
)

/** The preset make [typed] names, ignoring case and spacing ("land rover" → "Land Rover"). */
fun presetMake(typed: String): String? {
    val key = typed.trim().replace(" ", "").replace("-", "")
    if (key.isEmpty()) return null
    return VEHICLE_MAKES.firstOrNull { it.replace(" ", "").replace("-", "").equals(key, true) }
}

/** Makes starting with what has been typed — empty once it already names one exactly. */
fun suggestMakes(typed: String, limit: Int = 8): List<String> {
    val q = typed.trim()
    if (q.isEmpty() || presetMake(q) != null) return emptyList()
    return VEHICLE_MAKES.filter { it.startsWith(q, true) || it.split(' ', '-').any { w -> w.startsWith(q, true) } }.take(limit)
}

/** Every preset model of [make] (any spelling of a preset make), or none. */
fun modelsFor(make: String): List<String> = presetMake(make)?.let { VEHICLE_MODELS[it] }.orEmpty()

/**
 * Models of [make] matching the model box. The box also holds the year ("Yaris · 2020"), so
 * only its words are matched; nothing is offered once it already names one of them.
 */
fun suggestModels(make: String, typed: String, limit: Int = 10): List<String> {
    val all = modelsFor(make)
    val q = typed.substringBefore('·').replace(Regex("""\b(19|20)\d{2}\b"""), "").trim()
    if (all.any { it.equals(q, true) }) return emptyList()
    if (q.isEmpty()) return all.take(limit)
    val key = q.replace(" ", "").replace("-", "")
    return all.filter { m ->
        val flat = m.replace(" ", "").replace("-", "")
        flat.startsWith(key, true) || m.split(' ', '-').any { it.startsWith(q, true) }
    }.take(limit)
}
