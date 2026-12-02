"use client";

import { useState } from "react";
import { MessageCircle } from "lucide-react";
import { normalizePhoneMU } from "@/lib/phone";
import { waMeUrl } from "@/lib/whatsapp-share";

/** "Send on WhatsApp" for a shop that has no server WhatsApp (the tyre centre): the cashier
 *  checks or types the customer's number and WhatsApp opens on THAT chat with the words ready.
 *  Nothing is sent by us — the cashier taps Send in WhatsApp, on the shop's own number — and a
 *  web page can't attach the PDF, so the words carry the invoice number and total. Whether the
 *  number is on WhatsApp can't be checked beforehand; WhatsApp itself says so when it opens.
 *  Only render this behind useDeviceWhatsAppShare(). */
export function DeviceWhatsAppShare({
  initialPhone,
  caption,
  inputClassName,
  buttonClassName,
  label = "Send on WhatsApp",
  inline = false,
}: {
  initialPhone?: string | null;
  caption: string;
  inputClassName: string;
  buttonClassName: string;
  label?: string;
  /** One row (input beside the button) instead of stacked — for a toolbar. */
  inline?: boolean;
}) {
  const [phone, setPhone] = useState(initialPhone ?? "");
  const url = waMeUrl(phone, caption);
  const typed = phone.trim() !== "";
  return (
    <div className={inline ? "flex flex-wrap items-center gap-1.5" : "flex flex-col gap-2"}>
      <input
        type="tel"
        inputMode="tel"
        value={phone}
        onChange={(e) => setPhone(e.target.value)}
        placeholder="Customer's phone, e.g. 5712 3456"
        aria-label="Customer's WhatsApp number"
        aria-invalid={typed && !normalizePhoneMU(phone)}
        className={inputClassName}
      />
      <button
        type="button"
        disabled={!url}
        onClick={() => { if (url) window.open(url, "_blank", "noopener"); }}
        className={`${buttonClassName} disabled:cursor-not-allowed disabled:opacity-50`}
      >
        <MessageCircle className="size-[18px] text-[#25D366]" /> {label}
      </button>
      {typed && !url && <p className="text-[12px] text-red-600">That doesn’t look like a phone number.</p>}
    </div>
  );
}
