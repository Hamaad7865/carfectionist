import type { ReceiptData } from "@/lib/supabase/queries/receipt";

/*
 * The slips behind every receipt peek, held in the browser for as long as the app stays open.
 *
 * A held slip is shown at once however old it is. Past TTL_MS the next hover also fetches it
 * again and swaps the fresh one in, so a later payment still reaches the slip.
 */

const TTL_MS = 60_000;
/** Signed logo links die after an hour (signBrandAssets); stop sharing one well before that. */
const LOGO_REUSE_MS = 30 * 60_000;
/** Each slip costs the server about a dozen reads — a long period must not send them all at once. */
const PREFETCH_AT_ONCE = 3;
/** How many slips are held at once; past this the oldest is dropped and a hover refetches. */
const MAX_HOLD = 200;
/** One mounted screen asks for this many bills at most. */
const MAX_PREFETCH = 60;

const pending = new Map<string, { at: number; p: Promise<ReceiptData | null> }>();
const ready = new Map<string, ReceiptData>();
const logos = new Map<string, { at: number; url: string }>();

/**
 * Every slip is signed its own logo link, which the browser would download afresh each time.
 * Hand them all the same one, and load it ahead of the first peek.
 */
function sharedLogo(url: string): string {
  const file = url.split("?")[0];
  const hit = logos.get(file);
  if (hit && Date.now() - hit.at < LOGO_REUSE_MS) return hit.url;
  logos.set(file, { at: Date.now(), url });
  if (typeof Image !== "undefined") new Image().src = url;
  return url;
}

/**
 * Hold a slip, dropping the oldest when the hold set is full — the session must not
 * grow without bound on a long back-office stretch.
 */
function holdSlip(docId: string, slip: ReceiptData): void {
  ready.delete(docId);
  ready.set(docId, slip);
  while (ready.size > MAX_HOLD) {
    const oldest = ready.keys().next().value;
    if (oldest === undefined) break;
    ready.delete(oldest);
  }
}

/** The slip as last loaded, at any age. */
export function cachedReceipt(docId: string): ReceiptData | undefined {
  return ready.get(docId);
}

/** Load a bill's slip, or join the load already made in the last minute. Null = it didn't load. */
export function warmReceipt(docId: string): Promise<ReceiptData | null> {
  const hit = pending.get(docId);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.p;
  const p: Promise<ReceiptData | null> = fetch(`/api/documents/${docId}/receipt`, { credentials: "same-origin" })
    .then((res) => (res.ok ? (res.json() as Promise<ReceiptData>) : null))
    .catch(() => null)
    .then((r) => {
      if (!r) {
        if (pending.get(docId)?.p === p) pending.delete(docId); // let the next hover try again
        return null;
      }
      const slip = r.logoUrl ? { ...r, logoUrl: sharedLogo(r.logoUrl) } : r;
      holdSlip(docId, slip);
      return slip;
    });
  pending.set(docId, { at: Date.now(), p });
  return p;
}

/**
 * Load the slips of a whole screen in the background, in the order given, a few at a time.
 * Slips already held are left alone (a hover refreshes them). Returns a stop function.
 * A hover never waits in this queue: `warmReceipt` goes straight out.
 */
export function prefetchReceipts(docIds: string[]): () => void {
  const queue = [...new Set(docIds)].slice(0, MAX_PREFETCH);
  let stopped = false;
  const next = (): void => {
    if (stopped) return;
    let id = queue.shift();
    while (id && ready.has(id)) id = queue.shift();
    if (id) void warmReceipt(id).then(next);
  };
  for (let i = 0; i < PREFETCH_AT_ONCE; i++) next();
  return () => {
    stopped = true;
  };
}
