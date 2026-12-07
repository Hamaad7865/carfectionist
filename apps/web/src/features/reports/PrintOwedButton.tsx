"use client";

import { useEffect, useRef, useState } from "react";
import { Printer } from "lucide-react";
import { MorphingButton, type ButtonStatusState, type MorphingButtonProps } from "@/components/ui/morphing-button";

// "Print who owes what": asks the server for the A4 PDF of every customer with a balance and
// opens it in a new tab, ready to print. The PDF is rendered by a headless browser and takes a
// few seconds, which is what the morphing button's loading state is for.

const SHOW_RESULT_MS = 2800;
const FAILURE: Record<number, string> = { 401: "Sign in again", 403: "Not allowed", 503: "PDF unavailable" };

const WAITING_TAB =
  "font:14px system-ui,sans-serif;color:#5b6b7a;display:grid;place-items:center;height:100vh;margin:0";

function showWaiting(tab: Window) {
  try {
    tab.document.title = "Who owes what";
    tab.document.body.setAttribute("style", WAITING_TAB);
    tab.document.body.textContent = "Preparing your PDF…";
  } catch {
    /* a blank tab is fine too */
  }
}

function download(href: string, name: string) {
  const a = document.createElement("a");
  a.href = href;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export function PrintOwedButton({
  query = "",
  compact = false,
  variant = "secondary",
  size,
  className,
}: {
  /** The customer search the sheet is narrowed to; empty prints everyone who owes. */
  query?: string;
  /** Shorter labels, for a button that sits inside a card. */
  compact?: boolean;
  variant?: MorphingButtonProps["variant"];
  size?: MorphingButtonProps["size"];
  className?: string;
}) {
  const [status, setStatus] = useState<ButtonStatusState>("idle");
  const [failure, setFailure] = useState<{ label: string; detail: string } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  const settle = (next: ButtonStatusState) => {
    setStatus(next);
    timer.current = setTimeout(() => setStatus("idle"), SHOW_RESULT_MS);
  };

  async function print() {
    clearTimeout(timer.current);
    setFailure(null);
    // The tab is opened here, inside the click: a browser only allows it while the click still
    // counts as the user's own, and the PDF arrives seconds later.
    const tab = window.open("", "_blank");
    if (tab) showWaiting(tab);
    setStatus("loading");

    try {
      const res = await fetch(`/api/reports/owed/pdf${query ? `?q=${encodeURIComponent(query)}` : ""}`, { cache: "no-store" });
      if (!res.ok || !res.headers.get("content-type")?.includes("pdf")) {
        const detail = (await res.text().catch(() => "")).slice(0, 300);
        setFailure({ label: FAILURE[res.status] ?? "Try again", detail: detail || `The server answered ${res.status}.` });
        tab?.close();
        return settle("error");
      }
      const href = URL.createObjectURL(await res.blob());
      // Held for a while: the tab reads the file from it, and a reload should still work.
      setTimeout(() => URL.revokeObjectURL(href), 10 * 60_000);
      if (!tab) {
        // Pop-ups are blocked, so hand over the file instead.
        download(href, "who-owes-what.pdf");
      } else if (tab.closed) {
        // They closed the tab while it was preparing — they've changed their mind.
        return setStatus("idle");
      } else {
        tab.location.replace(href);
      }
      settle("success");
    } catch {
      setFailure({ label: "Try again", detail: "Couldn't reach the server." });
      tab?.close();
      settle("error");
    }
  }

  return (
    <MorphingButton
      status={status}
      variant={variant}
      size={size ?? (compact ? "sm" : "md")}
      idleText={compact ? "Print" : "Print who owes"}
      loadingText={compact ? "Preparing…" : "Preparing PDF…"}
      successText={compact ? "Opened" : "PDF opened"}
      errorText={failure?.label ?? "Try again"}
      idleIcon={<Printer className="size-3.5" />}
      onClick={print}
      title={status === "error" && failure ? failure.detail : undefined}
      aria-label="Print who owes what as a PDF"
      className={className}
    />
  );
}
