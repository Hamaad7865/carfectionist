"use client";

import { motion, useReducedMotion } from "framer-motion";
import { marginBar } from "@/lib/invoice-reader/review-math";
import { cn } from "@/lib/utils";

/**
 * Margin after the new cost, drawn as a bar with a tick at the shop's target margin.
 * Under target the bar turns amber; the words next to it say so, colour is never the only cue.
 */
export function MarginBar({
  marginPct,
  targetPct,
  className,
}: {
  marginPct: number | null;
  targetPct: number;
  className?: string;
}) {
  const reduce = useReducedMotion();
  const { fillPct, tickPct } = marginBar(marginPct, targetPct);
  const below = marginPct != null && marginPct < targetPct;
  if (marginPct == null) return <span className="text-[12px] text-muted">No selling price</span>;
  return (
    <div className={className}>
      <div className="flex items-baseline gap-2">
        <span className={cn("num text-[14px] font-semibold", below ? "text-warn-ink" : "text-ink")}>
          {marginPct.toFixed(1)}%
        </span>
        <span className={cn("whitespace-nowrap text-[11.5px] font-bold", below ? "text-warn-ink" : "text-good-ink")}>
          {below ? "below target" : "healthy"}
        </span>
      </div>
      <div
        role="img"
        aria-label={`Margin ${marginPct.toFixed(1)} percent against a ${targetPct.toFixed(0)} percent target`}
        className="relative mt-2 h-1.5 rounded-full bg-band"
      >
        <motion.div
          className={cn("absolute inset-y-0 left-0 rounded-full", below ? "bg-amber" : "bg-mint")}
          initial={false}
          animate={{ width: `${fillPct}%` }}
          transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 220, damping: 28 }}
        />
        <span
          aria-hidden
          className="absolute -top-[3px] h-3 w-0.5 rounded bg-ink"
          style={{ left: `${tickPct}%` }}
        />
      </div>
    </div>
  );
}
