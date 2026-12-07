"use client";

import { useCallback, useEffect, useRef, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Maximize2, X } from "lucide-react";

const DOCUMENT_PATH = /^\/sales\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/?$/i;

/*
 * A document opened from a list or a link peeks in from the right at half the screen, so the
 * list stays put behind it. It is the same page that opens full-screen on a refresh, a shared
 * link or a new tab (an intercepting route — see app/(app)/@drawer): this is only the frame.
 */
export function DocumentDrawer({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const panel = useRef<HTMLElement>(null);
  const close = useCallback(() => router.back(), [router]);

  // Moving from one document to another inside the drawer swaps it rather than stacking a
  // history entry, so Escape and the close button always land back on the list.
  const swapDocument = (e: React.MouseEvent) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = (e.target as HTMLElement).closest("a");
    if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
    const url = new URL(a.href, window.location.href);
    if (url.origin !== window.location.origin || !DOCUMENT_PATH.test(url.pathname)) return;
    e.preventDefault();
    e.stopPropagation();
    router.replace(url.pathname + url.search);
  };

  useEffect(() => {
    panel.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      // A dialog opened from inside the drawer (send, void, …) takes Escape first.
      if (document.querySelector('[aria-modal="true"]:not([data-document-drawer])')) return;
      close();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [close]);

  return (
    <div className="fixed inset-0 z-[60] flex justify-end">
      <div className="drawer-fade absolute inset-0 bg-[rgba(15,23,32,0.38)] backdrop-blur-[2px]" onClick={close} />
      <aside
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label="Document"
        data-document-drawer
        tabIndex={-1}
        className="drawer-in relative flex h-full w-full flex-col border-l border-line bg-app shadow-[-24px_0_60px_-20px_rgba(15,23,32,0.35)] outline-none md:w-1/2 md:min-w-[680px]"
      >
        <div className="flex shrink-0 items-center gap-2 border-b border-line bg-card px-4 py-2">
          <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-faint">Document</span>
          <div className="ml-auto flex items-center gap-1">
            <button
              type="button"
              // A plain navigation, so it opens the full page instead of being peeked again.
              onClick={() => window.location.assign(pathname)}
              className="inline-flex h-8 items-center gap-1.5 rounded-[9px] px-2.5 text-[12px] font-semibold text-muted hover:bg-sub hover:text-body"
            >
              <Maximize2 size={13} /> Open full page
            </button>
            <button
              type="button"
              onClick={close}
              aria-label="Close"
              className="grid size-8 place-items-center rounded-[9px] text-faint hover:bg-sub hover:text-body"
            >
              <X size={17} />
            </button>
          </div>
        </div>
        <div onClickCapture={swapDocument} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</div>
      </aside>
    </div>
  );
}
