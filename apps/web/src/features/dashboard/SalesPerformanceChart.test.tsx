import {
  Children,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { YAxis } from 'recharts';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  resolveSalesAxisDomain,
  SalesPerformanceChart,
} from './SalesPerformanceChart';
import {
  dayRangeLabel,
  dayTickLabel,
  formatAxisRupees,
  niceSalesDomain,
} from './gross-sales-chart';
import {
  buildCustomSalesRangeUpdate,
  SalesPeriodControls,
} from './SalesPeriodControls';
import {
  buildSalesPerformance,
  resolveSalesPeriod,
  unavailableSalesPerformance,
  type SalesDocumentRow,
} from './sales-performance';

const navigation = vi.hoisted(() => ({
  pathname: '/dashboard',
  query: '',
  replace: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  usePathname: () => navigation.pathname,
  useRouter: () => ({ replace: navigation.replace }),
  useSearchParams: () => new URLSearchParams(navigation.query),
}));

const NOW = Date.parse('2026-07-13T08:00:00.000Z');
const period = resolveSalesPeriod({ salesRange: 'today' }, NOW);
const invoice: SalesDocumentRow = {
  id: 'invoice',
  doc_type: 'invoice',
  status: 'issued',
  total_incl: 123.45,
  origin: 'standalone',
  job_id: null,
  issued_at: '2026-07-12T20:30:00.000Z',
};

function flattenElements(node: ReactNode): ReactElement[] {
  if (!isValidElement(node)) return [];
  const children = (node.props as { children?: ReactNode }).children;
  return [
    node,
    ...Children.toArray(children).flatMap((child) => flattenElements(child)),
  ];
}

describe('resolveSalesAxisDomain', () => {
  it.each([
    [0, 0, [0, 100]],
    [-5_000, -1_000, [-5_000, 0]],
    [1_000, 5_000, [0, 5_000]],
    [-5_000, 4_000, [-5_000, 4_000]],
  ])(
    'resolves [%d, %d] to a useful zero-inclusive domain',
    (dataMin, dataMax, expected) => {
      expect(resolveSalesAxisDomain(dataMin, dataMax)).toEqual(expected);
    },
  );
});

describe('gross sales chart labels', () => {
  it('labels days, ranges and y ticks the restopos way', () => {
    expect(dayTickLabel('2026-11-01')).toBe('Nov 01');
    expect(dayTickLabel('08:00')).toBe('08:00');
    expect(dayRangeLabel('2026-11-01', '2026-11-30')).toBe(
      'Nov 01 2026 - Nov 30 2026',
    );
    expect(dayRangeLabel('2026-11-29', '2026-11-29')).toBe('Nov 29 2026');
    expect(formatAxisRupees(500_000)).toBe('Rs 5,000');
    expect(formatAxisRupees(1_500_050)).toBe('Rs 15,001');
    expect(formatAxisRupees(-7_500)).toBe('Rs -75');
  });

  it('rounds the y axis out to four round steps', () => {
    expect(niceSalesDomain(0, 17_277_700)).toEqual([0, 20_000_000]);
    expect(niceSalesDomain(0, 0)).toEqual([0, 100]);
    expect(niceSalesDomain(-7_500, 0)).toEqual([-8_000, 0]);
  });

  it('titles a month by day with "Nov 01"-style ticks', () => {
    const month = resolveSalesPeriod({}, NOW);
    const html = renderToStaticMarkup(
      <SalesPerformanceChart data={buildSalesPerformance(month, [invoice])} />,
    );
    expect(html).toContain('Gross sales by day');
    expect(html).toContain('Jul 01 2026 - Jul 13 2026');
  });
});

describe('SalesPerformanceChart', () => {
  it('renders the period total and an accessible table with exact MUR values', () => {
    const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const html = renderToStaticMarkup(
      <SalesPerformanceChart
        data={buildSalesPerformance(period, [invoice])}
      />,
    );

    // "Today" is bucketed by hour, so the title says so.
    expect(html).toContain('Gross sales by hour');
    expect(html).toContain('Total incl. VAT');
    expect(html).toContain('href="/sales-journal?from=2026-07-13&amp;to=2026-07-13"');
    expect(html).toContain('Rs 123.45');
    expect(html).toContain(
      'Sales including VAT by period and sales mode',
    );
    expect(html).toContain('Counter or direct');
    expect(html).toContain('Workshop jobs');
    expect(html).toContain('aria-labelledby="sales-performance-title"');
    expect(html).toMatch(/^<figure[^>]*><figcaption[^>]*>/);
    expect(html).toContain('<div class="sr-only"><table>');
    expect(html).not.toContain('<table class="sr-only">');
    expect(consoleWarn).not.toHaveBeenCalled();
    consoleWarn.mockRestore();
  });

  it('renders zero buckets with an honest empty message', () => {
    const emptyData = buildSalesPerformance(period, []);
    const html = renderToStaticMarkup(
      <SalesPerformanceChart data={emptyData} />,
    );
    const yAxis = flattenElements(
      SalesPerformanceChart({ data: emptyData }),
    ).find((element) => element.type === YAxis);
    const yAxisProps = yAxis?.props as
      | {
          domain: (bounds: [number, number]) => [number, number];
          tickCount: number;
          tickFormatter: (cents: number) => string;
        }
      | undefined;

    expect(html).toContain('No issued sales in this period.');
    expect(html).toContain('Rs 0.00');
    expect(yAxisProps?.domain([0, 0])).toEqual([0, 100]);
    expect(yAxisProps?.tickCount).toBe(2);
    expect(yAxisProps?.tickFormatter(100)).toBe('Rs 1');
  });

  it('renders query failure as unavailable rather than zero sales', () => {
    const html = renderToStaticMarkup(
      <SalesPerformanceChart data={unavailableSalesPerformance(period)} />,
    );

    expect(html).toContain('Sales chart unavailable');
    expect(html).toContain('Refresh the page to retry loading this period.');
    expect(html).not.toContain('No issued sales in this period.');
    expect(html).not.toContain('Rs 0.00');
  });

  it('keeps exact negative values available to screen readers', () => {
    const creditNote: SalesDocumentRow = {
      ...invoice,
      id: 'credit-note',
      doc_type: 'credit_note',
      total_incl: 75,
    };
    const html = renderToStaticMarkup(
      <SalesPerformanceChart
        data={buildSalesPerformance(period, [creditNote])}
      />,
    );

    expect(html).toContain('Rs -75.00');
    expect(html).toContain('Total including VAT');
  });
});

describe('SalesPeriodControls', () => {
  beforeEach(() => {
    navigation.pathname = '/dashboard';
    navigation.query = '';
    navigation.replace.mockReset();
  });

  it('exposes pressed presets and the Cashmag period field', () => {
    const html = renderToStaticMarkup(
      <SalesPeriodControls period={period} />,
    );

    expect(html).toContain('aria-label="Sales chart period"');
    expect(html).toMatch(
      /<div[^>]*role="group"[^>]*aria-label="Sales chart period"/,
    );
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('Period date');
    // The closed field shows the staged range Cashmag-style…
    expect(html).toContain('13/7/2026 - 13/7/2026');
    // …while the popup (and its Validate button) only exists once opened.
    expect(html).not.toContain('>Validate</button>');
  });

  it('preserves unrelated parameters and clears custom dates for a preset', () => {
    navigation.query =
      'customer=vip&salesRange=custom&salesFrom=2026-07-01&salesTo=2026-07-13';
    const customPeriod = resolveSalesPeriod(
      {
        salesRange: 'custom',
        salesFrom: '2026-07-01',
        salesTo: '2026-07-13',
      },
      NOW,
    );
    const elements = flattenElements(
      SalesPeriodControls({ period: customPeriod }),
    );
    const preset = elements.find(
      (element) =>
        element.type === 'button' &&
        (element.props as { children?: ReactNode }).children === '7 days',
    );

    expect(preset).toBeDefined();
    (preset?.props as { onClick: () => void }).onClick();
    expect(navigation.replace).toHaveBeenCalledWith(
      '/dashboard?customer=vip&salesRange=last7',
      { scroll: false },
    );
  });

  it('builds a remote custom range as one URL update', () => {
    expect(
      buildCustomSalesRangeUpdate(
        '/dashboard',
        'customer=vip&salesRange=month',
        '2026-01-01',
        '2026-01-31',
      ),
    ).toEqual({
      ok: true,
      href:
        '/dashboard?customer=vip&salesRange=custom&salesFrom=2026-01-01&salesTo=2026-01-31',
    });
    expect(navigation.replace).not.toHaveBeenCalled();
  });

  it.each([
    [
      '2026-02-30',
      '2026-03-01',
      'salesFrom',
      'Choose a valid start date.',
    ],
    ['2026-01-01', 'not-a-date', 'salesTo', 'Choose a valid end date.'],
    [
      '2026-01-31',
      '2026-01-01',
      'salesTo',
      'The end date must be on or after the start date.',
    ],
    [
      '2026-01-01',
      '2026-04-04',
      'salesTo',
      'Choose a range of 93 days or less.',
    ],
  ] as const)(
    'rejects invalid custom range %s to %s',
    (from, to, field, message) => {
      expect(
        buildCustomSalesRangeUpdate('/dashboard', 'customer=vip', from, to),
      ).toEqual({ ok: false, field, message });
    },
  );

  it('validates the staged range and applies it as one URL update', () => {
    navigation.query = 'customer=vip&salesRange=month';
    const month = resolveSalesPeriod({}, NOW);
    const elements = flattenElements(SalesPeriodControls({ period: month }));
    const picker = elements.find(
      (element) =>
        typeof element.type === 'function' &&
        (element.type as { name?: string }).name === 'PeriodDatePicker',
    );

    expect(picker).toBeDefined();
    if (!picker) return;
    const pickerProps = picker.props as {
      from: string;
      to: string;
      onValidate: (range: { from: string; to: string }) => void;
      validateRange: (range: { from: string; to: string }) => string | null;
    };
    // The picker stages the chart's current period…
    expect(pickerProps.from).toBe(month.from);
    expect(pickerProps.to).toBe(month.to);
    // …refuses a bad range with the same message the builder reports…
    expect(
      pickerProps.validateRange({ from: '2026-02-30', to: '2026-03-01' }),
    ).toBe('Choose a valid start date.');
    expect(
      pickerProps.validateRange({ from: '2026-01-01', to: '2026-04-04' }),
    ).toBe('Choose a range of 93 days or less.');
    expect(
      pickerProps.validateRange({ from: '2026-01-01', to: '2026-01-31' }),
    ).toBeNull();
    expect(navigation.replace).not.toHaveBeenCalled();

    // …and Validate navigates exactly once for the whole gesture.
    pickerProps.onValidate({ from: '2026-01-01', to: '2026-01-31' });
    expect(navigation.replace).toHaveBeenCalledTimes(1);
    expect(navigation.replace).toHaveBeenCalledWith(
      '/dashboard?customer=vip&salesRange=custom&salesFrom=2026-01-01&salesTo=2026-01-31',
      { scroll: false },
    );
  });
});
