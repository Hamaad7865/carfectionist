import { senderFor } from "./email-sender";

export interface PasswordResetEmailInput {
  to: string;
  name: string;
  link: string; // one-time /auth/reset?token_hash=… URL
  minutes: number; // how long the link lives, for the copy
  /** The staff member's shop: picks the From address. */
  tenantId: string;
  /** The name the mail speaks in (shopMailName): Carfectionist for its own shops. */
  shopName: string;
}

/** A person typed these — escape them before they land in HTML. */
const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** "Reset your password", in the staff member's own shop's name and from its own address.
 *  Pure, so what it says can be tested; email.ts sends it. */
export function passwordResetEmail(i: PasswordResetEmailInput) {
  const shop = i.shopName;
  const subject = `Reset your ${shop} password`;
  const text =
    `Hi ${i.name},\n\n` +
    `Someone asked to reset the password for this ${shop} account.\n\n` +
    `Set a new password: ${i.link}\n\n` +
    `The link works once and expires in about ${i.minutes} minutes.\n` +
    `If this wasn't you, ignore this email — your password stays as it is.\n`;
  const html = `<!doctype html><html><body style="margin:0;padding:0;background:#f2f4f7;font-family:Arial,Helvetica,sans-serif">
  <div style="max-width:520px;margin:0 auto;padding:28px 16px">
    <div style="background:#ffffff;border-radius:14px;padding:32px 28px;border:1px solid #e4e8ee">
      <div style="text-align:center;font-size:20px;font-weight:800;letter-spacing:0.04em;color:#141b22">${escapeHtml(shop.toUpperCase())}</div>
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
      ${escapeHtml(shop)} · Mauritius. Sent because a password reset was requested for this address.
    </p>
  </div>
</body></html>`;
  return { to: i.to, from: senderFor(i.tenantId, "accounts", shop), subject, html, text };
}
