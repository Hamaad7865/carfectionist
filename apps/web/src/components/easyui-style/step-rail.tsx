"use client";

import { Check } from "lucide-react";
import { motion, useReducedMotion } from "framer-motion";
import { cn } from "@/lib/utils";

/**
 * "1 Scan - 2 Check - 3 Confirm". Finished steps turn green with a tick, the current one is
 * filled, the rest are outlined. The connector between two steps fills as you move on.
 */
export function StepRail({ steps, current, className }: { steps: string[]; current: number; className?: string }) {
  const reduce = useReducedMotion();
  return (
    <ol aria-label="Progress" className={cn("flex items-center gap-2.5 text-[13px] font-bold", className)}>
      {steps.map((label, i) => {
        const done = i < current;
        const active = i === current;
        return (
          <li key={label} aria-current={active ? "step" : undefined} className="flex items-center gap-2.5">
            <span className={cn("inline-flex items-center gap-2", done ? "text-good-ink" : active ? "text-link" : "text-muted")}>
              <span
                aria-hidden
                className={cn(
                  "inline-flex size-[26px] items-center justify-center rounded-full text-[12px] transition-colors",
                  done && "bg-mint text-white",
                  active && "bg-link text-card shadow-[0_0_0_4px_color-mix(in_oklab,var(--color-link)_22%,transparent)]",
                  !done && !active && "border-2 border-line-2 text-muted",
                )}
              >
                {done ? <Check size={14} strokeWidth={3} /> : i + 1}
              </span>
              <span>
                {label}
                <span className="sr-only">{done ? " (done)" : active ? " (current step)" : ""}</span>
              </span>
            </span>
            {i < steps.length - 1 && (
              <span aria-hidden className="relative h-0.5 w-7 overflow-hidden rounded bg-line-2 sm:w-9">
                <motion.span
                  className="absolute inset-y-0 left-0 bg-mint"
                  initial={false}
                  animate={{ width: done ? "100%" : "0%" }}
                  transition={reduce ? { duration: 0 } : { duration: 0.4, ease: [0.32, 0.72, 0, 1] }}
                />
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}
