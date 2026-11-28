import { CARFECTIONIST_TENANTS } from "./brand";

/** Where another shop's customer links point. The same Worker serves it, so every public link
 *  (/api/public/doc, /t, /d) opens there exactly as on Carfectionist's address. Swap it for the
 *  tyre centre's own address once that is attached to the Worker (tyrecentre.hazsoftware.com does
 *  not resolve yet). */
export const NEUTRAL_ORIGIN = "https://app.hazsoftware.com";

const CARFECTIONIST_HOST = /(^|\.)app-carfectionist\.com$/i;

/** The address a customer sees in a link we send them. A link is built from the address the
 *  request came in on, and the tyre-centre tablet talks to app-carfectionist.com (its build
 *  default), so its quotes went out under Carfectionist's name. Carfectionist's own shops keep
 *  their address; every other shop's links never carry it, whichever address sent them. */
export function publicOrigin(requestOrigin: string, tenantId: string): string {
  if (CARFECTIONIST_TENANTS.includes(tenantId)) return requestOrigin;
  let host = "";
  try {
    host = new URL(requestOrigin).hostname;
  } catch {
    return requestOrigin;
  }
  return CARFECTIONIST_HOST.test(host) ? NEUTRAL_ORIGIN : requestOrigin;
}
