"use client";

import { useId, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { formatMUR } from "@/lib/money";
import { cn } from "@/lib/utils";

export interface ProfitPoint {
  day: number;
  /** Profit made that day (can be negative). */
  profitCents: number;
  cumulativeCents: number;
}

const W = 720;
const H = 280;
const P = { t: 16, r: 14, b: 30, l: 62 };

/**
 * This month's cumulative profit (area + line) against last month's (dashed), day by day.
 * Hover or arrow keys read a day; the two lines are also in the table under the chart on
 * the page, so the picture is never the only way to read the numbers.
 */
export function ProfitChart({
  days,
  current,
  previous,
  className,
}: {
  days: number;
  current: ProfitPoint[];
  previous: { day: number; cumulativeCents: number }[];
  className?: string;
}) {
  const reduce = useReducedMotion();
  const gid = useId();
  const [active, setActive] = useState<number | null>(null);

  const series = (pts: { day: number; cumulativeCents: number }[]) => {
    // carry the running total across days with no activity so the line is continuous
    const out: { day: number; v: number }[] = [];
    let last = 0;
    for (let d = 1; d <= days; d += 1) {
      const hit = pts.find((p) => p.day === d);
      if (hit) last = hit.cumulativeCents;
      out.push({ day: d, v: last });
    }
    return out;
  };
  const cur = series(current);
  const prev = previous.length ? series(previous) : [];
  const all = [...cur, ...prev].map((p) => p.v);
  const min = Math.min(0, ...all);
  const max = Math.max(1, ...all);
  const x = (d: number) => P.l + ((d - 1) / Math.max(1, days - 1)) * (W - P.l - P.r);
  const y = (v: number) => P.t + ((max - v) / (max - min)) * (H - P.t - P.b);
  const line = (pts: { day: number; v: number }[]) => pts.map((p, i) => `${i ? "L" : "M"}${x(p.day).toFixed(1)},${y(p.v).toFixed(1)}`).join(" ");
  const area = `${line(cur)} L${x(days)},${y(0)} L${x(1)},${y(0)} Z`;
  const ticks = [min, (min + max) / 2, max];
  const shown = active == null ? null : cur[active];
  const shownPrev = active == null || !prev.length ? null : prev[active];

  return (
    <div className={cn("relative", className)}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-auto w-full touch-pan-y rounded-lg outline-offset-4"
        role="img"
        tabIndex={0}
        aria-label="Cumulative profit by day, this month against last month. Use the left and right arrow keys to read each day."
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") setActive((a) => Math.min(days - 1, (a ?? -1) + 1));
          else if (e.key === "ArrowLeft") setActive((a) => Math.max(0, (a ?? days) - 1));
          else if (e.key === "Escape") setActive(null);
          else return;
          e.preventDefault();
        }}
        onBlur={() => setActive(null)}
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const day = Math.round(((e.clientX - r.left) / r.width) * W);
          const d = Math.round(1 + ((day - P.l) / (W - P.l - P.r)) * (days - 1));
          setActive(Math.min(days - 1, Math.max(0, d - 1)));
        }}
        onPointerLeave={() => setActive(null)}
      >
        <defs>
          <linearGradient id={`${gid}-fill`} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="var(--color-mint)" stopOpacity="0.28" />
            <stop offset="100%" stopColor="var(--color-mint)" stopOpacity="0.02" />
          </linearGradient>
        </defs>
        {ticks.map((t, i) => (
          <g key={i}>
            <line x1={P.l} x2={W - P.r} y1={y(t)} y2={y(t)} className="stroke-line" strokeWidth={1} />
            <text x={P.l - 8} y={y(t) + 4} textAnchor="end" className="fill-muted text-[10.5px]" style={{ fontVariantNumeric: "tabular-nums" }}>
              {formatMUR(Math.round(t / 100) * 100).replace("Rs ", "").replace(/\.00$/, "")}
            </text>
          </g>
        ))}
        <line x1={P.l} x2={W - P.r} y1={y(0)} y2={y(0)} className="stroke-line-2" strokeWidth={1.2} />
        {[1, Math.ceil(days / 2), days].map((d) => (
          <text key={d} x={x(d)} y={H - 8} textAnchor="middle" className="fill-muted text-[10.5px]">
            {d}
          </text>
        ))}
        <motion.path d={area} fill={`url(#${gid}-fill)`} initial={reduce ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: reduce ? 0 : 0.6 }} />
        {prev.length > 0 && <path d={line(prev)} fill="none" className="stroke-faint" strokeWidth={1.6} strokeDasharray="5 4" />}
        <motion.path
          d={line(cur)}
          fill="none"
          className="stroke-mint"
          strokeWidth={2.4}
          strokeLinejoin="round"
          strokeLinecap="round"
          initial={reduce ? false : { pathLength: 0 }}
          animate={{ pathLength: 1 }}
          transition={{ duration: reduce ? 0 : 0.9, ease: [0.23, 1, 0.32, 1] }}
        />
        {shown && (
          <g>
            <line x1={x(shown.day)} x2={x(shown.day)} y1={P.t} y2={H - P.b} className="stroke-ink" strokeOpacity={0.25} />
            <circle cx={x(shown.day)} cy={y(shown.v)} r={4.5} className="fill-mint stroke-card" strokeWidth={2} />
          </g>
        )}
      </svg>
      <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1 text-[12px] text-muted">
        <span className="inline-flex items-center gap-1.5"><span aria-hidden className="h-0.5 w-5 rounded bg-mint" /> This month</span>
        {prev.length > 0 && <span className="inline-flex items-center gap-1.5"><span aria-hidden className="h-0 w-5 border-t-2 border-dashed border-faint" /> Last month</span>}
        {shown ? (
          <span className="num font-semibold text-ink">
            Day {shown.day}: {formatMUR(shown.v)}
            {shownPrev ? <span className="font-medium text-muted"> (last month {formatMUR(shownPrev.v)})</span> : null}
          </span>
        ) : (
          <span>Point at the chart, or focus it and use the arrow keys, to read a day.</span>
        )}
      </div>
    </div>
  );
}
