"use client";

import { useEffect } from "react";

/**
 * The document drawer intercepts /sales/[id] on in-app clicks, and [id] also matches /sales/new and
 * /sales/counter. An intercepted click only fills the drawer slot and leaves the page underneath as
 * it was, so "New document" looked dead until a refresh. A full load is never intercepted, so this
 * reloads into the real page.
 */
export function LoadFullPage({ path }: { path: string }) {
  useEffect(() => {
    const here = window.location;
    window.location.replace(here.pathname === path ? here.href : path);
  }, [path]);
  return null;
}
