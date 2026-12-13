"use client";

import { useEffect, useState } from "react";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

export const TIMELINE = [
  "Pages stored safely",
  "Reading the printed text",
  "Matching the supplier",
  "Matching lines to products",
  "Checking the maths",
] as const;

/** Little lines that rotate under the active step so the screen is visibly alive. Cosmetic only:
 *  they never state a result, the real figures replace them the moment the reader answers. */
const LIVE_HINTS: readonly (readonly string[])[] = [
  ["Saving the pages privately…"],
  ["Straightening the pages…", "Reading the printed text…", "Picking out every line…"],
  ["Looking through your suppliers…", "Weighing up the closest match…"],
  ["Searching your catalogue…", "Pairing each line with a product…", "Flagging the ones that need a choice…"],
  ["Adding up the lines…", "Comparing with the printed total…"],
];

/** Gap between each step finishing when the answer lands, so the ticks cascade instead of snapping. */
const CASCADE_MS = 170;

export type StepperPhase = "idle" | "reading" | "done";

/** A running clock, mounted only while a read is in progress so it always starts from 0:00. */
export function ElapsedChip() {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const started = Date.now();
    const timer = window.setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-sub px-2.5 py-1 text-[11px] font-bold tabular-nums text-muted">
      <span aria-hidden className="scan-blink size-1.5 rounded-full bg-link" />
      {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
    </span>
  );
}

function LiveHint({ hints }: { hints: readonly string[] }) {
  const [index, setIndex] = useState(0);
  useEffect(() => {
    if (hints.length < 2) return;
    const timer = window.setInterval(() => setIndex((n) => (n + 1) % hints.length), 1900);
    return () => window.clearInterval(timer);
  }, [hints]);
  return (
    <span key={index} className="scan-rise inline-block">
      {hints[index]}
    </span>
  );
}

export function ScanStepper({
  phase,
  activeStep,
  uploadedCount,
  notes,
}: {
  phase: StepperPhase;
  /** The step being worked on while reading (0-based). After the answer lands it keeps the step
   *  it had reached, so the finishing ticks cascade on from there. */
  activeStep: number;
  uploadedCount: number;
  /** Real results per step, shown once the reader has answered. */
  notes: readonly string[];
}) {
  return (
    <ol className="mt-6 flex flex-col">
      {TIMELINE.map((title, i) => {
        const complete = phase === "done" ? true : phase === "reading" ? activeStep > i : i === 0 && uploadedCount > 0;
        const active = phase === "reading" && activeStep === i;
        const delay = phase === "done" ? Math.max(0, i - activeStep) * CASCADE_MS : 0;
        const last = i === TIMELINE.length - 1;

        let status: React.ReactNode;
        if (phase === "idle") {
          status =
            i === 0 && uploadedCount > 0
              ? `${uploadedCount} file${uploadedCount === 1 ? "" : "s"} uploaded and waiting`
              : "Waiting to start";
        } else if (complete) {
          status = notes[i] || "Done";
        } else if (active) {
          status = <LiveHint hints={LIVE_HINTS[i]} />;
        } else {
          status = "Up next";
        }

        return (
          <li key={title} className="flex gap-4" aria-current={active ? "step" : undefined}>
            <div className="flex flex-col items-center">
              <span className="relative grid size-7 shrink-0 place-items-center">
                {active && (
                  <svg aria-hidden viewBox="0 0 38 38" className="scan-orbit pointer-events-none absolute -inset-[5px] size-[38px]">
                    <circle
                      cx="19"
                      cy="19"
                      r="17"
                      fill="none"
                      stroke="var(--color-link)"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeDasharray="30 80"
                    />
                  </svg>
                )}
                <span
                  aria-hidden
                  style={{ transitionDelay: `${delay}ms` }}
                  className={cn(
                    "relative grid size-7 place-items-center rounded-full text-[12px] font-extrabold transition-[background-color,color,box-shadow] duration-500 motion-reduce:transition-none",
                    complete && "bg-mint text-white",
                    active && "scan-pulse bg-link text-card shadow-[0_0_0_4px_color-mix(in_oklab,var(--color-link)_22%,transparent)]",
                    !complete && !active && "bg-sub text-muted",
                  )}
                >
                  {complete ? (
                    <Check
                      key={`tick-${phase === "done"}`}
                      size={14}
                      strokeWidth={3}
                      className="animate-pop-check"
                      style={{ animationDelay: `${delay}ms` }}
                    />
                  ) : (
                    i + 1
                  )}
                </span>
              </span>
              {!last && (
                <span aria-hidden className="relative mt-1 min-h-3.5 w-0.5 flex-1 overflow-hidden rounded-full bg-line-2">
                  <span
                    style={{ transform: complete ? "scaleY(1)" : "scaleY(0)", transitionDelay: `${delay}ms` }}
                    className="absolute inset-0 origin-top bg-mint transition-transform duration-500 ease-out motion-reduce:transition-none"
                  />
                  {active && <span className="scan-flow absolute inset-x-0 top-0 h-full bg-gradient-to-b from-transparent via-link to-transparent" />}
                </span>
              )}
            </div>
            <div className="min-w-0 flex-1 pb-5">
              <p
                className={cn(
                  "text-[14.5px] font-extrabold leading-7 transition-colors duration-500 motion-reduce:transition-none",
                  complete || active ? "text-ink" : "text-muted",
                )}
                style={{ transitionDelay: `${delay}ms` }}
              >
                {title}
              </p>
              <p
                key={`${phase === "done" ? "done" : complete ? "c" : active ? "a" : "w"}`}
                style={{ "--d": `${delay}ms` } as React.CSSProperties}
                className={cn(
                  "scan-rise text-[12.5px] leading-5",
                  active ? "font-semibold text-link" : complete ? "text-body" : "text-muted",
                )}
              >
                {status}
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
