// Calendar helpers for the profit & loss pages. Months are "yyyy-mm" strings and every
// date is a plain Mauritius calendar day ("yyyy-mm-dd"), so nothing here touches time zones.

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

// years 2000 to 2100: shifting a year back never leaves four digits
export const isMonth = (value: string | null | undefined): value is string => /^(20\d\d|2100)-(0[1-9]|1[0-2])$/.test(value ?? "");

export function monthLabel(month: string): string {
  const [year, mm] = month.split("-");
  return `${MONTH_NAMES[Number(mm) - 1]} ${year}`;
}

export function shiftMonth(month: string, delta: number): string {
  const [year, mm] = month.split("-").map(Number);
  const index = year * 12 + (mm - 1) + delta;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
}

export function daysInMonth(month: string): number {
  const [year, mm] = month.split("-").map(Number);
  return new Date(Date.UTC(year, mm, 0)).getUTCDate();
}

export function monthRange(month: string): { from: string; to: string } {
  return { from: `${month}-01`, to: `${month}-${String(daysInMonth(month)).padStart(2, "0")}` };
}

/** Mauritius financial year: 1 July to 30 June. Returns the year it STARTS in (Jan 2027 is FY 2026). */
export function financialYearStart(month: string): number {
  const [year, mm] = month.split("-").map(Number);
  return mm >= 7 ? year : year - 1;
}

export function financialYearLabel(startYear: number): string {
  return `FY ${startYear}-${String(startYear + 1).slice(2)}`;
}

/** The twelve months (July first) of the financial year that starts in `startYear`. */
export function financialYearMonths(startYear: number): string[] {
  return Array.from({ length: 12 }, (_, i) => shiftMonth(`${startYear}-07`, i));
}

/** The latest month the picker may offer: the current month, never a future one. */
export function clampMonth(month: string, currentMonth: string): string {
  return month > currentMonth ? currentMonth : month;
}

export function eachDay(from: string, to: string): string[] {
  const days: string[] = [];
  const end = Date.parse(`${to}T00:00:00Z`);
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= end; t += 86_400_000) {
    days.push(new Date(t).toISOString().slice(0, 10));
  }
  return days;
}
