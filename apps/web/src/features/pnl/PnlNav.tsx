import Link from "next/link";
import { ChevronDown, ChevronLeft, ChevronRight, Download } from "lucide-react";
import { cn } from "@/lib/utils";
import { financialYearLabel, financialYearMonths, financialYearStart, monthLabel, shiftMonth } from "@/lib/pnl/period";

export type PnlTab = "overview" | "products" | "breakdowns";

const TABS: { id: PnlTab; label: string }[] = [
  { id: "overview", label: "The month" },
  { id: "products", label: "Every product" },
  { id: "breakdowns", label: "Where it came from" },
];

export const pnlHref = (month: string, tab: PnlTab) => `/reports/profit-and-loss?m=${month}&tab=${tab}`;

const box = "border border-line-2 bg-card";
const step = cn(box, "grid size-11 place-items-center text-ink transition-colors hover:border-link");
const menu = "absolute z-30 mt-2 rounded-xl border border-line-2 bg-card p-1.5 shadow-[0_18px_50px_-12px_rgba(15,23,32,0.35)]";

/** Top of the page: the title, the month (step through it, or open the year), the export menu, and the three pages as tabs. */
export function PnlNav({ month, currentMonth, tab }: { month: string; currentMonth: string; tab: PnlTab }) {
  const fy = financialYearStart(month);
  const currentFy = financialYearStart(currentMonth);
  const months = financialYearMonths(fy);
  const prev = shiftMonth(month, -1);
  const next = shiftMonth(month, 1);
  const nextOk = next <= currentMonth;
  return (
    <header className="pnl-rise flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
        <div className="flex flex-col gap-1.5">
          <h1 className="font-display text-[28px] font-bold leading-tight tracking-[-0.02em] text-ink">Profit &amp; loss</h1>
          <p className="text-[15px] text-muted">What the shop kept in the month, after the goods and the bills.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <div className={cn(box, "inline-flex h-11 items-center rounded-[10px]")}>
            <Link href={pnlHref(prev, tab)} aria-label={`Previous month, ${monthLabel(prev)}`} className={cn(step, "rounded-l-[10px] border-0 border-r border-line")}>
              <ChevronLeft size={18} aria-hidden />
            </Link>
            <details className="group relative">
              <summary className="flex h-11 min-w-[148px] cursor-pointer list-none items-center justify-center gap-2 px-3.5 text-[15px] font-semibold text-ink hover:bg-sub [&::-webkit-details-marker]:hidden">
                {monthLabel(month)}
                <ChevronDown size={15} aria-hidden className="text-muted transition-transform group-open:rotate-180 motion-reduce:transition-none" />
                <span className="sr-only">Choose another month</span>
              </summary>
              <div className={cn(menu, "left-1/2 w-[min(92vw,340px)] -translate-x-1/2 p-3")}>
                <div className="mb-2 flex items-center justify-between gap-2 px-1">
                  {fy - 1 >= 2000 ? <Link href={pnlHref(`${fy}-06`, tab)} className="min-h-9 text-[12px] font-bold text-link hover:underline">← {financialYearLabel(fy - 1)}</Link> : <span />}
                  <span className="text-[12.5px] font-extrabold text-ink">{financialYearLabel(fy)}</span>
                  {fy + 1 <= currentFy ? <Link href={pnlHref(`${fy + 1}-07`, tab)} className="min-h-9 text-[12px] font-bold text-link hover:underline">{financialYearLabel(fy + 1)} →</Link> : <span />}
                </div>
                <ol className="grid grid-cols-4 gap-1.5" aria-label="Months">
                  {months.map((m) => {
                    const future = m > currentMonth;
                    const on = m === month;
                    const label = monthLabel(m).slice(0, 3);
                    return (
                      <li key={m}>
                        {future ? (
                          <span aria-disabled className="flex min-h-11 items-center justify-center rounded-lg text-[13px] font-semibold text-faint opacity-50">{label}</span>
                        ) : (
                          <Link href={pnlHref(m, tab)} aria-current={on ? "page" : undefined} aria-label={monthLabel(m)} className={cn("flex min-h-11 items-center justify-center rounded-lg text-[13px] font-bold transition-colors", on ? "bg-brand text-white" : "text-body hover:bg-sub")}>
                            {label}
                          </Link>
                        )}
                      </li>
                    );
                  })}
                </ol>
              </div>
            </details>
            {nextOk ? (
              <Link href={pnlHref(next, tab)} aria-label={`Next month, ${monthLabel(next)}`} className={cn(step, "rounded-r-[10px] border-0 border-l border-line")}>
                <ChevronRight size={18} aria-hidden />
              </Link>
            ) : (
              <span aria-hidden className={cn(step, "rounded-r-[10px] border-0 border-l border-line opacity-35")}><ChevronRight size={18} /></span>
            )}
          </div>
          <span className={cn(box, "hidden h-11 items-center rounded-[10px] px-3.5 text-[14px] text-muted sm:inline-flex")}>
            Compared with <b className="ml-1.5 font-semibold text-ink">{monthLabel(prev)}</b>
          </span>
          <details className="group relative">
            <summary className="flex h-11 cursor-pointer list-none items-center gap-2 rounded-[10px] bg-brand px-[18px] text-[14px] font-semibold text-white transition-[filter] hover:brightness-95 [&::-webkit-details-marker]:hidden">
              <Download size={16} aria-hidden /> Export
            </summary>
            <div className={cn(menu, "right-0 w-[240px]")}>
              {[
                [`/api/reports/pnl/csv?m=${month}`, "The month, as a spreadsheet", false],
                [`/api/reports/pnl-products/csv?m=${month}`, "Every product, as a spreadsheet", false],
                [`/print/pnl?m=${month}`, "Print or save as PDF", true],
              ].map(([href, label, blank]) => (
                <a key={String(href)} href={String(href)} {...(blank ? { target: "_blank", rel: "noreferrer" } : {})} className="flex min-h-11 items-center rounded-lg px-3 text-[13.5px] font-semibold text-body hover:bg-sub hover:text-ink">
                  {label}
                </a>
              ))}
            </div>
          </details>
        </div>
      </div>

      <nav aria-label="Profit and loss pages" className="-mx-1 flex gap-1.5 overflow-x-auto border-b border-line px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {TABS.map((t) => (
          <Link
            key={t.id}
            href={pnlHref(month, t.id)}
            aria-current={t.id === tab ? "page" : undefined}
            className={cn(
              "relative inline-flex min-h-11 items-center whitespace-nowrap px-3.5 text-[15px] transition-colors",
              t.id === tab ? "font-semibold text-link after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:bg-brand" : "font-medium text-muted hover:text-ink",
            )}
          >
            {t.label}
          </Link>
        ))}
      </nav>
    </header>
  );
}
