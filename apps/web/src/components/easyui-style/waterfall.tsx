"use client";

import { motion, useReducedMotion } from "framer-motion";
import { formatMUR } from "@/lib/money";
import { cn } from "@/lib/utils";

export interface WaterfallStep {
  label: string;
  /** Cents. A "delta" step floats down (cost) or up (income) from the running total; a "total" starts at zero. */
  cents: number;
  kind: "total" | "delta";
  /** Optional second line under the label ("40.2% margin"). */
  note?: string;
}

const W = 640;
const H = 250;
const PAD = { t: 34, b: 52, l: 8, r: 8 };

/**
 * Revenue → cost of goods → gross profit → expenses → net profit, as floating bars.
 * Totals are drawn from the zero line, costs hang down from the running total. Colour is
 * backed by the printed figures and labels, so nothing depends on colour alone.
 */
export function Waterfall({ steps, className }: { steps: WaterfallStep[]; className?: string }) {
  const reduce = useReducedMotion();
  // running level before/after each step
  const bars = steps.reduce<(WaterfallStep & { lo: number; hi: number; end: number })[]>((acc, step) => {
    const running = acc.length ? acc[acc.length - 1].end : 0;
    const start = step.kind === "total" ? 0 : running;
    const end = step.kind === "total" ? step.cents : running + step.cents;
    acc.push({ ...step, lo: Math.min(start, end), hi: Math.max(start, end), end });
    return acc;
  }, []);
  const lows = bars.map((b) => b.lo);
  const highs = bars.map((b) => b.hi);
  const min = Math.min(0, ...lows);
  const max = Math.max(1, ...highs);
  const innerH = H - PAD.t - PAD.b;
  const y = (v: number) => PAD.t + ((max - v) / (max - min)) * innerH;
  const colW = (W - PAD.l - PAD.r) / steps.length;
  const barW = Math.min(76, colW * 0.62);

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={cn("h-auto w-full", className)} role="img" aria-label={steps.map((s) => `${s.label} ${formatMUR(s.cents)}`).join(", ")}>
      <line x1={PAD.l} x2={W - PAD.r} y1={y(0)} y2={y(0)} className="stroke-line-2" strokeWidth={1} />
      {bars.map((b, i) => {
        const x = PAD.l + colW * i + (colW - barW) / 2;
        const top = y(b.hi);
        const height = Math.max(2, y(b.lo) - y(b.hi));
        const isCost = b.kind === "delta" && b.cents < 0;
        const isNegativeTotal = b.kind === "total" && b.cents < 0;
        const fill = b.kind === "total" ? (isNegativeTotal ? "fill-rose" : i === 0 ? "fill-brand" : "fill-mint") : isCost ? "fill-amber" : "fill-mint";
        const next = bars[i + 1];
        return (
          <g key={b.label}>
            <motion.rect
              x={x}
              width={barW}
              rx={6}
              className={fill}
              initial={reduce ? false : { y: y(b.end >= 0 ? b.lo : b.hi) + (b.lo === b.hi ? 0 : 0), height: 0, opacity: 0.4 }}
              animate={{ y: top, height, opacity: 1 }}
              transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 180, damping: 26, delay: i * 0.07 }}
            />
            {next && (
              <line
                x1={x + barW}
                x2={PAD.l + colW * (i + 1) + (colW - barW) / 2}
                y1={y(b.end)}
                y2={y(b.end)}
                className="stroke-faint"
                strokeDasharray="3 3"
                strokeWidth={1}
              />
            )}
            <text x={x + barW / 2} y={top - 8} textAnchor="middle" className="fill-ink text-[12px] font-bold" style={{ fontVariantNumeric: "tabular-nums" }}>
              {formatMUR(b.cents)}
            </text>
            <text x={x + barW / 2} y={H - 30} textAnchor="middle" className="fill-body text-[12px] font-semibold">
              {b.label}
            </text>
            {b.note && (
              <text x={x + barW / 2} y={H - 14} textAnchor="middle" className="fill-muted text-[11px]">
                {b.note}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}
