import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { TONE_SOFT, TONE_SOLID, type Tone } from "./tone";

/** A rounded status label. The dot is a redundant cue: the words carry the meaning. */
export function StatusPill({
  tone = "neutral",
  children,
  dot = true,
  className,
}: {
  tone?: Tone;
  children: ReactNode;
  dot?: boolean;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex h-[26px] items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-[12px] font-bold",
        TONE_SOFT[tone],
        className,
      )}
    >
      {dot && <span aria-hidden className={cn("size-[7px] rounded-full", TONE_SOLID[tone])} />}
      {children}
    </span>
  );
}
