// Pricing step after a supplier bill: which products would fall under the shop's target margin at their
// new cost, and what selling price would bring them back. Pure maths, all in VAT-EXCLUSIVE terms (the shop
// stores selling_price ex-VAT; a product flagged price_includes_vat stores the gross figure instead, which
// storedPrice() converts back).

export type RoundingStep = 1 | 5 | 10 | 50 | 100;
export const ROUNDING_STEPS: RoundingStep[] = [1, 5, 10, 50, 100];

/** A sensible default rounding step for a price: small items round to Rs 5, bigger ones to 10, 50, 100. */
export function defaultStep(priceExVat: number): RoundingStep {
  if (priceExVat < 100) return 5;
  if (priceExVat < 1_000) return 10;
  if (priceExVat < 10_000) return 50;
  return 100;
}

/** Round UP to the step, so rounding never undoes the margin. Works in cents to avoid float drift. */
export function roundUpToStep(priceExVat: number, step: RoundingStep): number {
  const cents = Math.round(priceExVat * 100);
  const stepCents = step * 100;
  const rounded = (Math.ceil(cents / stepCents - 1e-9) * stepCents) / 100;
  return rounded === 0 ? 0 : rounded; // never -0
}

/** The ex-VAT price that gives exactly this margin on this cost; null for a margin of 100% or more. */
export function priceForMargin(cost: number, targetMarginPct: number): number | null {
  if (!(targetMarginPct >= 0) || targetMarginPct >= 100) return null;
  return cost / (1 - targetMarginPct / 100);
}

export interface PriceSuggestionInput {
  productId: string;
  name: string;
  /** Cost after the bill (what the catalogue will say once the cost update is applied). */
  newCost: number;
  /** Current selling price, ex-VAT. */
  currentPriceExVat: number;
  targetMarginPct: number;
  /** Rounding step the person picked; defaults by price size. */
  step?: RoundingStep;
  /** VAT rate when the product STORES a VAT-inclusive (gross) price: the rounding is then done on the shelf price. */
  inclusiveVatPct?: number | null;
}

export interface PriceSuggestion {
  productId: string;
  name: string;
  newCost: number;
  currentPriceExVat: number;
  currentMarginPct: number | null;
  /** The rounded price that meets the target; never below the current price. */
  suggestedPriceExVat: number;
  suggestedMarginPct: number;
  /** For a gross-priced product: the rounded shelf (VAT-inclusive) price that will be stored. */
  suggestedStoredGross: number | null;
  step: RoundingStep;
  /** How much the price goes up, in rupees ex-VAT. */
  increase: number;
}

const marginOf = (price: number, cost: number): number => Math.round(((price - cost) / price) * 10_000) / 100;

/**
 * Returns a suggestion only when the margin at the NEW cost is under the target. A product with no selling
 * price (0) or a cost of 0 is skipped: there is nothing sound to suggest.
 */
export function suggestPrice(input: PriceSuggestionInput): PriceSuggestion | null {
  const { newCost, currentPriceExVat: price, targetMarginPct } = input;
  if (!(price > 0) || !(newCost > 0)) return null;
  const currentMargin = marginOf(price, newCost);
  if (currentMargin >= targetMarginPct) return null;
  const exact = priceForMargin(newCost, targetMarginPct);
  if (exact == null) return null;
  const gross = input.inclusiveVatPct != null ? 1 + input.inclusiveVatPct / 100 : null;
  const step = input.step ?? defaultStep(gross ? exact * gross : exact);
  // a product that stores the shelf price is rounded ON the shelf price (Rs 1,000, not Rs 1,000.50)
  const suggestedStoredGross = gross ? roundUpToStep(exact * gross, step) : null;
  let suggested = gross ? Math.round((suggestedStoredGross! / gross) * 100) / 100 : roundUpToStep(exact, step);
  if (suggested < price) suggested = price; // never suggest lowering a price here
  return {
    productId: input.productId,
    name: input.name,
    newCost,
    currentPriceExVat: price,
    currentMarginPct: currentMargin,
    suggestedPriceExVat: suggested,
    suggestedMarginPct: marginOf(gross ? suggestedStoredGross! / gross : suggested, newCost),
    suggestedStoredGross,
    step,
    increase: Math.round((suggested - price) * 100) / 100,
  };
}

/** What to write into products.selling_price for an ex-VAT price: the gross figure for a VAT-inclusive product. */
export function storedPrice(priceExVat: number, includesVat: boolean, vatRatePct: number): number {
  if (!includesVat) return Math.round(priceExVat * 100) / 100;
  return Math.round(priceExVat * (1 + vatRatePct / 100) * 100) / 100;
}

/** The shelf price a customer sees: gross when the shop quotes VAT-inclusive, else the ex-VAT price. */
export function shelfPrice(priceExVat: number, shopQuotesInclusive: boolean, vatRatePct: number): number {
  return shopQuotesInclusive ? Math.round(priceExVat * (1 + vatRatePct / 100) * 100) / 100 : priceExVat;
}

/**
 * The price printed on a shelf tag for a product, from what the catalogue stores:
 *  - a VAT-inclusive product stores the gross figure: that is the shelf price;
 *  - otherwise the stored figure is ex-VAT, grossed up when the shop quotes VAT-inclusive.
 */
export function shelfFromStored(stored: number, includesVat: boolean, shopQuotesInclusive: boolean, vatRatePct: number): number {
  if (includesVat) return stored;
  return shelfPrice(stored, shopQuotesInclusive, vatRatePct);
}

/* ── the pricing step's rows ───────────────────────────────────────────── */

export interface PriceLineInput {
  productId: string;
  name: string;
  /** The cost the catalogue will carry once the bill's cost update is applied. */
  newCost: number;
  currentPriceExVat: number;
  inclusiveVatPct?: number | null;
}

export interface PriceOverride {
  on?: boolean;
  step?: RoundingStep;
  /** What the person typed for the new ex-VAT price (rupees). */
  priceText?: string;
  /** The cost the person was looking at when they typed: a changed cost makes the typed price stale. */
  atCost?: number;
}

export interface PriceRow extends PriceSuggestion {
  on: boolean;
  /** The price that will be written if the row is on: the typed one when valid, else the suggestion. */
  chosenPriceExVat: number;
  /** For a gross-priced product: the shelf price to store; null otherwise. */
  chosenStoredGross: number | null;
  inclusiveVatPct: number | null;
  chosenMarginPct: number;
  typedInvalid: boolean;
}

/** One row per product that falls under the target at its new cost, with the person's choices applied. */
export function buildPriceRows(lines: PriceLineInput[], targetMarginPct: number, overrides: Record<string, PriceOverride>): PriceRow[] {
  const seen = new Set<string>();
  const rows: PriceRow[] = [];
  for (const line of lines) {
    if (seen.has(line.productId)) continue;
    seen.add(line.productId);
    // a step or typed price chosen for an OLDER cost no longer applies once the cost has changed
    const stale = overrides[line.productId]?.atCost != null && Math.abs((overrides[line.productId]?.atCost ?? 0) - line.newCost) > 1e-9;
    const o = stale ? { on: overrides[line.productId]?.on } : (overrides[line.productId] ?? {});
    const s = suggestPrice({ ...line, targetMarginPct, step: o.step });
    if (!s) continue;
    const vat = line.inclusiveVatPct ?? null;
    const gross = vat != null ? 1 + vat / 100 : null;
    const typed = !("priceText" in o) || o.priceText == null || o.priceText.trim() === "" ? null : Number(o.priceText.replace(/[,\s]/g, ""));
    const typedOk = typed != null && Number.isFinite(typed) && typed > 0;
    // for a gross-priced product the person types (and sees) the shelf price
    const chosenStoredGross = gross ? (typedOk ? Math.round(typed * 100) / 100 : s.suggestedStoredGross) : null;
    const chosen = gross ? Math.round((chosenStoredGross! / gross) * 100) / 100 : typedOk ? Math.round(typed * 100) / 100 : s.suggestedPriceExVat;
    rows.push({
      ...s,
      on: o.on ?? true,
      chosenPriceExVat: chosen,
      chosenStoredGross,
      inclusiveVatPct: vat,
      chosenMarginPct: marginOf(gross ? chosenStoredGross! / gross : chosen, s.newCost),
      typedInvalid: typed != null && !typedOk,
    });
  }
  return rows;
}
