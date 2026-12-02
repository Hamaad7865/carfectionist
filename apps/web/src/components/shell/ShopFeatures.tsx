"use client";

import { createContext, useContext } from "react";

/** What this shop offers, for client components deep in the tree (a send button on a list
 *  row has no session to ask). Set once by AppShell from the tenant; the server actions check
 *  the same rule again (roles.ts hasWhatsApp), so a hidden button is never the only guard.
 *  Outside the app shell nothing is hidden — the server still refuses.
 *
 *  `deviceShare` is a different thing from `whatsapp`: the cashier opens WhatsApp on their own
 *  device and taps Send (wa.me), nothing is sent by the server. Off outside the shell. */
type ShopFeatures = { whatsapp: boolean; deviceShare: boolean };

const Ctx = createContext<ShopFeatures>({ whatsapp: true, deviceShare: false });

export function ShopFeaturesProvider({
  whatsapp,
  deviceShare = false,
  children,
}: {
  whatsapp: boolean;
  deviceShare?: boolean;
  children: React.ReactNode;
}) {
  return <Ctx.Provider value={{ whatsapp, deviceShare }}>{children}</Ctx.Provider>;
}

/** False for a shop with no WhatsApp (the tyre centre): drop every WhatsApp option. */
export function useWhatsApp(): boolean {
  return useContext(Ctx).whatsapp;
}

/** True for the tyre centre: offer "Send on WhatsApp" (opens wa.me with the customer's number). */
export function useDeviceWhatsAppShare(): boolean {
  return useContext(Ctx).deviceShare;
}
