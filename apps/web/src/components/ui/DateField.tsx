"use client";

import { useRef, useState } from "react";
import { CalendarDays } from "lucide-react";
import { Calendar, parseISODate, toISODate } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { muToday } from "@/lib/mu-date";
import { cn } from "@/lib/utils";

const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-09-04" → "4 Sep 2026". Hand-rolled (no Intl) so server and browser agree. */
export function formatDay(iso: string): string {
  const d = parseISODate(iso);
  return d ? `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]} ${d.getFullYear()}` : "";
}

const DEFAULT_TIME = "09:00";

/** Split a "yyyy-mm-ddTHH:mm" local wall-clock value into its day and time. */
export function splitLocal(value: string): { date: string; time: string } {
  const date = value.slice(0, 10);
  return { date: parseISODate(date) ? date : "", time: /^\d{2}:\d{2}$/.test(value.slice(11, 16)) ? value.slice(11, 16) : "" };
}

interface DateFieldProps {
  /** "yyyy-mm-dd", or "" for none. */
  value: string;
  onChange: (value: string) => void;
  /** Styles the trigger, so it can wear `inputCls` / a panel's own field class. */
  className?: string;
  min?: string;
  max?: string;
  disabled?: boolean;
  /** Required fields offer no Clear. */
  required?: boolean;
  placeholder?: string;
  id?: string;
  "aria-label"?: string;
}

/** A date field that opens the EasyUI calendar in place of the browser's native picker. */
export function DateField({
  value,
  onChange,
  className,
  min,
  max,
  disabled,
  required,
  placeholder = "Select date",
  id,
  "aria-label": ariaLabel,
}: DateFieldProps) {
  const [open, setOpen] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);
  const picked = parseISODate(value);
  const minDate = parseISODate(min) ?? undefined;
  const maxDate = parseISODate(max) ?? undefined;
  const today = toISODate(parseISODate(muToday()) ?? new Date());
  const todayOff = (!!min && today < min) || (!!max && today > max);

  const commit = (next: string) => {
    onChange(next);
    setOpen(false);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          id={id}
          disabled={disabled}
          aria-label={ariaLabel}
          className={cn("flex items-center justify-between gap-2 text-left", className)}
        >
          <span className={cn("min-w-0 truncate", !picked && "text-faint")}>{picked ? formatDay(value) : placeholder}</span>
          <CalendarDays aria-hidden className="size-4 shrink-0 text-faint" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        ref={contentRef}
        className="w-[284px] p-3"
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          contentRef.current?.querySelector<HTMLElement>('[data-date][tabindex="0"]')?.focus();
        }}
        // Escape closes the calendar only, not the dialog that hosts the field.
        onEscapeKeyDown={(e) => e.stopPropagation()}
      >
        <Calendar
          mode="single"
          value={picked}
          minDate={minDate}
          maxDate={maxDate}
          onChange={(d) => {
            if (d) commit(toISODate(d));
          }}
        />
        <div className="mt-2 flex items-center justify-between border-t border-line pt-2">
          <button
            type="button"
            disabled={todayOff}
            onClick={() => commit(today)}
            className="rounded-lg px-2 py-1 text-[12.5px] font-semibold text-link hover:bg-sub disabled:pointer-events-none disabled:opacity-40"
          >
            Today
          </button>
          {!required && (
            <button
              type="button"
              disabled={!picked}
              onClick={() => commit("")}
              className="rounded-lg px-2 py-1 text-[12.5px] font-semibold text-muted hover:bg-sub hover:text-ink disabled:pointer-events-none disabled:opacity-40"
            >
              Clear
            </button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

interface DateTimeFieldProps extends Omit<DateFieldProps, "min" | "max"> {
  /** "yyyy-mm-ddTHH:mm" local wall-clock, or "". */
  value: string;
  /** Earliest allowed "yyyy-mm-ddTHH:mm". */
  min?: string;
  /** Styles the outer row (the day and time controls sit side by side). */
  wrapperClassName?: string;
}

/** The EasyUI calendar for the day, a time input beside it. Value is local wall-clock
 *  "yyyy-mm-ddTHH:mm", so `new Date(value)` reads it back as the same local instant. */
export function DateTimeField({
  value,
  onChange,
  className,
  wrapperClassName,
  min,
  disabled,
  required,
  placeholder,
  id,
  "aria-label": ariaLabel,
}: DateTimeFieldProps) {
  const { date, time } = splitLocal(value);
  const [draft, setDraft] = useState(time);
  const [seenTime, setSeenTime] = useState(time);
  if (time !== seenTime) {
    setSeenTime(time);
    setDraft(time);
  }

  const emit = (nextDate: string, nextTime: string) => {
    let next = `${nextDate}T${nextTime}`;
    if (min && next < min) {
      next = min;
      setDraft(min.slice(11, 16));
    }
    onChange(next);
  };

  return (
    <div className={cn("flex items-center gap-2", wrapperClassName)}>
      <DateField
        id={id}
        aria-label={ariaLabel ? `${ariaLabel} — date` : undefined}
        value={date}
        className={cn(className, "min-w-0 flex-1")}
        min={min?.slice(0, 10)}
        disabled={disabled}
        required={required}
        placeholder={placeholder}
        onChange={(d) => (d ? emit(d, time || DEFAULT_TIME) : onChange(""))}
      />
      <input
        type="time"
        value={draft}
        disabled={disabled}
        aria-label={ariaLabel ? `${ariaLabel} — time` : "Time"}
        onChange={(e) => {
          setDraft(e.target.value);
          if (e.target.value) emit(date || toISODate(parseISODate(muToday()) ?? new Date()), e.target.value);
        }}
        onBlur={() => {
          if (!draft) setDraft(time);
        }}
        className={cn(className, "w-[104px] shrink-0 px-2.5")}
      />
    </div>
  );
}
