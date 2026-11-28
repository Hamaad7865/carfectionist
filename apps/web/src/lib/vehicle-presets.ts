// Vehicle presets — quick-pick values so staff don't retype the common ones. Every field
// stays free text; these only seed a datalist (web) / chip row (tablet). Kept in step with
// the tablet's lists in android/.../feature/intake/VehiclePresets.kt (VEHICLE_* vals).

/** Body type — a detailing shop prices/plans by shape (a 4x4/SUV takes more than a sedan). */
export const VEHICLE_CATEGORIES = [
  "SUV",
  "Sedan",
  "Hatchback",
  "Pickup",
  "4x4",
  "Van",
  "MPV",
  "Coupe",
  "Convertible",
  "Motorcycle",
  "Other",
] as const;

/** Common makes in Mauritius — Japanese/Korean heavy, a few European + Indian. */
export const VEHICLE_MAKES = [
  "Toyota",
  "Nissan",
  "Honda",
  "Hyundai",
  "Kia",
  "Suzuki",
  "Mitsubishi",
  "Mazda",
  "BMW",
  "Mercedes-Benz",
  "Audi",
  "Volkswagen",
  "Ford",
  "Peugeot",
  "Renault",
  "Land Rover",
  "Jeep",
  "Isuzu",
  "Mahindra",
  "Volvo",
  "Lexus",
  "MG",
  "BYD",
  "Chery",
] as const;

export const VEHICLE_COLORS = [
  "Black",
  "White",
  "Silver",
  "Grey",
  "Blue",
  "Red",
  "Green",
  "Beige",
  "Gold",
  "Brown",
  "Maroon",
  "Orange",
  "Yellow",
] as const;

/**
 * Common models per make, so "Toyota" offers Vitz, Yaris Cross, Corolla Cross… Suggestions
 * only — the model stays free text. Same list as the tablet's VEHICLE_MODELS.
 */
export const VEHICLE_MODELS: Record<string, readonly string[]> = {
  "Toyota": ["Vitz", "Yaris", "Yaris Cross", "Aqua", "Passo", "Starlet", "Belta", "Corolla", "Corolla Cross", "Axio", "Fielder", "Prius", "Camry", "C-HR", "Raize", "Rush", "RAV4", "Urban Cruiser", "Fortuner", "Hilux", "Land Cruiser", "Land Cruiser Prado", "Hiace"],
  "Nissan": ["March", "Note", "Tiida", "Sunny", "Almera", "Sylphy", "Leaf", "Juke", "Kicks", "Magnite", "Qashqai", "X-Trail", "Serena", "Navara", "NP300", "Patrol"],
  "Honda": ["Fit", "Jazz", "City", "Grace", "Civic", "Accord", "Freed", "Vezel", "HR-V", "WR-V", "BR-V", "CR-V"],
  "Hyundai": ["i10", "Grand i10", "i20", "Accent", "Elantra", "Venue", "Creta", "Kona", "Tucson", "Santa Fe", "Ioniq 5", "H-1"],
  "Kia": ["Picanto", "Rio", "Pegas", "Soluto", "Cerato", "Stonic", "Sonet", "Seltos", "Sportage", "Sorento", "Niro", "Carnival", "EV6"],
  "Suzuki": ["Alto", "Celerio", "Swift", "Dzire", "Baleno", "Ignis", "Ciaz", "Fronx", "Vitara", "Grand Vitara", "S-Cross", "Jimny", "Ertiga", "XL7", "Super Carry"],
  "Mitsubishi": ["Mirage", "Attrage", "Xpander", "ASX", "Eclipse Cross", "Outlander", "Pajero", "Pajero Sport", "L200", "Triton"],
  "Mazda": ["Mazda2", "Demio", "Mazda3", "Axela", "Mazda6", "CX-3", "CX-30", "CX-5", "CX-60", "BT-50"],
  "BMW": ["1 Series", "2 Series", "3 Series", "4 Series", "5 Series", "X1", "X3", "X5", "i4", "iX"],
  "Mercedes-Benz": ["A-Class", "B-Class", "C-Class", "E-Class", "CLA", "GLA", "GLB", "GLC", "GLE", "Vito", "Sprinter"],
  "Audi": ["A1", "A3", "A4", "A6", "Q2", "Q3", "Q5", "Q7", "e-tron"],
  "Volkswagen": ["Polo", "Golf", "Jetta", "Passat", "T-Cross", "T-Roc", "Tiguan", "Touareg", "ID.4", "Amarok"],
  "Ford": ["Fiesta", "Focus", "EcoSport", "Puma", "Kuga", "Everest", "Ranger", "Transit"],
  "Peugeot": ["108", "208", "2008", "301", "308", "3008", "508", "5008", "Partner"],
  "Renault": ["Kwid", "Clio", "Sandero", "Logan", "Captur", "Duster", "Koleos", "Kangoo"],
  "Land Rover": ["Defender", "Discovery", "Discovery Sport", "Range Rover", "Range Rover Sport", "Range Rover Evoque", "Range Rover Velar"],
  "Jeep": ["Renegade", "Compass", "Cherokee", "Grand Cherokee", "Wrangler"],
  "Isuzu": ["D-Max", "MU-X"],
  "Mahindra": ["KUV100", "XUV300", "XUV500", "XUV700", "Scorpio", "Thar", "Pik Up"],
  "Volvo": ["V40", "S60", "XC40", "XC60", "XC90"],
  "Lexus": ["CT", "IS", "ES", "UX", "NX", "RX", "LX"],
  "MG": ["MG3", "MG5", "MG4", "ZS", "HS"],
  "BYD": ["Dolphin", "Atto 3", "Seal"],
  "Chery": ["Tiggo 4", "Tiggo 7", "Tiggo 8"],
};

/** The preset models for a make, whatever its spelling or case ("land rover"), or none. */
export function modelsFor(make: string): readonly string[] {
  const key = make.trim().replace(/[\s-]/g, "").toLowerCase();
  if (!key) return [];
  const hit = Object.keys(VEHICLE_MODELS).find((k) => k.replace(/[\s-]/g, "").toLowerCase() === key);
  return hit ? VEHICLE_MODELS[hit] : [];
}
