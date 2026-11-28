import { getCloudflareContext } from "@opennextjs/cloudflare";
import { formatMUR } from "@/lib/money";
import { senderFor } from "@/lib/email-sender";

// Outbound email via the Cloudflare Email Sending BINDING (no API key; the
// wrangler.jsonc `send_email` binding + a one-time domain enable in the
// dashboard). Transactional only — receipts, not marketing.

// A customer's mail goes out under the shop's name, from an address chosen by the shop
// (email-sender.ts): Carfectionist's own shops send from app-carfectionist.com, every other
// shop from app.hazsoftware.com.
// Account/security mail goes out under its own address, so a password reset
// never looks like it arrived from the receipts robot.
const FROM_ACCOUNTS = { email: "accounts@app-carfectionist.com", name: "Carfectionist" };

/** A staff member's own name lands in this HTML — escape it. */
const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export interface EmailAttachment {
  filename: string;
  content: string; // base64
  contentType: string;
}

type SendResult = { ok: true } | { ok: false; error: string };

// One binding-facing sender. The Email Sending binding takes the STRUCTURED
// object form ({to, from, subject, text, html, attachments}) — verified live:
// `raw` MIME is ignored ("text or html must have content") and importing
// cloudflare:email breaks the OpenNext deploy bundle, so neither is used here.
async function bindingSend(msg: {
  to: string;
  from: { email: string; name: string };
  subject: string;
  html: string;
  text: string;
  attachments?: EmailAttachment[];
  // When the attachment IS the deliverable and the body carries no download-link
  // fallback (statements, Z-reports), a send that only succeeded by dropping the
  // attachment is a failure, not a success (audit #11). Document emails leave this
  // false — their body always links to the tokenized PDF, so a drop is recoverable.
  requireAttachment?: boolean;
}): Promise<SendResult> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const env = getCloudflareContext().env as any;
  if (!env?.EMAIL?.send) {
    return { ok: false, error: "Email sending isn't configured on this deployment yet (enable Email Sending for app-carfectionist.com in the Cloudflare dashboard)." };
  }
  // The binding takes the structured form ({to, from, subject, text, html,
  // attachments}) — `raw` is ignored ("text or html must have content") and the
  // attachment type field is named `mimeType` (its validation error literally
  // says "Invalid `mimeType` given" when absent). Field names aren't formally
  // documented, so on an attachment-shape rejection we retry with `type`, and
  // finally send WITHOUT the attachment — the body always carries the tokenized
  // download button, so the customer still gets the document.
  const base = {
    to: msg.to,
    from: { email: msg.from.email, name: msg.from.name },
    subject: msg.subject,
    text: msg.text,
    html: msg.html,
  };
  const shapes: Record<string, unknown>[] = msg.attachments?.length
    ? [
        { ...base, attachments: msg.attachments.map((a) => ({ filename: a.filename, mimeType: a.contentType, content: a.content })) },
        { ...base, attachments: msg.attachments.map((a) => ({ filename: a.filename, type: a.contentType, content: a.content })) },
        base,
      ]
    : [base];
  let lastErr = "send failed";
  for (const shape of shapes) {
    try {
      await env.EMAIL.send(shape);
      // If the only shape that went through was the attachment-less fallback, and the
      // caller needs the attachment delivered, treat it as a failure so it surfaces.
      if (msg.attachments?.length && !("attachments" in shape) && msg.requireAttachment) {
        return { ok: false, error: "The email service rejected the attachment — nothing was delivered." };
      }
      return { ok: true };
    } catch (e) {
      lastErr = (e as Error).message;
    }
  }
  return { ok: false, error: lastErr };
}

export interface ReceiptEmailInput {
  to: string;
  number: string;
  dateLabel: string;
  totalCents: number;
  link: string; // public /t/[token] URL
  studioName: string;
  /** Whose mail this is: picks the From address (email-sender.ts). */
  tenantId: string;
}

/** Branded "your sale ticket" email (the owner's Cashmag reference: thank-you,
 *  reference/date/total, one button to the hosted ticket). */
export async function sendReceiptEmail(i: ReceiptEmailInput): Promise<SendResult> {
  const total = formatMUR(i.totalCents);
  const subject = `Your ticket at ${i.studioName} — ${i.number}`;
  const text =
    `Thank you for your purchase at ${i.studioName}.\n\n` +
    `Reference: ${i.number}\nDate: ${i.dateLabel}\nTotal: ${total}\n\n` +
    `View your ticket: ${i.link}\n`;
  const html = `<!doctype html><html><body style="margin:0;padding:0;background:#f2f4f7;font-family:Arial,Helvetica,sans-serif">
  <div style="max-width:520px;margin:0 auto;padding:28px 16px">
    <div style="background:#ffffff;border-radius:14px;padding:32px 28px;border:1px solid #e4e8ee">
      <div style="text-align:center;font-size:20px;font-weight:800;letter-spacing:0.04em;color:#141b22">${i.studioName.toUpperCase()}</div>
      <div style="text-align:center;font-size:16px;font-weight:700;color:#2b6cb0;margin-top:10px">Your sale ticket</div>
      <p style="text-align:center;font-size:13px;color:#5b6572;line-height:1.6;margin:14px 0 22px">
        Thank you for your purchase. Your transaction details are below.
      </p>
      <table style="width:100%;font-size:13.5px;color:#1c2733;border-collapse:collapse">
        <tr><td style="padding:6px 0;color:#5b6572">Reference</td><td style="padding:6px 0;text-align:right;font-weight:700">${i.number}</td></tr>
        <tr><td style="padding:6px 0;color:#5b6572">Date</td><td style="padding:6px 0;text-align:right">${i.dateLabel}</td></tr>
        <tr><td style="padding:6px 0;color:#5b6572">Total</td><td style="padding:6px 0;text-align:right;font-weight:800;color:#0d8a5f">${total}</td></tr>
      </table>
      <div style="text-align:center;margin-top:26px">
        <a href="${i.link}" style="display:inline-block;background:#2563eb;color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;padding:12px 26px;border-radius:10px">
          View my ticket
        </a>
      </div>
    </div>
    <p style="text-align:center;font-size:11px;color:#98a2b0;margin-top:14px">
      Sent by ${i.studioName} · Mauritius. This is a transactional receipt for your purchase.
    </p>
  </div>
</body></html>`;

  return bindingSend({ to: i.to, from: senderFor(i.tenantId, "receipts", i.studioName), subject, html, text });
}

export interface DocumentEmailInput {
  to: string;
  docKind: string; // "quotation" | "invoice" | "credit note"
  number: string;
  customerName: string;
  totalCents: number;
  accepted: boolean; // signed on the tablet → say so in the mail
  note?: string; // operator's message to the customer (preset or edited)
  pdfBase64: string;
  downloadLink: string; // public tokenized PDF URL (backup to the attachment)
  studioName: string;
  /** Whose mail this is: picks the From address (email-sender.ts). */
  tenantId: string;
}

/** Branded "here is your quotation/invoice" email with the PDF attached. */
export async function sendDocumentEmail(i: DocumentEmailInput): Promise<SendResult> {
  const total = formatMUR(i.totalCents);
  const kindCap = i.docKind.charAt(0).toUpperCase() + i.docKind.slice(1);
  const subject = `${kindCap} ${i.number} from ${i.studioName}`;
  const acceptedLine = i.accepted ? `This ${i.docKind} was accepted and signed in the studio.` : "";
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const noteText = (i.note ?? "").trim();
  const text =
    `Dear ${i.customerName},\n\n` +
    `Please find attached your ${i.docKind} ${i.number} from ${i.studioName}. Total: ${total}.\n` +
    (noteText ? `${noteText}\n` : "") +
    (acceptedLine ? `${acceptedLine}\n` : "") +
    `\nIf the attachment doesn't open, you can also download it here: ${i.downloadLink}\n\n` +
    `Thank you,\n${i.studioName}`;
  const html = `<!doctype html><html><body style="margin:0;padding:0;background:#f2f4f7;font-family:Arial,Helvetica,sans-serif">
  <div style="max-width:520px;margin:0 auto;padding:28px 16px">
    <div style="background:#ffffff;border-radius:14px;padding:32px 28px;border:1px solid #e4e8ee">
      <div style="text-align:center;font-size:20px;font-weight:800;letter-spacing:0.04em;color:#141b22">${i.studioName.toUpperCase()}</div>
      <div style="text-align:center;font-size:16px;font-weight:700;color:#2b6cb0;margin-top:10px">Your ${i.docKind}</div>
      <p style="text-align:center;font-size:13px;color:#5b6572;line-height:1.6;margin:14px 0 22px">
        Dear ${i.customerName}, your ${i.docKind} is attached to this email.${acceptedLine ? `<br/>${acceptedLine}` : ""}
      </p>
      ${noteText ? `<p style="text-align:center;font-size:13.5px;color:#1c2733;line-height:1.6;margin:0 0 22px;font-style:italic">&ldquo;${esc(noteText)}&rdquo;</p>` : ""}
      <table style="width:100%;font-size:13.5px;color:#1c2733;border-collapse:collapse">
        <tr><td style="padding:6px 0;color:#5b6572">Reference</td><td style="padding:6px 0;text-align:right;font-weight:700">${i.number}</td></tr>
        <tr><td style="padding:6px 0;color:#5b6572">Total</td><td style="padding:6px 0;text-align:right;font-weight:800;color:#0d8a5f">${total}</td></tr>
      </table>
      <div style="text-align:center;margin-top:26px">
        <a href="${i.downloadLink}" style="display:inline-block;background:#2563eb;color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;padding:12px 26px;border-radius:10px">
          Download ${i.docKind}
        </a>
      </div>
    </div>
    <p style="text-align:center;font-size:11px;color:#98a2b0;margin-top:14px">
      Sent by ${i.studioName} · Mauritius.
    </p>
  </div>
</body></html>`;

  return bindingSend({
    to: i.to,
    from: senderFor(i.tenantId, "documents", i.studioName),
    subject,
    html,
    text,
    attachments: [{ filename: `${i.number}.pdf`, content: i.pdfBase64, contentType: "application/pdf" }],
  });
}

export interface StatementEmailInput {
  to: string;
  customerName: string;
  balanceCents: number;
  refDate: string; // display, e.g. "11 July 2026"
  pdfBase64: string;
  studioName: string;
  /** Whose mail this is: picks the From address (email-sender.ts). */
  tenantId: string;
}

/** "Your statement of account" email with the statement PDF attached. */
export async function sendStatementEmail(i: StatementEmailInput): Promise<SendResult> {
  const balance = formatMUR(i.balanceCents);
  const subject = `Statement of account from ${i.studioName}`;
  const text =
    `Dear ${i.customerName},\n\n` +
    `Please find attached your statement of account from ${i.studioName}, as at ${i.refDate}.\n` +
    `Balance owed: ${balance}.\n\n` +
    `Thank you,\n${i.studioName}`;
  const html = `<!doctype html><html><body style="margin:0;padding:0;background:#f2f4f7;font-family:Arial,Helvetica,sans-serif">
  <div style="max-width:520px;margin:0 auto;padding:28px 16px">
    <div style="background:#ffffff;border-radius:14px;padding:32px 28px;border:1px solid #e4e8ee">
      <div style="text-align:center;font-size:20px;font-weight:800;letter-spacing:0.04em;color:#141b22">${i.studioName.toUpperCase()}</div>
      <div style="text-align:center;font-size:16px;font-weight:700;color:#2b6cb0;margin-top:10px">Statement of account</div>
      <p style="text-align:center;font-size:13px;color:#5b6572;line-height:1.6;margin:14px 0 22px">
        Dear ${i.customerName}, your statement as at ${i.refDate} is attached to this email.
      </p>
      <table style="width:100%;font-size:13.5px;color:#1c2733;border-collapse:collapse">
        <tr><td style="padding:6px 0;color:#5b6572">Balance owed</td><td style="padding:6px 0;text-align:right;font-weight:800;color:#0d8a5f">${balance}</td></tr>
      </table>
    </div>
    <p style="text-align:center;font-size:11px;color:#98a2b0;margin-top:14px">Sent by ${i.studioName} · Mauritius.</p>
  </div>
</body></html>`;

  return bindingSend({
    to: i.to,
    from: senderFor(i.tenantId, "documents", i.studioName),
    subject,
    html,
    text,
    attachments: [{ filename: "statement.pdf", content: i.pdfBase64, contentType: "application/pdf" }],
    requireAttachment: true, // no download-link fallback in this body (audit #11)
  });
}

export interface ZReportEmailInput {
  to: string;
  number: string;
  scope: string; // "service" | "day"
  totalCents: number;
  closedAt: string; // display
  pdfBase64: string;
  studioName: string;
  /** Whose mail this is: picks the From address (email-sender.ts). */
  tenantId: string;
}

/** "Till close" email with the Z-report PDF attached — an internal record for the owner. */
export async function sendZReportEmail(i: ZReportEmailInput): Promise<SendResult> {
  const total = formatMUR(i.totalCents);
  const scopeLabel = i.scope === "day" ? "Day" : "Service";
  const subject = `Till close ${i.number} — ${i.studioName}`;
  const text =
    `Till close ${i.number} (${scopeLabel}) from ${i.studioName}.\n` +
    (i.closedAt ? `Closed: ${i.closedAt}.\n` : "") +
    `Total incl. tax: ${total}.\n\n` +
    `The full breakdown is attached as a PDF.`;
  const html = `<!doctype html><html><body style="margin:0;padding:0;background:#f2f4f7;font-family:Arial,Helvetica,sans-serif">
  <div style="max-width:520px;margin:0 auto;padding:28px 16px">
    <div style="background:#ffffff;border-radius:14px;padding:32px 28px;border:1px solid #e4e8ee">
      <div style="text-align:center;font-size:20px;font-weight:800;letter-spacing:0.04em;color:#141b22">${i.studioName.toUpperCase()}</div>
      <div style="text-align:center;font-size:16px;font-weight:700;color:#2b6cb0;margin-top:10px">Till close ${i.number}</div>
      <p style="text-align:center;font-size:13px;color:#5b6572;line-height:1.6;margin:14px 0 22px">
        ${scopeLabel} close${i.closedAt ? ` · ${i.closedAt}` : ""}. The full breakdown is attached.
      </p>
      <table style="width:100%;font-size:13.5px;color:#1c2733;border-collapse:collapse">
        <tr><td style="padding:6px 0;color:#5b6572">Total incl. tax</td><td style="padding:6px 0;text-align:right;font-weight:800;color:#0d8a5f">${total}</td></tr>
      </table>
    </div>
    <p style="text-align:center;font-size:11px;color:#98a2b0;margin-top:14px">Sent by ${i.studioName} · Mauritius.</p>
  </div>
</body></html>`;

  return bindingSend({
    to: i.to,
    from: senderFor(i.tenantId, "documents", i.studioName),
    subject,
    html,
    text,
    attachments: [{ filename: `${i.number}.pdf`, content: i.pdfBase64, contentType: "application/pdf" }],
    requireAttachment: true, // the Z-report body carries no download link (audit #11)
  });
}

export interface PasswordResetEmailInput {
  to: string;
  name: string;
  link: string; // one-time /auth/reset?token_hash=… URL
  minutes: number; // how long the link lives, for the copy
}

/** "Reset your password" — the one email in here that isn't about a sale.
 *
 *  Sent by US rather than by Supabase's built-in mailer. Supabase's default
 *  sender is rate-limited to a handful of messages an hour and only reliably
 *  delivers to project members, which for eight staff on plus-addressed inboxes
 *  is a flow that works in a demo and fails the day someone actually needs it.
 *  This goes out the same way receipts do, from our own domain. */
export async function sendPasswordResetEmail(i: PasswordResetEmailInput): Promise<SendResult> {
  const subject = "Reset your Carfectionist password";
  const text =
    `Hi ${i.name},\n\n` +
    `Someone asked to reset the password for this Carfectionist account.\n\n` +
    `Set a new password: ${i.link}\n\n` +
    `The link works once and expires in about ${i.minutes} minutes.\n` +
    `If this wasn't you, ignore this email — your password stays as it is.\n`;
  const html = `<!doctype html><html><body style="margin:0;padding:0;background:#f2f4f7;font-family:Arial,Helvetica,sans-serif">
  <div style="max-width:520px;margin:0 auto;padding:28px 16px">
    <div style="background:#ffffff;border-radius:14px;padding:32px 28px;border:1px solid #e4e8ee">
      <div style="text-align:center;font-size:20px;font-weight:800;letter-spacing:0.04em;color:#141b22">CARFECTIONIST</div>
      <div style="text-align:center;font-size:16px;font-weight:700;color:#2b6cb0;margin-top:10px">Reset your password</div>
      <p style="font-size:13.5px;color:#5b6572;line-height:1.6;margin:18px 0 8px">Hi ${escapeHtml(i.name)},</p>
      <p style="font-size:13.5px;color:#5b6572;line-height:1.6;margin:0 0 22px">
        Someone asked to reset the password for this account. Click below to choose a new one.
      </p>
      <div style="text-align:center;margin:26px 0">
        <a href="${i.link}" style="display:inline-block;background:#2563eb;color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;padding:12px 26px;border-radius:10px">
          Set a new password
        </a>
      </div>
      <p style="font-size:12px;color:#98a2b0;line-height:1.6;margin:0;text-align:center">
        The link works once and expires in about ${i.minutes} minutes.<br>
        If this wasn't you, ignore this email — your password stays as it is.
      </p>
    </div>
    <p style="text-align:center;font-size:11px;color:#98a2b0;margin-top:14px">
      Carfectionist · Mauritius. Sent because a password reset was requested for this address.
    </p>
  </div>
</body></html>`;

  return bindingSend({ to: i.to, from: FROM_ACCOUNTS, subject, html, text });
}
