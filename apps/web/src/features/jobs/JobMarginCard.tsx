import { AlertTriangle } from "lucide-react";
import { formatMUR } from "@/lib/money";
import type { JobMargin } from "@/lib/purchasing/job-margin";
import { cn } from "@/lib/utils";

/** True margin of a job: invoiced (no VAT) minus what the goods cost. Estimates and unknowns are said out loud. */
export function JobMarginCard({ margin }: { margin: JobMargin }) {
  const cost = margin.recordedCostCents + margin.estimatedCostCents;
  return (
    <section className="mx-auto max-w-3xl p-4 pt-0 sm:p-6 sm:pt-0" aria-labelledby="job-margin-heading">
      <div className="rounded-[15px] border border-line bg-card p-4 sm:p-5">
        <h2 id="job-margin-heading" className="font-display text-[15px] font-bold text-ink">What this job really earned</h2>
        <dl className="mt-3 grid grid-cols-3 gap-3">
          {[
            ["Invoiced (no VAT)", formatMUR(margin.revenueCents)],
            ["Goods cost", formatMUR(cost)],
            ["Left over", `${formatMUR(margin.grossCents)}${margin.marginPct == null ? "" : ` · ${margin.marginPct.toFixed(1)}%`}`],
          ].map(([label, value], i) => (
            <div key={label} className="rounded-xl bg-sub p-3">
              <dt className="text-[11.5px] font-bold text-muted">{label}</dt>
              <dd className={cn("num mt-1 text-[14px] font-extrabold", i === 2 && margin.grossCents < 0 ? "text-bad-ink" : "text-ink")}>{value}</dd>
            </div>
          ))}
        </dl>
        {margin.provisional && (
          <p className="mt-3 flex items-start gap-2 rounded-xl bg-warn-soft px-3 py-2.5 text-[12.5px] leading-5 text-warn-ink">
            <AlertTriangle size={14} aria-hidden className="mt-1 shrink-0" />
            <span>
              Not final.
              {margin.estimatedLines.length > 0 && ` ${formatMUR(margin.estimatedCostCents)} of the cost is estimated at today's cost from the latest supplier bill (${margin.estimatedLines.join(", ")}).`}
              {margin.unknownLines.length > 0 && ` ${formatMUR(margin.unknownRevenueCents)} was sold with no cost on record (${margin.unknownLines.join(", ")}), so it counts as pure profit for now.`}
            </span>
          </p>
        )}
      </div>
    </section>
  );
}
