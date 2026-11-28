'use client';

import {
  cloneElement,
  useEffect,
  useRef,
  useState,
  type ReactElement,
} from 'react';
import {
  AnimatePresence,
  motion,
  useReducedMotion,
  type Transition,
} from 'framer-motion';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Tooltip,
  XAxis,
  YAxis,
  useActiveTooltipCoordinate,
  useActiveTooltipDataPoints,
  useIsTooltipActive,
  usePlotArea,
  useYAxisScale,
} from 'recharts';

import { formatMURShelf } from '@/lib/money';

/**
 * The "Gross sales by day" look, shared by the Carfectionist dashboard and the
 * tyre-centre Overview: one smooth line of gross sales per day over a soft
 * fading area, dashed horizontal gridlines, whole-rupee y ticks and a few
 * "Nov 01" labels along the bottom.
 *
 * `grossSalesArea` is a plain function (not a component) that returns the
 * recharts tree, so a caller that must stay hook-free — the Carfectionist chart,
 * whose test walks its element tree to find the YAxis — can inline it.
 */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-11-01" → "Nov 01". Anything that isn't a yyyy-mm-dd day comes back as is. */
export function dayTickLabel(key: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!m) return key;
  return `${MONTHS[Number(m[2]) - 1]} ${m[3]}`;
}

/** "2026-11-01", "2026-11-30" → "Nov 01 2026 - Nov 30 2026" (one day: just that day). */
export function dayRangeLabel(from: string, to: string): string {
  const long = (key: string) => `${dayTickLabel(key)} ${key.slice(0, 4)}`;
  return from === to ? long(from) : `${long(from)} - ${long(to)}`;
}

/** A y-axis tick in whole rupees: 500000 cents → "Rs 5,000", 100 → "Rs 1". */
export function formatAxisRupees(cents: number): string {
  return formatMURShelf(Math.round(cents / 100) * 100);
}

/** Zero always on the axis, so a credit-note day dips below a visible floor. */
export function resolveSalesAxisDomain(
  dataMin: number,
  dataMax: number,
): [number, number] {
  if (dataMin === 0 && dataMax === 0) return [0, 100];
  return [Math.min(dataMin, 0), Math.max(dataMax, 0)];
}

/** A round step (1, 2, 2.5 or 5 × a power of ten) at least `raw`. */
function niceStep(raw: number): number {
  if (raw <= 0) return 1;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const r = raw / mag;
  return (r <= 1 ? 1 : r <= 2 ? 2 : r <= 2.5 ? 2.5 : r <= 5 ? 5 : 10) * mag;
}

/** The axis domain widened outward to four round steps, so the ticks read
 *  "Rs 50,000 · Rs 100,000…" instead of ending on the busiest day's odd figure. */
export function niceSalesDomain(dataMin: number, dataMax: number): [number, number] {
  const [min, max] = resolveSalesAxisDomain(dataMin, dataMax);
  const step = niceStep((max - min) / 4);
  return [Math.floor(min / step) * step, Math.ceil(max / step) * step];
}

export interface GrossSalesColours {
  grid: string;
  tick: string;
  /** The hover crosshair. */
  cursor: string;
  /** The hovered point's centre (the card's own background). */
  dotFill: string;
}

/** One band of the day's sales (counter vs workshop, or one company). Bands stack, so the
 *  top edge of the last one is the day's gross sales. */
export interface GrossSalesSeries {
  key: string;
  name: string;
  colour: string;
}

export interface GrossSalesAreaOptions<T> {
  data: T[];
  /** Bottom band first. Each `key` names a field holding cents. */
  series: GrossSalesSeries[];
  /** The field holding the x-axis label. */
  labelKey: string;
  /** Unique per page: each band's fill gradient is referenced by id. */
  gradientId: string;
  colours: GrossSalesColours;
  tooltip: ReactElement;
  hasSales: boolean;
  narrow?: boolean;
  /** Initial size; ChartAutoWidth overrides both. */
  width?: number;
  height?: number;
}

/** The restopos hover: a crosshair and one dot per band that glide from day to day on a
 *  spring instead of jumping, fading in and out with the pointer. Lives inside the chart so it
 *  can read the active day and the y scale from recharts. */
const GLIDE: Transition = { type: 'spring', duration: 0.3, bounce: 0 };

function GlideHover({
  series,
  colours,
}: {
  series: GrossSalesSeries[];
  colours: GrossSalesColours;
}) {
  const reduce = useReducedMotion();
  const active = useIsTooltipActive();
  const coordinate = useActiveTooltipCoordinate();
  const rows = useActiveTooltipDataPoints<Record<string, unknown>>();
  const yScale = useYAxisScale();
  const plot = usePlotArea();
  const row = rows?.[0];
  const show = active && coordinate && row && yScale && plot;
  const move = reduce ? { duration: 0 } : GLIDE;

  // Each band's top edge: the running total of the bands beneath it, plus its own.
  let running = 0;
  const tops = show
    ? series.map((s) => {
        running += Number(row[s.key]) || 0;
        return Number(yScale(running)) || 0;
      })
    : [];

  return (
    <AnimatePresence>
      {show && (
        <motion.g
          key="glide"
          pointerEvents="none"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.12 }}
        >
          <motion.line
            stroke={colours.cursor}
            strokeWidth={1}
            initial={false}
            animate={{ x1: coordinate.x, x2: coordinate.x, y1: plot.y, y2: plot.y + plot.height }}
            transition={move}
          />
          {series.map((s, i) => (
            <motion.circle
              key={s.key}
              r={4.5}
              fill={colours.dotFill}
              stroke={s.colour}
              strokeWidth={2}
              initial={false}
              animate={{ cx: coordinate.x, cy: tops[i] }}
              transition={move}
            />
          ))}
        </motion.g>
      )}
    </AnimatePresence>
  );
}

export function grossSalesArea<T>({
  data,
  series,
  labelKey,
  gradientId,
  colours,
  tooltip,
  hasSales,
  narrow = false,
  width = 720,
  height = 300,
}: GrossSalesAreaOptions<T>): ReactElement {
  const fontSize = narrow ? 10 : 11;
  const tick = { fill: colours.tick, fontSize };
  // Wide enough for the longest tick ("Rs 200,000") on one line: recharts wraps a label that
  // doesn't fit, which split "Rs" from its figure.
  const totals = data.map((row) =>
    series.reduce((sum, s) => sum + (Number((row as Record<string, unknown>)[s.key]) || 0), 0),
  );
  const [lo, hi] = niceSalesDomain(Math.min(0, ...totals), Math.max(0, ...totals));
  const longest = Math.max(formatAxisRupees(lo).length, formatAxisRupees(hi).length);
  const axisWidth = Math.ceil(longest * fontSize * 0.72) + 22;
  // One band keeps the restopos fade to nothing; stacked bands stay a little filled at the
  // bottom so the lower band still reads against the one above it.
  const [topOpacity, bottomOpacity] = series.length > 1 ? [0.34, 0.08] : [0.28, 0];
  return (
    <AreaChart
      data={data}
      width={width}
      height={height}
      accessibilityLayer
      margin={{ top: 12, right: narrow ? 8 : 16, bottom: 4, left: 0 }}
    >
      <defs>
        {series.map((s, i) => (
          <linearGradient key={s.key} id={`${gradientId}-${i}`} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor={s.colour} stopOpacity={topOpacity} />
            <stop offset="100%" stopColor={s.colour} stopOpacity={bottomOpacity} />
          </linearGradient>
        ))}
      </defs>
      <CartesianGrid
        vertical={false}
        stroke={colours.grid}
        strokeDasharray="3 4"
      />
      <XAxis
        dataKey={labelKey}
        interval="preserveStartEnd"
        minTickGap={narrow ? 24 : 48}
        tick={tick}
        tickMargin={10}
        axisLine={{ stroke: colours.grid }}
        tickLine={false}
      />
      <YAxis
        domain={([dataMin, dataMax]) => niceSalesDomain(dataMin, dataMax)}
        tickCount={hasSales ? 5 : 2}
        tickFormatter={formatAxisRupees}
        width={axisWidth}
        tick={tick}
        tickMargin={6}
        axisLine={false}
        tickLine={false}
      />
      <Tooltip
        content={tooltip}
        cursor={false}
        animationDuration={300}
        animationEasing="ease-out"
      />
      {series.map((s, i) => (
        <Area
          key={s.key}
          dataKey={s.key}
          name={s.name}
          stackId="sales"
          type="monotone"
          stroke={s.colour}
          strokeWidth={2}
          fill={`url(#${gradientId}-${i})`}
          dot={false}
          activeDot={false}
          isAnimationActive={false}
        />
      ))}
      <GlideHover series={series} colours={colours} />
    </AreaChart>
  );
}

/** The bands' key under the chart: a dot and a name each. */
export function GrossSalesLegend({
  series,
  className = '',
}: {
  series: GrossSalesSeries[];
  className?: string;
}) {
  if (series.length < 2) return null;
  return (
    <ul className={`flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[12px] font-medium ${className}`}>
      {series.map((s) => (
        <li key={s.key} className="inline-flex items-center gap-1.5">
          <span aria-hidden="true" className="size-2 rounded-full" style={{ background: s.colour }} />
          {s.name}
        </li>
      ))}
    </ul>
  );
}

/**
 * Recharts' ResponsiveContainer intermittently latches onto a near-zero height
 * on first paint (React 19 + a fixed-height flex parent) and never recovers —
 * the chart collapsed to a 14px sliver, leaving a dead white gap the owner
 * reported. So we don't ask it to size the height at all: we measure the
 * available WIDTH ourselves and hand the chart explicit numeric width + a fixed
 * height, which cannot collapse. The child is cloned with those dims.
 */
export function ChartAutoWidth({
  minWidth,
  height,
  children,
}: {
  minWidth: number;
  height: number;
  children: ReactElement;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(minWidth);

  useEffect(() => {
    // Measure the parent, not ourselves, to avoid a feedback loop with our own width.
    const host = ref.current?.parentElement;
    if (!host) return;
    const measure = () =>
      setWidth(Math.max(minWidth, Math.floor(host.clientWidth)));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(host);
    return () => observer.disconnect();
  }, [minWidth]);

  return (
    <div ref={ref} style={{ width, height }}>
      {cloneElement(children as ReactElement<{ width: number; height: number }>, {
        width,
        height,
      })}
    </div>
  );
}
