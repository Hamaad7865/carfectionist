/**
 * Integer-cents money core. All money in app code is integer cents (rupees × 100);
 * JS numbers are exact for integers well beyond any MUR amount. Rounding happens in
 * exactly one place — `roundHalfAwayFromZero` — to mirror Postgres `round(x, 2)`.
 * The database's generated columns are the ultimate authority; these helpers keep
 * the live UI in lock-step with them (pinned by docs/vat-test-vectors.json).
 */

export type Cents = number & { readonly __cents: unique symbol };

export const cents = (n: number): Cents => n as Cents;

/** Round to the nearest integer, ties away from zero (matches Postgres round()). */
export function roundHalfAwayFromZero(value: number): number {
  const r = Math.round(Math.abs(value));
  return value < 0 ? -r : r;
}

/**
 * round(num / den) on exact integers, ties away from zero — what Postgres round() gives on an
 * exact numeric. Use this wherever a percentage or a VAT extraction can land on a half cent:
 * `x * (1 - pct/100)` in floating point puts a true 1010.5 at 1010.4999… and rounds a cent low
 * (Rs 1.50 at 33% off came to Rs 1.15 here and Rs 1.16 on the invoice).
 */
export function roundRatio(num: bigint, den: bigint): number {
  const zero = BigInt(0);
  if (den === zero) throw new RangeError('roundRatio: zero denominator');
  const negative = (num < zero) !== (den < zero);
  const n = num < zero ? -num : num;
  const d = den < zero ? -den : den;
  const q = (n * BigInt(2) + d) / (BigInt(2) * d);
  return Number(negative ? -q : q);
}

/** A decimal with at most `places` decimals as an exact integer count of 10^-places units
 *  (qty is numeric(12,3), percentages and VAT rates numeric(5,2)). */
export function scaled(value: number, places: number): bigint {
  return BigInt(Math.round(value * 10 ** places));
}

export function rupeesToCents(rupees: number): Cents {
  return cents(roundHalfAwayFromZero(rupees * 100));
}

export function centsToRupees(value: number): number {
  return value / 100;
}
