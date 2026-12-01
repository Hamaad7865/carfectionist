import { CARFECTIONIST_TENANTS } from "./brand";

/** Another shop's mail goes out from here. A subdomain on purpose: hazsoftware.com itself is the
 *  owner's Zoho mailbox, and turning on Email Sending for a domain adds a strict DMARC record
 *  there. Must be enabled for Email Sending (`wrangler email sending list`) before it is used. */
export const NEUTRAL_MAIL_DOMAIN = "app.hazsoftware.com";
const CARFECTIONIST_MAIL_DOMAIN = "app-carfectionist.com";

/** The From line of a mail to a shop's customer: the shop's own name, at an address that only
 *  says Carfectionist when the shop is Carfectionist. */
export function senderFor(
  tenantId: string,
  local: "receipts" | "documents" | "accounts",
  name: string,
): { email: string; name: string } {
  const domain = CARFECTIONIST_TENANTS.includes(tenantId) ? CARFECTIONIST_MAIL_DOMAIN : NEUTRAL_MAIL_DOMAIN;
  return { email: `${local}@${domain}`, name };
}

/** The name a shop's staff mail goes out under (password resets): "Carfectionist" for its own
 *  shops, as it always was; any other shop's trading name, or HAZ Software when it has none. */
export function shopMailName(tenantId: string, shopName: string | null | undefined): string {
  if (CARFECTIONIST_TENANTS.includes(tenantId)) return "Carfectionist";
  return (shopName ?? "").trim() || "HAZ Software";
}
