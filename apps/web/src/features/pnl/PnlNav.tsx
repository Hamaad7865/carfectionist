import Link from "next/link";
import { ChevronLeft, ChevronRight, Download, Printer } from "lucide-react";
import { btn } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  financialYearLabel,
  financialYearMonths,
  financialYearStart,
  monthLabel,
  shiftMonth,
} from "@/lib/pnl/period";

export type PnlTab = "overview" | "products" | "breakdowns";

const TABS: { id: PnlTab; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "products", label: "Profit per product" },
  { id: "breakdowns", label: "Where it comes from" },
];

export const pnlHref = (month: string, tab: PnlTab) => `/reports/profit-and-loss?m=${month}&tab=${tab}`;

/** Month picker that knows the financial year (July to June), the three tabs, and the exports. */
export function PnlNav({ month, currentMonth, tab }: { month: string; currentMonth: string; tab: PnlTab }) {
  const fy = financialYearStart(month);
  const currentFy = financialYearStart(currentMonth);
  const months = financialYearMonths(fy);
  const prev = shiftMonth(month, -1);
  const next = shiftMonth(month, 1);
  const nextOk = next <= currentMonth;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Link href="/reports" className="inline-flex min-h-9 items-center gap-1.5 text-[13px] font-bold text-muted hover:text-ink">
            <ChevronLeft size={15} aria-hidden /> Reports
          </Link>
          <h1 className="mt-1 font-display text-[28px] font-extrabold tracking-[-0.02em] text-ink sm:text-[30px]">Profit &amp; loss</h1>
          <p className="mt-1 max-w-[560px] text-[13.5px] leading-6 text-muted">
            What the shop really kept in {monthLabel(month)}: sales without VAT, minus what the goods cost when they were sold, minus the bills of the month.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a href={`/api/reports/pnl/csv?m=${month}`} className={btn("ghost", "lg", "!h-11")}>
            <Download size={14} aria-hidden /> Summary CSV
          </a>
          <a href={`/api/reports/pnl-products/csv?m=${month}`} className={btn("ghost", "lg", "!h-11")}>
            <Download size={14} aria-hidden /> Products CSV
          </a>
          <Link href={`/print/pnl?m=${month}`} target="_blank" className={btn("ghost", "lg", "!h-11")}>
            <Printer size={14} aria-hidden /> Print / PDF
          </Link>
        </div>
      </div>

      <div className="rounded-2xl border border-line bg-card p-3 sm:p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1">
            <Link href={pnlHref(prev, tab)} aria-label={`Previous month, ${monthLabel(prev)}`} className="grid size-11 place-items-center rounded-xl border border-line-2 text-body hover:border-link">
              <ChevronLeft size={16} aria-hidden />
            </Link>
            {nextOk ? (
              <Link href={pnlHref(next, tab)} aria-label={`Next month, ${monthLabel(next)}`} className="grid size-11 place-items-center rounded-xl border border-line-2 text-body hover:border-link">
                <ChevronRight size={16} aria-hidden />
              </Link>
            ) : (
              <span aria-hidden className="grid size-11 place-items-center rounded-xl border border-line text-faint opacity-50">
                <ChevronRight size={16} />
              </span>
            )}
          </div>
          <div className="inline-flex gap-1 rounded-xl bg-sub p-1" role="group" aria-label="Financial year">
            {[fy - 1, fy, fy + 1].filter((y) => y <= currentFy).map((y) => (
              <Link
                key={y}
                href={pnlHref(y === fy ? month : y < fy ? `${y + 1}-06` : `${y}-07`, tab)}
                aria-current={y === fy ? "true" : undefined}
                className={cn("inline-flex min-h-9 items-center rounded-[9px] px-3 text-[12.5px] font-bold", y === fy ? "bg-card text-ink shadow-[0_1px_3px_rgba(15,23,32,0.12)]" : "text-muted hover:text-ink")}
              >
                {financialYearLabel(y)}
              </Link>
            ))}
          </div>
        </div>
        <ol className="mt-3 grid grid-cols-4 gap-1.5 sm:grid-cols-6 lg:grid-cols-12" aria-label="Months">
          {months.map((m) => {
            const future = m > currentMonth;
            const on = m === month;
            const label = monthLabel(m).slice(0, 3);
            return (
              <li key={m}>
                {future ? (
                  <span aria-disabled className="flex min-h-11 items-center justify-center rounded-xl text-[13px] font-semibold text-faint opacity-50">{label}</span>
                ) : (
                  <Link
                    href={pnlHref(m, tab)}
                    aria-current={on ? "page" : undefined}
                    aria-label={monthLabel(m)}
                    className={cn("flex min-h-11 items-center justify-center rounded-xl text-[13px] font-bold transition-colors", on ? "bg-link text-card" : "bg-sub text-body hover:bg-band")}
                  >
                    {label}
                  </Link>
                )}
              </li>
            );
          })}
        </ol>
      </div>

      <nav aria-label="Profit and loss pages" className="inline-flex w-fit max-w-full gap-1 overflow-x-auto rounded-xl bg-sub p-1">
        {TABS.map((t) => (
          <Link
            key={t.id}
            href={pnlHref(month, t.id)}
            aria-current={t.id === tab ? "page" : undefined}
            className={cn("inline-flex min-h-10 items-center whitespace-nowrap rounded-[9px] px-4 text-[13px] font-bold", t.id === tab ? "bg-card text-ink shadow-[0_1px_3px_rgba(15,23,32,0.12)]" : "text-muted hover:text-ink")}
          >
            {t.label}
          </Link>
        ))}
      </nav>
    </div>
  );
}
