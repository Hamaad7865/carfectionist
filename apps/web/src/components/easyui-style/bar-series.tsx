"use client";

import { motion, useReducedMotion } from "framer-motion";
import { formatMUR } from "@/lib/money";
import { cn } from "@/lib/utils";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export interface Bar {
  label: string;
  cents: number;
}

/** Month by month bars. Every value is also printed under the chart in a table, so it never depends on the picture. */
export function BarSeries({ bars, className }: { bars: Bar[]; className?: string }) {
  const reduce = useReducedMotion();
  const max = Math.max(1, ...bars.map((b) => Math.abs(b.cents)));
  return (
    <div className={className}>
      <div className="flex h-40 items-end gap-1.5 sm:gap-2" role="img" aria-label={`Spend by month: ${bars.map((b) => `${b.label} ${formatMUR(b.cents)}`).join(", ")}`}>
        {bars.map((b, i) => (
          <div key={b.label} className="flex h-full min-w-0 flex-1 flex-col justify-end" title={`${b.label}: ${formatMUR(b.cents)}`}>
            <motion.div
              className={cn("w-full rounded-t-md", b.cents < 0 ? "bg-rose" : "bg-brand")}
              initial={reduce ? false : { height: 0 }}
              animate={{ height: `${Math.max(b.cents === 0 ? 0 : 3, (Math.abs(b.cents) / max) * 100)}%` }}
              transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 170, damping: 24, delay: i * 0.03 }}
            />
          </div>
        ))}
      </div>
      <div className="mt-1.5 flex gap-1.5 sm:gap-2" aria-hidden>
        {bars.map((b) => (
          <span key={b.label} className="min-w-0 flex-1 truncate text-center text-[10.5px] text-muted">{MONTHS[Number(b.label.slice(5, 7)) - 1] ?? b.label}</span>
        ))}
      </div>
    </div>
  );
}
