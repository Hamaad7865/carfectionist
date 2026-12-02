// "Send on WhatsApp" from the cashier's own device — the tyre centre's way. Nothing here sends
// anything: it builds the words and the wa.me link, and the cashier taps Send in WhatsApp on
// the shop's own number. (The server WhatsApp send is a different path on Carfectionist's
// number — lib/whatsapp.ts / send-document.ts — and stays shut for the tyre centre.)
//
// The tablet builds the same caption in core/share/ShareCaption.kt; both are held to the same
// fixture, so a customer reads the same words from either.

import { formatMUR } from "@/lib/money";
import { normalizePhoneMU } from "@/lib/phone";

export interface ShareInvoice {
  number: string | null;
}

/** "Garage De L'Est — Invoice INV-0012 — Total Rs 32,000.00". A sale that issued one bill per
 *  company names them all: "Invoices INV-0012, INV-0013". An invoice with no number yet is left
 *  out rather than printed as a blank. */
export function shareCaption(opts: { shopName: string; invoices: ShareInvoice[]; totalCents: number }): string {
  const numbers = opts.invoices.map((i) => i.number?.trim()).filter((n): n is string => !!n);
  const parts = [opts.shopName.trim()];
  if (numbers.length > 0) parts.push(`${numbers.length === 1 ? "Invoice" : "Invoices"} ${numbers.join(", ")}`);
  parts.push(`Total ${formatMUR(opts.totalCents)}`);
  return parts.filter(Boolean).join(" — ");
}

/** The wa.me link for a typed number (any Mauritian format), or null when it can't be a real
 *  phone. With no usable number the cashier still gets the chooser (`wa.me/?text=`), but the
 *  UI should ask for the number first — this returns null so a caller can't forget. */
export function waMeUrl(rawPhone: string | null | undefined, text: string): string | null {
  const digits = normalizePhoneMU(rawPhone);
  if (!digits) return null;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}
