"use client";

import { useId, useState } from "react";
import { formatMUR } from "@/lib/money";
import { compactCents, niceTicks, smoothPath, type Pt } from "@/lib/pnl/chart-math";
import { cn } from "@/lib/utils";

export interface ProfitPoint {
  day: number;
  /** Profit made that day (can be negative). */
  profitCents: number;
  cumulativeCents: number;
}

const W = 760;
const H = 300;
const P = { t: 40, r: 22, b: 32, l: 56 };
const TIP_W = 188;
const TIP_H = 62;

/**
 * This month's running profit (line + soft fill) against last month's (dashed), day by day.
 * Point at it, or focus it and use the arrow keys, to read a day; the same numbers are in the table under
 * the chart on the page, so the picture is never the only way to read them. The line draws itself in
 * once (CSS, off for reduced motion).
 */
export function ProfitChart({
  days,
  current,
  previous,
  monthName,
  previousName,
  className,
}: {
  days: number;
  current: ProfitPoint[];
  previous: { day: number; cumulativeCents: number }[];
  /** Short names for the tooltip, e.g. "Nov" and "Oct". */
  monthName: string;
  previousName: string;
  className?: string;
}) {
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
  const values = [...cur, ...prev].map((p) => p.v);
  const ticks = niceTicks(Math.min(0, ...values), Math.max(1, ...values), 4);
  const lo = ticks[0];
  const hi = ticks[ticks.length - 1] > lo ? ticks[ticks.length - 1] : lo + 1;
  const x = (d: number) => P.l + ((d - 1) / Math.max(1, days - 1)) * (W - P.l - P.r);
  const y = (v: number) => P.t + ((hi - v) / (hi - lo)) * (H - P.t - P.b);
  const pts = (s: { day: number; v: number }[]): Pt[] => s.map((p) => [x(p.day), y(p.v)]);
  const line = smoothPath(pts(cur));
  const area = `${line} L${x(days).toFixed(1)} ${y(Math.max(lo, 0)).toFixed(1)} L${x(1).toFixed(1)} ${y(Math.max(lo, 0)).toFixed(1)} Z`;
  const xLabels = [...new Set([1, Math.round(days * 0.27), Math.round(days * 0.5), Math.round(days * 0.75), days])].filter((d) => d >= 1);

  const shown = active == null ? null : cur[active];
  const shownPrev = active == null || !prev.length ? null : prev[active];
  const last = cur[cur.length - 1];
  const endText = formatMUR(last.v).replace(/\.00$/, "");
  const endW = 24 + endText.length * 7.4;
  const tipX = shown ? Math.min(Math.max(x(shown.day) - TIP_W / 2, P.l), W - P.r - TIP_W) : 0;
  const tipY = shown ? (y(shown.v) - TIP_H - 14 >= 2 ? y(shown.v) - TIP_H - 14 : y(shown.v) + 16) : 0;

  return (
    <div className={cn("relative", className)}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-auto w-full touch-pan-y rounded-lg outline-offset-4"
        role="img"
        tabIndex={0}
        aria-label="Running profit by day, this month against last month. Use the left and right arrow keys to read each day."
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
          const vx = ((e.clientX - r.left) / r.width) * W;
          const d = Math.round(1 + ((vx - P.l) / (W - P.l - P.r)) * (days - 1));
          setActive(Math.min(days - 1, Math.max(0, d - 1)));
        }}
        onPointerLeave={() => setActive(null)}
      >
        <defs>
          <linearGradient id={`${gid}-fill`} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="var(--color-brand)" stopOpacity="0.2" />
            <stop offset="100%" stopColor="var(--color-brand)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={P.l} x2={W - P.r} y1={y(t)} y2={y(t)} className={t === 0 ? "stroke-line-2" : "stroke-line"} strokeWidth={t === 0 ? 1.5 : 1} />
            <text x={P.l - 10} y={y(t) + 4} textAnchor="end" className="fill-muted text-[12px]" style={{ fontVariantNumeric: "tabular-nums" }}>
              {compactCents(t)}
            </text>
          </g>
        ))}
        {xLabels.map((d) => (
          <text key={d} x={x(d)} y={H - 8} textAnchor={d === 1 ? "start" : d === days ? "end" : "middle"} className="fill-muted text-[12px]">
            {d === 1 || d === days ? `${d} ${monthName}` : d}
          </text>
        ))}
        <path className="pnl-fade" d={area} fill={`url(#${gid}-fill)`} />
        {prev.length > 0 && <path className="pnl-fade" style={{ ["--d" as string]: "0.4s" }} d={smoothPath(pts(prev))} fill="none" stroke="var(--color-faint)" strokeWidth={2.2} strokeDasharray="6 5" strokeLinecap="round" />}
        <path className="pnl-draw" pathLength={1} d={line} fill="none" stroke="var(--color-brand)" strokeWidth={3} strokeLinejoin="round" strokeLinecap="round" />
        <g className="pnl-pop" opacity={shown ? 0.25 : 1}>
          <circle cx={x(last.day)} cy={y(last.v)} r={6} className="fill-brand stroke-card" strokeWidth={3} />
          <rect x={x(last.day) - endW + 6} y={Math.max(2, y(last.v) - 38)} width={endW} height={26} rx={7} className="fill-ink-strong" />
          <text x={x(last.day) - endW / 2 + 6} y={Math.max(2, y(last.v) - 38) + 17.5} textAnchor="middle" className="fill-card text-[13px] font-semibold" style={{ fontVariantNumeric: "tabular-nums" }}>
            {endText}
          </text>
        </g>
        {shown && (
          <g pointerEvents="none">
            <line x1={x(shown.day)} x2={x(shown.day)} y1={P.t} y2={H - P.b} className="stroke-ink" strokeOpacity={0.25} strokeDasharray="3 4" strokeWidth={1.5} />
            <circle cx={x(shown.day)} cy={y(shown.v)} r={6} className="fill-brand stroke-card" strokeWidth={3} />
            <rect x={tipX} y={tipY} width={TIP_W} height={TIP_H} rx={9} className="fill-ink-strong" />
            <text x={tipX + 12} y={tipY + 19} className="fill-card text-[12px]" fillOpacity={0.72}>
              {shown.day} {monthName}
            </text>
            <text x={tipX + 12} y={tipY + 38} className="fill-card text-[14px] font-semibold" style={{ fontVariantNumeric: "tabular-nums" }}>
              {formatMUR(shown.v)}
            </text>
            {shownPrev && (
              <text x={tipX + 12} y={tipY + 54} className="fill-card text-[12px]" fillOpacity={0.72} style={{ fontVariantNumeric: "tabular-nums" }}>
                {previousName} {formatMUR(shownPrev.v)}
              </text>
            )}
          </g>
        )}
      </svg>
      <p className="sr-only" aria-live="polite">
        {shown ? `${shown.day} ${monthName}: ${formatMUR(shown.v)}${shownPrev ? `, ${previousName} ${formatMUR(shownPrev.v)}` : ""}` : ""}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1 text-[13px] font-medium text-muted">
        <span className="inline-flex items-center gap-2"><span aria-hidden className="h-[3px] w-5 rounded bg-brand" />{monthName}</span>
        {prev.length > 0 && <span className="inline-flex items-center gap-2"><span aria-hidden className="h-0 w-5 border-t-[3px] border-dashed border-faint" />{previousName}</span>}
      </div>
    </div>
  );
}
