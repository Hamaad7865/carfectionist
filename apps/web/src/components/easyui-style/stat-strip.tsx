import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { TONE_TEXT, type Tone } from "./tone";

export interface StatStripItem {
  label: string;
  /** The big figure, already formatted. */
  value: ReactNode;
  /** Small word after the figure ("products", "below target"). */
  unit?: string;
  /** One plain line under the figure saying what it counts. */
  note: string;
  tone?: Tone;
}

/** A row of real figures divided by hairlines. Every cell says what it counts: no empty chips. */
export function StatStrip({ items, className }: { items: StatStripItem[]; className?: string }) {
  return (
    <dl
      className={cn(
        "grid grid-cols-1 overflow-hidden rounded-[18px] border border-line bg-card sm:grid-cols-2 xl:grid-cols-4",
        className,
      )}
    >
      {items.map((item, index) => (
        <div
          key={item.label}
          className={cn(
            "px-5 py-4 sm:px-6 sm:py-5",
            index > 0 && "border-t border-line sm:border-t-0",
            index % 2 === 1 && "sm:border-l sm:border-line",
            index >= 2 && "sm:border-t sm:border-line xl:border-t-0",
            index > 0 && "xl:border-l xl:border-line",
          )}
        >
          <dt className="text-[12px] font-bold text-muted">{item.label}</dt>
          <dd className="mt-2">
            <span className={cn("num text-[24px] font-semibold leading-none tracking-[-0.02em]", item.tone ? TONE_TEXT[item.tone] : "text-ink")}>
              {item.value}
            </span>
            {item.unit && <span className="ml-1.5 text-[13px] font-semibold text-muted">{item.unit}</span>}
            <span className="mt-1.5 block text-[12px] text-muted">{item.note}</span>
          </dd>
        </div>
      ))}
    </dl>
  );
}
