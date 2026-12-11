"use client";

import { useEffect } from "react";
import { animate, motion, useMotionValue, useReducedMotion, useTransform } from "framer-motion";
import { formatMUR } from "@/lib/money";

/**
 * An amount that counts up from nothing when the page opens. The real figure is in the page from the start
 * (and read out to screen readers), so nothing depends on the animation; with reduced motion it just shows.
 */
export function CountUp({ cents, className }: { cents: number; className?: string }) {
  const reduce = useReducedMotion();
  const value = useMotionValue(cents);
  const text = useTransform(value, (v) => formatMUR(Math.round(v)));
  useEffect(() => {
    if (reduce) {
      value.set(cents);
      return;
    }
    value.set(0);
    const run = animate(value, cents, { duration: 1.4, ease: [0.23, 1, 0.32, 1] });
    return () => run.stop();
  }, [cents, reduce, value]);
  return (
    <span className={className}>
      <span className="sr-only">{formatMUR(cents)}</span>
      <motion.span aria-hidden>{text}</motion.span>
    </span>
  );
}
