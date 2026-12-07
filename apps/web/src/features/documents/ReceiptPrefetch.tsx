"use client";

import { useEffect } from "react";
import { prefetchReceipts } from "./receipt-cache";

/** Drop onto a server-rendered screen to have its receipt peeks loaded before anyone hovers. */
export function ReceiptPrefetch({ docIds }: { docIds: string[] }) {
  // Keyed on the ids themselves: a re-render with the same bills must not restart the queue.
  const key = docIds.join(",");
  useEffect(() => (key ? prefetchReceipts(key.split(",")) : undefined), [key]);
  return null;
}
