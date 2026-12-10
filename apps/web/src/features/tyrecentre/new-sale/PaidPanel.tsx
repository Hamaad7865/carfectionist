"use client";

import Link from "next/link";
import { useState } from "react";
import { Check, FileText, Mail, MessageCircle, Plus, Printer } from "lucide-react";
import { printDocsHref } from "@/lib/documents/print-href";
import { knobPill } from "@/components/tyrecentre/tc";
import { formatAmount, formatMUR } from "@/lib/money";
import { entityColours } from "@/lib/tyrecentre/entity-colours";
import { useDeviceWhatsAppShare, useWhatsApp } from "@/components/shell/ShopFeatures";
import { DeviceWhatsAppShare } from "@/components/DeviceWhatsAppShare";
import { shareCaption } from "@/lib/whatsapp-share";
import { SendDocumentDialog } from "@/features/documents/SendDocumentDialog";

/** One company's invoice of the sale, as issued. */
export interface PaidBill {
  id: string;
  number: string | null;
  totalCents: number;
  companyName: string;
  /** The company's place in the shop's sort order — its colour. */
  index: number;
}

export interface PaidSale {
  invoiceId: string;
  number: string | null;
  /** Every invoice the charge issued — one per company (tyre centre), one for anyone else. */
  bills: PaidBill[];
  totalCents: number;
  changeCents: number;
  tenderedCents: number | null;
  onAccount: boolean;
  methodLabel: string;
  companyName: string;
  customerName: string;
  /** The picked customer's phone, to prefill "Send on WhatsApp". */
  customerPhone?: string | null;
}

/** After the charge (DESIGN-SPEC §6.5, web): what was paid, the change to give, and the
 *  invoice numbers issue_document drew — shown only now, never before charging. */
export function PaidPanel({ sale, onNewSale }: { sale: PaidSale; onNewSale: () => void }) {
  const bills = sale.bills.length ? sale.bills : [{ id: sale.invoiceId, number: sale.number, totalCents: sale.totalCents, companyName: sale.companyName, index: 0 }];
  const many = bills.length > 1;
  // A shop with no WhatsApp (the tyre centre, roles.ts hasWhatsApp) gets Print alone.
  const whatsapp = useWhatsApp();
  // The tyre centre's own way: WhatsApp opens on the customer's chat (wa.me), the cashier taps Send.
  const deviceShare = useDeviceWhatsAppShare();
  // Email: the existing send sheet (the server mails the PDF from the shop's own sender). A sale
  // with one bill per company walks through each bill in turn.
  const [emailAt, setEmailAt] = useState<number | null>(null);
  const shareWhatsApp = () => {
    const text = [
      ...bills.map((b) => `${b.companyName} — Receipt ${b.number ?? ""}${many ? ` · ${formatMUR(b.totalCents)}` : ""}`.trim()),
      `Total: ${formatMUR(sale.totalCents)}`,
      "Thank you · drive safe",
    ].join("\n");
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener");
  };
  return (
    <aside className="flex min-h-0 flex-col rounded-[26px] bg-tc-card p-6 shadow-tc-cart xl:h-full" aria-label="Paid">
      <span className="grid size-16 place-items-center rounded-full bg-tc-highlight text-tc-primary">
        <Check className="size-7" strokeWidth={2.4} />
      </span>
      <div className="mt-5 font-mono text-[10.5px] uppercase tracking-[0.08em] text-tc-faint" role="status">
        {sale.onAccount ? "On account" : `Paid · ${sale.methodLabel}`} · {bills.length} receipt{many ? "s" : ""}
      </div>
      <div className="mt-0.5 font-display text-[36px] font-medium tracking-[-1px] text-tc-ink">{formatMUR(sale.totalCents)}</div>
      <div className="text-[13px] text-tc-muted">{sale.customerName}</div>

      {sale.changeCents > 0 && (
        <div className="mt-5 rounded-[20px] bg-[#0f1720] p-5 dark:ring-1 dark:ring-white/10">
          <div className="font-mono text-[10.5px] uppercase tracking-[0.1em] text-white/60">Give change</div>
          <div className="mt-1 font-display text-[44px] font-semibold leading-none tracking-[-1.5px] text-tc-highlight">{formatMUR(sale.changeCents)}</div>
          {sale.tenderedCents != null && <div className="mt-2 text-[13px] text-white/70">Tendered {formatMUR(sale.tenderedCents)}</div>}
        </div>
      )}

      <ul className="mt-5 flex flex-col gap-2">
        {bills.map((b) => (
          <li key={b.id} className="flex items-center gap-2.5 text-[13.5px]">
            <span className="size-3 rounded-[3px]" style={{ background: entityColours(b.index).accent }} />
            <Link href={`/sales/${b.id}`} className="min-w-0 flex-1 truncate text-tc-body hover:underline">
              {b.companyName} · <b className="font-mono font-bold text-tc-ink">{b.number ?? "—"}</b>
            </Link>
            <span className="font-mono text-[13px] font-semibold tabular-nums text-tc-ink">{formatAmount(b.totalCents)}</span>
          </li>
        ))}
      </ul>
      {!many && (
        <Link href={`/sales/${sale.invoiceId}`} className="mt-2 text-[12.5px] font-medium text-tc-muted hover:text-tc-ink hover:underline">
          View invoice →
        </Link>
      )}

      {deviceShare && (
        <div className="mt-auto pt-6">
          <button
            type="button"
            onClick={() => setEmailAt(0)}
            className="mb-2 inline-flex h-[54px] w-full items-center justify-center gap-2 rounded-[16px] bg-tc-sub text-[14px] font-semibold text-tc-ink hover:bg-tc-track"
          >
            <Mail className="size-[18px]" /> {many ? `Email ${bills.length} invoices` : "Email invoice"}
          </button>
          <DeviceWhatsAppShare
            initialPhone={sale.customerPhone}
            caption={shareCaption({ shopName: sale.companyName, invoices: bills, totalCents: sale.totalCents })}
            inputClassName="h-[46px] rounded-[14px] border border-tc-track bg-tc-card px-4 text-[14px] text-tc-ink outline-none focus:border-tc-primary"
            buttonClassName="inline-flex h-[54px] items-center justify-center gap-2 rounded-[16px] bg-tc-sub text-[14px] font-semibold text-tc-ink hover:bg-tc-track"
          />
        </div>
      )}
      <div className={`${deviceShare ? "pt-2" : "mt-auto pt-6"} grid ${whatsapp ? "grid-cols-2" : "grid-cols-1"} gap-2`}>
        <button
          type="button"
          // One receipt per company — each prints its own name, BRN and VAT status.
          onClick={() => {
            const [first, ...rest] = bills;
            window.open(`/print/receipt/${first.id}${rest.length ? `?also=${rest.map((b) => b.id).join(",")}` : ""}`, "_blank");
          }}
          className="inline-flex h-[54px] items-center justify-center gap-2 rounded-[16px] bg-tc-sub text-[14px] font-semibold text-tc-ink hover:bg-tc-track"
        >
          <Printer className="size-[18px]" /> {many ? `Print ${bills.length}` : "Print"}
        </button>
        {whatsapp && (
          <button
            type="button"
            onClick={shareWhatsApp}
            className="inline-flex h-[54px] items-center justify-center gap-2 rounded-[16px] bg-tc-sub text-[14px] font-semibold text-tc-ink hover:bg-tc-track"
          >
            <MessageCircle className="size-[18px] text-tc-success" /> WhatsApp
          </button>
        )}
      </div>
      <button
        type="button"
        onClick={() => window.open(printDocsHref(bills.map((b) => b.id)), "_blank")}
        className="mt-2 inline-flex h-[54px] w-full items-center justify-center gap-2 rounded-[16px] bg-tc-sub text-[14px] font-semibold text-tc-ink hover:bg-tc-track"
      >
        <FileText className="size-[18px]" /> {many ? `Print ${bills.length} receipts (A4)` : "Print receipt (A4)"}
      </button>
      {emailAt != null && bills[emailAt] && (
        <SendDocumentDialog
          key={bills[emailAt].id}
          documentId={bills[emailAt].id}
          channel="email"
          onClose={() => setEmailAt(null)}
          // Sent: on to the next company's invoice, or done.
          onSent={() => setEmailAt((i) => (i != null && i + 1 < bills.length ? i + 1 : null))}
        />
      )}
      <button type="button" onClick={onNewSale} className={`${knobPill(52)} mt-2`} autoFocus>
        New sale
        <span className="grid size-7 place-items-center rounded-full bg-tc-highlight text-tc-primary">
          <Plus className="size-4" strokeWidth={2.4} />
        </span>
      </button>
    </aside>
  );
}
