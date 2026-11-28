'use client';

import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import { useEffect, useState } from 'react';

import { formatMUR } from '@/lib/money';

import {
  ChartAutoWidth,
  GrossSalesLegend,
  dayRangeLabel,
  dayTickLabel,
  grossSalesArea,
} from './gross-sales-chart';
import type { SalesPerformanceData, SalesPoint } from './sales-performance';
import { SalesPeriodControls } from './SalesPeriodControls';

export { resolveSalesAxisDomain } from './gross-sales-chart';

const CHART_HEIGHT = 300;
const COUNTER = '#2b8cff';
const WORKSHOP = '#6a5cff';
/** Bottom band first: counter sales, with the workshop (service) sales stacked on top. */
const SERIES = [
  { key: 'counterCents', name: 'Counter / direct', colour: COUNTER },
  { key: 'workshopCents', name: 'Workshop jobs', colour: WORKSHOP },
];

type TooltipEntry = { payload?: SalesPoint & { tick: string } };

function SalesTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: readonly TooltipEntry[];
}) {
  const point = payload?.[0]?.payload;
  if (!active || !point) return null;

  const values = [
    ['Counter / direct', point.counterCents, COUNTER],
    ['Workshop jobs', point.workshopCents, WORKSHOP],
    ['Gross sales', point.totalCents, null],
  ] as const;

  return (
    <div className="min-w-[210px] rounded-[12px] border border-line-2 bg-card p-3 shadow-xl">
      <div className="mb-2 text-[12.5px] font-bold text-ink">
        {point.fullLabel}
      </div>
      {values.map(([label, cents, color]) => (
        <div
          key={label}
          className="flex items-center gap-2 py-1 text-[12.5px] font-medium"
        >
          <span
            aria-hidden="true"
            className="size-2 rounded-sm"
            style={{ backgroundColor: color ?? 'transparent' }}
          />
          <span className="flex-1 text-muted">{label}</span>
          <span className="num font-bold text-ink">{formatMUR(cents)}</span>
        </div>
      ))}
    </div>
  );
}

/** True on a phone-width screen. False on the server and first paint. */
function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 639.98px)');
    const sync = () => setNarrow(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);
  return narrow;
}

/** What the dashboard mounts: the chart, told whether it is on a phone. */
export function ResponsiveSalesPerformanceChart({ data }: { data: SalesPerformanceData }) {
  return <SalesPerformanceChart data={data} narrow={useNarrow()} />;
}

/** Pure (no hooks), so it can be rendered or called directly. `narrow` = a phone:
 *  smaller ticks and fewer day labels so the whole period fits one screen. */
export function SalesPerformanceChart({
  data,
  narrow = false,
}: {
  data: SalesPerformanceData;
  narrow?: boolean;
}) {
  const hourly = data.period.bucket === 'hour';
  const title = hourly ? 'Gross sales by hour' : 'Gross sales by day';
  const points = data.points.map((point) => ({
    ...point,
    tick: hourly ? point.axisLabel : dayTickLabel(point.key),
  }));
  const minPlotWidth = narrow ? 280 : 560;
  const height = narrow ? 240 : CHART_HEIGHT;

  return (
    <figure
      className="rounded-[15px] border border-line bg-card p-4 sm:p-5"
      aria-labelledby="sales-performance-title"
    >
      <figcaption className="flex flex-col justify-between gap-3 lg:flex-row lg:items-start">
        <div>
          <div
            id="sales-performance-title"
            className="font-display text-[15px] font-extrabold text-ink"
          >
            {title}
          </div>
          <div className="mt-0.5 text-[12.5px] font-medium text-muted">
            {dayRangeLabel(data.period.from, data.period.to)} · incl. VAT
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-[11.5px] font-semibold uppercase tracking-[0.08em] text-faint">
              Total incl. VAT
            </span>
            <span className="num text-[19.5px] font-extrabold text-ink-strong">
              {data.status === 'ready' ? formatMUR(data.totalCents) : '—'}
            </span>
          </div>
        </div>
        <div className="flex flex-col items-start gap-2 lg:items-end">
          <Link
            href={`/sales-journal?from=${data.period.from}&to=${data.period.to}`}
            className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-link hover:underline"
          >
            Sales summary
            <ArrowUpRight size={14} aria-hidden="true" />
          </Link>
          <SalesPeriodControls period={data.period} />
        </div>
      </figcaption>

      {data.status === 'unavailable' ? (
        <div className="mt-5 rounded-[12px] bg-sub px-4 py-12 text-center">
          <div className="text-[13px] font-bold text-body">
            Sales chart unavailable
          </div>
          <div className="mt-1 text-[12.5px] font-medium text-muted">
            Refresh the page to retry loading this period.
          </div>
        </div>
      ) : (
        <>
          {!data.hasSales && (
            <div className="mt-4 text-center text-[12.5px] font-medium text-faint">
              No issued sales in this period.
            </div>
          )}
          <div
            className="mt-4 overflow-x-auto pb-1 focus-visible:rounded-[10px]"
            role="region"
            aria-label="Sales chart plot"
            tabIndex={0}
          >
            <ChartAutoWidth minWidth={minPlotWidth} height={height}>
              {grossSalesArea({
                data: points,
                series: SERIES,
                labelKey: 'tick',
                gradientId: 'cf-gross-sales-fill',
                colours: {
                  grid: 'rgba(15,23,32,0.08)',
                  tick: '#68737f',
                  cursor: 'rgba(15,23,32,0.18)',
                  dotFill: '#fff',
                },
                tooltip: <SalesTooltip />,
                hasSales: data.hasSales,
                narrow,
                width: minPlotWidth,
                height,
              })}
            </ChartAutoWidth>
          </div>
          <GrossSalesLegend series={SERIES} className="mt-1 text-muted" />
          <div className="sr-only">
            <table>
              <caption>Sales including VAT by period and sales mode</caption>
              <thead>
                <tr>
                  <th scope="col">Period</th>
                  <th scope="col">Counter or direct</th>
                  <th scope="col">Workshop jobs</th>
                  <th scope="col">Total including VAT</th>
                </tr>
              </thead>
              <tbody>
                {data.points.map((point) => (
                  <tr key={point.key}>
                    <th scope="row">{point.fullLabel}</th>
                    <td>{formatMUR(point.counterCents)}</td>
                    <td>{formatMUR(point.workshopCents)}</td>
                    <td>{formatMUR(point.totalCents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </figure>
  );
}
