"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Printer, Download, Share2, ChevronDown, Mail, MessageCircle, Link2, Check, Laptop } from "lucide-react";
import { btn } from "@/components/ui/button";
import { useDeviceWhatsAppShare, useWhatsApp } from "@/components/shell/ShopFeatures";
import { DeviceWhatsAppShare } from "@/components/DeviceWhatsAppShare";
import { shareCaption } from "@/lib/whatsapp-share";
import { publicDocLinkAction } from "./actions";
import { SendDocumentDialog } from "./SendDocumentDialog";
import { queuePrintAction } from "@/features/settings/print-actions";

// The "Customise & Share" action set on a document: Print · Download ·
// Email/WhatsApp▾ — the split button opens a menu of Send Email / Send WhatsApp
// / Copy link. Send opens the shared send sheet pre-set to the channel; Copy
// link puts a public, tokenised PDF URL on the clipboard.

export function DocumentShareBar({
  documentId,
  number,
  defaultPhone,
  shopName,
  totalCents,
  onBeforeSend,
  onSent,
  onIssued,
}: {
  documentId: string;
  number: string | null;
  // kept for call-site compatibility; the sheet loads contacts itself
  defaultEmail?: string | null;
  defaultPhone?: string | null;
  /** With [totalCents] and an issued [number]: the words of the tyre centre's "Send on WhatsApp". */
  shopName?: string;
  totalCents?: number;
  /** Run before the send sheet opens — the builder flushes its pending autosave
   *  here, so the customer is never sent the PDF of a stale draft. Return false
   *  to abort (the save failed). */
  onBeforeSend?: () => Promise<boolean>;
  /** Fires on a successful send; `issued` is set when the send is what issued a
   *  draft quotation. Defaults to refreshing the route. */
  onSent?: (issued?: { number: string; status: string; parts?: number }) => void;
  /** The send issued the draft, then failed to deliver it. Defaults to refreshing the route. */
  onIssued?: (issued: { number: string; status: string; parts?: number }) => void;
}) {
  const router = useRouter();
  const whatsapp = useWhatsApp();
  const deviceShare = useDeviceWhatsAppShare(); // tyre centre: wa.me on the customer's number, never a server send
  const [menuOpen, setMenuOpen] = useState(false);
  const [dialog, setDialog] = useState<null | "email" | "whatsapp">(null);
  const [copied, setCopied] = useState(false);
  const [linkErr, setLinkErr] = useState<string | null>(null);
  const [printing, setPrinting] = useState(false);
  const [printMsg, setPrintMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    function onDown(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setMenuOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setMenuOpen(false);
    }
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  async function openSend(ch: "email" | "whatsapp") {
    setMenuOpen(false);
    if (onBeforeSend && !(await onBeforeSend())) return;
    setDialog(ch);
  }

  async function copyLink() {
    setMenuOpen(false);
    setLinkErr(null);
    const r = await publicDocLinkAction(documentId);
    if (!r.ok) return setLinkErr(r.error);
    try {
      await navigator.clipboard.writeText(r.url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setLinkErr(r.url);
    }
  }

  /** "Print on laptop": queue it for the shop's print station (Settings → Printing). */
  async function printOnLaptop() {
    setPrinting(true);
    setPrintMsg(null);
    try {
      const r = await queuePrintAction({ docId: documentId, requestKey: crypto.randomUUID(), group: true });
      if (!r.ok) setPrintMsg({ ok: false, text: r.error });
      else {
        const what = r.jobs.length > 1 ? `${r.jobs.length} bills` : "it";
        setPrintMsg({
          ok: true,
          text: r.stationOnline ? `Sent ${what} to the laptop printer` : `Queued — the laptop is offline, ${what} will print when it is back`,
        });
      }
    } finally {
      setPrinting(false);
    }
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-1.5">
        <a href={`/print/doc/${documentId}`} target="_blank" rel="noreferrer" className={btn()}>
          <Printer size={15} /> Print
        </a>
        {number && (
          <button type="button" onClick={printOnLaptop} disabled={printing} className={btn()}>
            <Laptop size={15} /> {printing ? "Sending…" : "Print on laptop"}
          </button>
        )}
        <a href={`/api/documents/${documentId}/pdf`} download={`${number ?? "document"}.pdf`} className={btn()}>
          <Download size={15} /> Download
        </a>

        <div className="relative" ref={wrapRef}>
          <button
            onClick={() => setMenuOpen((v) => !v)}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            className={btn("primary")}
          >
            <Share2 size={15} /> {whatsapp ? "Email / WhatsApp" : "Email"}
            <ChevronDown size={14} className={`transition-transform ${menuOpen ? "rotate-180" : ""}`} />
          </button>

          {menuOpen && (
            <div role="menu" className="absolute right-0 z-50 mt-1.5 w-56 overflow-hidden rounded-[12px] border border-line bg-card p-1 shadow-[0_12px_32px_rgba(6,12,20,0.16)]">
              <MenuItem onClick={() => void openSend("email")} icon={<Mail size={15} className="text-link" />} label="Send Email" />
              {whatsapp && <MenuItem onClick={() => void openSend("whatsapp")} icon={<MessageCircle size={15} className="text-[#25D366]" />} label="Send WhatsApp" />}
              <div className="my-1 h-px bg-line-2" />
              <MenuItem onClick={copyLink} icon={<Link2 size={15} className="text-muted" />} label="Copy share link" />
            </div>
          )}
        </div>

        {deviceShare && number && shopName && totalCents != null && (
          <DeviceWhatsAppShare
            inline
            initialPhone={defaultPhone}
            caption={shareCaption({ shopName, invoices: [{ number }], totalCents })}
            inputClassName="h-9 w-[190px] rounded-[10px] border border-line-2 bg-sub px-3 text-[13px] text-ink outline-none focus:border-brand"
            buttonClassName={btn()}
            label="Send on WhatsApp"
          />
        )}
      </div>

      {copied && (
        <span className="inline-flex items-center gap-1.5 rounded-[9px] bg-[rgba(13,167,124,0.1)] px-2.5 py-1.5 text-[12px] font-semibold text-mint">
          <Check size={13} /> Link copied
        </span>
      )}
      {printMsg && (
        <span
          className={`max-w-[320px] rounded-[9px] px-2.5 py-1.5 text-[12px] font-semibold ${printMsg.ok ? "bg-[rgba(13,167,124,0.1)] text-mint" : "bg-sub text-muted"}`}
        >
          {printMsg.text}
        </span>
      )}
      {linkErr && (
        <span className="max-w-[240px] truncate rounded-[9px] bg-sub px-2.5 py-1.5 text-[11.5px] text-muted" title={linkErr}>
          {linkErr}
        </span>
      )}

      {dialog && (
        <SendDocumentDialog
          documentId={documentId}
          channel={dialog}
          onClose={() => setDialog(null)}
          // Sending a draft quotation issues it — the page is now showing a number
          // and a status it does not know about.
          onSent={onSent ?? ((issued) => { if (issued) router.refresh(); })}
          onIssued={onIssued ?? (() => router.refresh())}
        />
      )}
    </>
  );
}

function MenuItem({ onClick, icon, label }: { onClick: () => void; icon: React.ReactNode; label: string }) {
  return (
    <button role="menuitem" onClick={onClick} className="flex w-full items-center gap-2.5 rounded-[9px] px-2.5 py-2 text-left text-[13px] font-semibold text-body hover:bg-sub">
      {icon} {label}
    </button>
  );
}
