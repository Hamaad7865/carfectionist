import { describe, expect, it } from 'vitest';

import { nextRange, parseISODate, toISODate } from './calendar';
import { formatDay, splitLocal } from './DateField';

const d = (iso: string) => parseISODate(iso)!;

describe('ISO date helpers', () => {
  it('round-trips a day through local getters, never shifting by the UTC offset', () => {
    expect(toISODate(d('2026-09-04'))).toBe('2026-09-04');
    expect(toISODate(new Date(2026, 0, 1))).toBe('2026-01-01');
  });

  it('rejects text that is not a real day', () => {
    expect(parseISODate('2026-02-30')).toBeNull();
    expect(parseISODate('4/9/2026')).toBeNull();
    expect(parseISODate('')).toBeNull();
    expect(parseISODate(null)).toBeNull();
  });
});

describe('nextRange', () => {
  it('stages a start, closes on the second click, restarts on the third', () => {
    const first = nextRange({ from: null, to: null }, d('2026-06-03'));
    expect(first).toEqual({ from: d('2026-06-03'), to: null });
    const second = nextRange(first, d('2026-06-09'));
    expect(second).toEqual({ from: d('2026-06-03'), to: d('2026-06-09') });
    expect(nextRange(second, d('2026-06-15'))).toEqual({ from: d('2026-06-15'), to: null });
  });

  it('swaps when the second click lands before the start', () => {
    expect(nextRange({ from: d('2026-06-09'), to: null }, d('2026-06-03'))).toEqual({
      from: d('2026-06-03'),
      to: d('2026-06-09'),
    });
  });

  it('closes a one-day range when the start is clicked again', () => {
    expect(nextRange({ from: d('2026-06-09'), to: null }, d('2026-06-09'))).toEqual({
      from: d('2026-06-09'),
      to: d('2026-06-09'),
    });
  });
});

describe('DateField helpers', () => {
  it('formats a day without Intl', () => {
    expect(formatDay('2026-09-04')).toBe('4 Sep 2026');
    expect(formatDay('')).toBe('');
  });

  it('splits a local date-time value', () => {
    expect(splitLocal('2026-09-04T14:30')).toEqual({ date: '2026-09-04', time: '14:30' });
    expect(splitLocal('2026-09-04')).toEqual({ date: '2026-09-04', time: '' });
    expect(splitLocal('')).toEqual({ date: '', time: '' });
  });
});
