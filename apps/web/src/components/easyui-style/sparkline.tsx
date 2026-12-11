import { cn } from "@/lib/utils";

/** A tiny line of a product's cost over time. Colour says rising (amber) or falling (green); the numbers sit next to it. */
export function Sparkline({ values, className }: { values: number[]; className?: string }) {
  if (values.length < 2) return null;
  const w = 80;
  const h = 24;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const pts = values.map((v, i) => `${((i / (values.length - 1)) * (w - 4) + 2).toFixed(1)},${(h - 3 - ((v - min) / span) * (h - 6)).toFixed(1)}`).join(" ");
  const rising = values[values.length - 1] > values[0];
  return (
    <svg viewBox={`0 0 ${w} ${h}`} width={w} height={h} className={cn("shrink-0", className)} aria-hidden>
      <polyline points={pts} fill="none" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className={rising ? "stroke-amber" : "stroke-mint"} />
    </svg>
  );
}
