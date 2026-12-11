"use client";

import { motion, useReducedMotion } from "framer-motion";
import { formatMUR } from "@/lib/money";
import { BUCKET_LABEL, BUCKETS, type AgeBucket, type BucketTotals } from "@/lib/purchasing/aging";
import { cn } from "@/lib/utils";

const FILL: Record<AgeBucket, string> = { current: "bg-mint", d30: "bg-amber", d60: "bg-warn-ink", d90: "bg-rose" };
const TEXT: Record<AgeBucket, string> = { current: "text-good-ink", d30: "text-warn-ink", d60: "text-warn-ink", d90: "text-bad-ink" };

/**
 * What is owed, split by how old the bills are. One proportional bar on top, four plain cards under it.
 * Every figure is printed, so the bar is a summary rather than the only way to read it.
 */
export function AgingBuckets({ buckets, total, className }: { buckets: BucketTotals; total: number; className?: string }) {
  const reduce = useReducedMotion();
  const positive = BUCKETS.reduce((s, b) => s + Math.max(0, buckets[b]), 0);
  return (
    <section aria-label="What is owed, by age" className={cn("rounded-3xl border border-line bg-card p-5 sm:p-6", className)}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-[12px] font-extrabold uppercase tracking-[0.12em] text-muted">Owed to suppliers</h2>
          <p className="num mt-1.5 font-display text-[34px] font-extrabold leading-none tracking-[-0.02em] text-ink">{formatMUR(total)}</p>
        </div>
        <p className="max-w-[320px] text-[12.5px] leading-5 text-muted">Counted from the bill date. Supplier credit notes are taken off.</p>
      </div>
      <div className="mt-4 flex h-3 overflow-hidden rounded-full bg-band" role="img" aria-label={BUCKETS.map((b) => `${BUCKET_LABEL[b]} ${formatMUR(buckets[b])}`).join(", ")}>
        {positive > 0 &&
          BUCKETS.map((b) => {
            const share = (Math.max(0, buckets[b]) / positive) * 100;
            return share > 0 ? (
              <motion.div
                key={b}
                className={cn("h-full", FILL[b])}
                initial={reduce ? false : { width: 0 }}
                animate={{ width: `${share}%` }}
                transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 160, damping: 26 }}
              />
            ) : null;
          })}
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {BUCKETS.map((b) => (
          <div key={b} className="rounded-2xl bg-sub p-3.5">
            <dt className="flex items-center gap-2 text-[12px] font-bold text-muted">
              <span aria-hidden className={cn("size-2.5 rounded-full", FILL[b])} />
              {BUCKET_LABEL[b]}
            </dt>
            <dd className={cn("num mt-1.5 text-[17px] font-extrabold", buckets[b] === 0 ? "text-ink" : TEXT[b])}>{formatMUR(buckets[b])}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
