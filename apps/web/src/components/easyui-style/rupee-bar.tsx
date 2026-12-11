import { formatMUR } from "@/lib/money";
import { cn } from "@/lib/utils";

const GOODS = "bg-faint";
const BILLS = "bg-[color-mix(in_oklab,var(--color-brand)_32%,var(--color-card))]";
const KEPT = "bg-brand";

/**
 * "Where did each Rs 100 of sales go?": one bar split into what the goods cost, what the bills took and
 * what was kept, with every part written out underneath (the bar is never the only way to read it).
 * A loss has no "kept" part: the bar is then all outflow and the last row says by how much it ran over.
 */
export function SplitBar({
  revenueCents,
  cogsCents,
  expensesCents,
  className,
}: {
  revenueCents: number;
  cogsCents: number;
  expensesCents: number;
  className?: string;
}) {
  const goods = Math.max(0, cogsCents);
  const bills = Math.max(0, expensesCents);
  const keptCents = revenueCents - cogsCents - expensesCents;
  const whole = Math.max(revenueCents, goods + bills, 1);
  const width = (cents: number) => (Math.max(0, cents) / whole) * 100;
  const share = (cents: number) => (revenueCents > 0 ? `${((cents / revenueCents) * 100).toFixed(1)}%` : "-");
  const rows = [
    { key: "goods", label: "Goods cost", cents: goods, dot: GOODS, w: width(goods), strong: false },
    { key: "bills", label: "Bills of the month", cents: bills, dot: BILLS, w: width(bills), strong: false },
    { key: "kept", label: keptCents >= 0 ? "Kept" : "Over by", cents: Math.abs(keptCents), dot: keptCents >= 0 ? KEPT : "bg-rose", w: keptCents >= 0 ? width(keptCents) : 0, strong: true },
  ];
  return (
    <div className={className}>
      <div
        className="flex h-3.5 gap-[3px]"
        role="img"
        aria-label={
          revenueCents > 0
            ? `Of every Rs 100 sold: Rs ${((goods / revenueCents) * 100).toFixed(1)} went on goods, Rs ${((bills / revenueCents) * 100).toFixed(1)} on bills, ${keptCents >= 0 ? `Rs ${((keptCents / revenueCents) * 100).toFixed(1)} was kept` : "and the month ran at a loss"}`
            : "Nothing was sold this month"
        }
      >
        {rows.map((r, i) =>
          r.w > 0 ? (
            <span
              key={r.key}
              className={cn("pnl-grow h-full first:rounded-l-full last:rounded-r-full rounded-[3px]", r.dot)}
              style={{ width: `${r.w}%`, ["--d" as string]: `${0.55 + i * 0.1}s` }}
            />
          ) : null,
        )}
      </div>
      <dl className="mt-3">
        {rows.map((r) => (
          <div key={r.key} className="flex items-center justify-between gap-3 border-t border-line py-3">
            <dt className={cn("flex items-center gap-2.5 text-[14px] text-ink", r.strong ? "font-semibold" : "font-medium")}>
              <span aria-hidden className={cn("size-2.5 rounded-[3px]", r.dot)} />
              {r.label}
            </dt>
            <dd className={cn("num text-right text-[14px] text-ink", r.strong ? "font-semibold" : "font-medium")}>
              {formatMUR(r.cents)} <span className="ml-1.5 font-medium text-muted">{keptCents < 0 && r.key === "kept" ? "" : share(r.cents)}</span>
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
