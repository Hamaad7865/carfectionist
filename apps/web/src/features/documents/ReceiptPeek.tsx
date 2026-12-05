"use client";

import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ReceiptCard } from "@/components/pdf/ReceiptCard";
import type { ReceiptData } from "@/lib/supabase/queries/receipt";
import { placePeek } from "./peek-placement";

/*
 * A bill link that peeks: hover it (or long-press on a tablet) and the receipt slip springs
 * out beside it, iPhone-style, without leaving the page. Click still opens the bill.
 *
 * Speed comes from three things: the slip data is fetched the moment the pointer enters the
 * row (`warmReceipt`), kept for a minute, and once one peek is showing, the next one opens
 * with no delay so you can run the cursor down a column of bills.
 */

const TTL_MS = 60_000;
const OPEN_DELAY_MS = 110;
const CLOSE_DELAY_MS = 140;
const LONG_PRESS_MS = 380;
const PAPER = "#faf7f1";

const pending = new Map<string, { at: number; p: Promise<ReceiptData | null> }>();
const ready = new Map<string, { at: number; r: ReceiptData }>();

function fresh(at: number) {
  return Date.now() - at < TTL_MS;
}

/** Start loading a bill's slip (and its logo) so a peek can open on it instantly. */
export function warmReceipt(docId: string): Promise<ReceiptData | null> {
  const hit = pending.get(docId);
  if (hit && fresh(hit.at)) return hit.p;
  const p = fetch(`/api/documents/${docId}/receipt`, { credentials: "same-origin" })
    .then((res) => (res.ok ? (res.json() as Promise<ReceiptData>) : null))
    .catch(() => null)
    .then((r) => {
      if (r) {
        ready.set(docId, { at: Date.now(), r });
        if (r.logoUrl && typeof Image !== "undefined") new Image().src = r.logoUrl;
      } else if (pending.get(docId)?.p === p) {
        pending.delete(docId); // let the next hover try again
      }
      return r;
    });
  pending.set(docId, { at: Date.now(), p });
  return p;
}

function readyReceipt(docId: string): ReceiptData | undefined {
  const hit = ready.get(docId);
  return hit && fresh(hit.at) ? hit.r : undefined;
}

// Only one peek on screen; handing over to the next one is immediate.
let active: { owner: symbol; dismiss: () => void } | null = null;
let lastClosedAt = 0;

function reducedMotion() {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

type Mode = "hover" | "press";

export function ReceiptPeek({
  docId,
  href,
  label,
  title,
  className,
  scroll,
  children,
}: {
  docId: string;
  href: string;
  /** The bill number, shown under the slip. */
  label: string;
  title?: string;
  className?: string;
  /** Passed to the Link — false keeps the page where it is (e.g. a ?receipt= modal). */
  scroll?: boolean;
  children: ReactNode;
}) {
  const [me] = useState(() => Symbol("peek"));
  const anchorRef = useRef<HTMLAnchorElement>(null);
  const peekRef = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<Mode | null>(null);
  const modeRef = useRef<Mode | null>(null);
  // undefined = still loading, null = couldn't load
  const [data, setData] = useState<ReceiptData | null | undefined>(undefined);
  const timers = useRef<{ open?: number; close?: number; press?: number }>({});
  const pressAt = useRef<{ x: number; y: number } | null>(null);
  const swallowClick = useRef(false);
  const leaving = useRef<Animation | null>(null);

  const dismiss = useCallback(() => {
    clearTimeout(timers.current.open);
    clearTimeout(timers.current.close);
    leaving.current?.cancel();
    leaving.current = null;
    if (active?.owner === me) active = null;
    if (modeRef.current) lastClosedAt = Date.now();
    modeRef.current = null;
    setMode(null);
  }, [me]);

  const show = useCallback(
    (m: Mode) => {
      clearTimeout(timers.current.open);
      clearTimeout(timers.current.close);
      leaving.current?.cancel();
      leaving.current = null;
      if (active && active.owner !== me) active.dismiss();
      active = { owner: me, dismiss };
      const cached = readyReceipt(docId);
      setData(cached);
      if (!cached) void warmReceipt(docId).then(setData);
      modeRef.current = m;
      setMode(m);
    },
    [docId, dismiss, me],
  );

  const hide = useCallback(() => {
    clearTimeout(timers.current.open);
    const el = peekRef.current;
    if (!modeRef.current || !el || reducedMotion() || typeof el.animate !== "function") return dismiss();
    if (leaving.current) return;
    const a = el.animate(
      [{ opacity: 1, transform: "scale(1)" }, { opacity: 0, transform: "scale(0.94)" }],
      { duration: 120, easing: "cubic-bezier(0.4, 0, 1, 1)", fill: "forwards" },
    );
    leaving.current = a;
    a.onfinish = () => {
      if (leaving.current === a) dismiss();
    };
  }, [dismiss]);

  const hideSoon = () => {
    clearTimeout(timers.current.close);
    timers.current.close = window.setTimeout(hide, CLOSE_DELAY_MS);
  };

  // Place beside the link before paint; again when the slip arrives and changes height.
  useLayoutEffect(() => {
    const el = peekRef.current;
    const a = anchorRef.current?.getBoundingClientRect();
    if (!mode || !el || !a) return;
    const p = placePeek(a, { width: el.offsetWidth, height: el.offsetHeight }, { width: window.innerWidth, height: window.innerHeight });
    el.style.left = `${p.left}px`;
    el.style.top = `${p.top}px`;
    el.style.transformOrigin = `${p.originX}px ${p.originY}px`;
  }, [mode, data]);

  // The pop: grows out of the link with a slight overshoot.
  useLayoutEffect(() => {
    const el = peekRef.current;
    if (!mode || !el || typeof el.animate !== "function") return;
    if (reducedMotion()) {
      el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 90 });
      return;
    }
    el.animate(
      [
        { opacity: 0, transform: "scale(0.84)", filter: "blur(5px)" },
        { opacity: 1, transform: "scale(1.015)", filter: "blur(0px)", offset: 0.65 },
        { opacity: 1, transform: "scale(1)", filter: "blur(0px)" },
      ],
      { duration: 300, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
    );
  }, [mode]);

  useEffect(() => {
    if (!mode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") dismiss();
    };
    // A fixed peek would drift from its link — close on page scroll, not on scrolling the slip.
    const onScroll = (e: Event) => {
      if (e.target instanceof Node && peekRef.current?.contains(e.target)) return;
      dismiss();
    };
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, { capture: true, passive: true });
    window.addEventListener("resize", dismiss);
    return () => {
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll, { capture: true });
      window.removeEventListener("resize", dismiss);
    };
  }, [mode, dismiss]);

  useEffect(() => {
    const t = timers.current;
    return () => {
      clearTimeout(t.open);
      clearTimeout(t.close);
      clearTimeout(t.press);
      if (active?.owner === me) active = null;
    };
  }, [me]);

  // Rows rendered on the server can't warm the slip themselves: mark the row
  // `data-peek-row` and the slip starts loading as soon as the pointer enters it.
  useEffect(() => {
    const row = anchorRef.current?.closest<HTMLElement>("[data-peek-row]");
    if (!row) return;
    const warm = (e: PointerEvent) => {
      if (e.pointerType === "mouse") void warmReceipt(docId);
    };
    row.addEventListener("pointerenter", warm);
    return () => row.removeEventListener("pointerenter", warm);
  }, [docId]);

  const cancelPress = () => {
    clearTimeout(timers.current.press);
    pressAt.current = null;
  };

  const anchorStyle: CSSProperties = { WebkitTouchCallout: "none", WebkitUserSelect: "none", userSelect: "none" };

  return (
    <>
      <Link
        ref={anchorRef}
        href={href}
        scroll={scroll}
        title={title}
        className={className}
        style={anchorStyle}
        aria-haspopup="dialog"
        aria-expanded={mode !== null}
        onPointerEnter={(e) => {
          if (e.pointerType !== "mouse") return;
          void warmReceipt(docId);
          clearTimeout(timers.current.close);
          if (modeRef.current) return;
          const streak = active !== null || Date.now() - lastClosedAt < 450;
          clearTimeout(timers.current.open);
          timers.current.open = window.setTimeout(() => show("hover"), streak ? 0 : OPEN_DELAY_MS);
        }}
        onPointerLeave={(e) => {
          if (e.pointerType !== "mouse") return;
          clearTimeout(timers.current.open);
          if (modeRef.current === "hover") hideSoon();
        }}
        onFocus={(e) => {
          if (e.currentTarget.matches(":focus-visible")) show("hover");
        }}
        onBlur={() => {
          if (modeRef.current === "hover") hideSoon();
        }}
        onPointerDown={(e) => {
          swallowClick.current = false;
          if (e.pointerType === "mouse") return;
          void warmReceipt(docId);
          pressAt.current = { x: e.clientX, y: e.clientY };
          clearTimeout(timers.current.press);
          timers.current.press = window.setTimeout(() => {
            pressAt.current = null;
            swallowClick.current = true;
            navigator.vibrate?.(8);
            show("press");
          }, LONG_PRESS_MS);
        }}
        onPointerMove={(e) => {
          const p = pressAt.current;
          if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 8) cancelPress();
        }}
        onPointerUp={cancelPress}
        onPointerCancel={cancelPress}
        onContextMenu={(e) => {
          if (pressAt.current || modeRef.current === "press") e.preventDefault();
        }}
        onClick={(e) => {
          if (swallowClick.current) {
            e.preventDefault();
            swallowClick.current = false;
            return;
          }
          dismiss();
        }}
      >
        {children}
      </Link>
      {mode &&
        createPortal(
          <>
            {mode === "press" && (
              <div
                aria-hidden
                className="fixed inset-0 z-[60] bg-black/25 backdrop-blur-[3px]"
                onPointerDown={(e) => {
                  e.preventDefault();
                  hide();
                }}
              />
            )}
            <div
              ref={peekRef}
              role="dialog"
              aria-label={`Receipt ${label}`}
              className="fixed z-[61] flex w-[300px] flex-col"
              style={{ left: 0, top: 0, maxHeight: "min(640px, calc(100vh - 24px))", willChange: "transform, opacity" }}
              onPointerEnter={(e) => {
                if (e.pointerType === "mouse") clearTimeout(timers.current.close);
              }}
              onPointerLeave={(e) => {
                if (e.pointerType === "mouse" && modeRef.current === "hover") hideSoon();
              }}
            >
              <Link
                href={href}
                scroll={scroll}
                tabIndex={-1}
                onClick={dismiss}
                className="block min-h-0 flex-1 overflow-y-auto overscroll-contain rounded-[3px] [scrollbar-width:thin]"
                style={{ filter: "drop-shadow(0 18px 38px rgba(8,14,22,0.32)) drop-shadow(0 2px 6px rgba(8,14,22,0.18))" }}
              >
                {data ? <ReceiptCard r={data} /> : data === null ? <SlipMessage /> : <SlipSkeleton />}
              </Link>
              <div className="mt-2.5 flex items-center justify-between gap-3 self-center rounded-full border border-line bg-card px-3.5 py-1.5 text-[11.5px] text-muted shadow-[0_6px_18px_rgba(8,14,22,0.16)]">
                <span className="num font-bold text-body">{label}</span>
                <span aria-hidden className="h-3 w-px bg-line-2" />
                <span>{mode === "press" ? "Tap to open" : "Click to open"}</span>
              </div>
            </div>
          </>,
          document.body,
        )}
    </>
  );
}

function SlipSkeleton() {
  const bar = (w: string, h = 7, mt = 8): CSSProperties => ({ width: w, height: h, marginTop: mt, borderRadius: 3, background: "#e7e0d2" });
  return (
    <div aria-busy className="animate-pulse motion-reduce:animate-none" style={{ background: PAPER, padding: "26px 20px 24px", height: 380 }}>
      <div style={{ ...bar("46%", 12, 0), margin: "0 auto" }} />
      <div style={{ ...bar("62%"), margin: "8px auto 0" }} />
      <div style={{ ...bar("38%"), margin: "6px auto 22px" }} />
      {["92%", "78%", "86%", "70%", "88%"].map((w, i) => (
        <div key={i} style={bar(w, 7, 12)} />
      ))}
      <div style={{ ...bar("100%", 1, 22) }} />
      <div style={{ ...bar("52%", 11, 14), marginLeft: "auto" }} />
    </div>
  );
}

function SlipMessage() {
  return (
    <div style={{ background: PAPER, color: "#37352f", padding: "40px 24px", textAlign: "center", fontSize: 12, lineHeight: 1.5 }}>
      This receipt didn&apos;t load. Click to open the bill.
    </div>
  );
}
