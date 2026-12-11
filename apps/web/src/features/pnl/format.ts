import { formatMUR } from "@/lib/money";

/** "+Rs 1,200.00" / "-Rs 300.00": for a change, never for a balance. */
export function signedMUR(cents: number): string {
  if (cents === 0) return formatMUR(0);
  return `${cents > 0 ? "+" : "-"}${formatMUR(Math.abs(cents))}`;
}

export function pctLabel(value: number | null, digits = 1): string {
  return value == null ? "-" : `${value.toFixed(digits)}%`;
}

export function signedPct(value: number | null): string {
  return value == null ? "" : `${value > 0 ? "+" : ""}${value.toFixed(1)}%`;
}
