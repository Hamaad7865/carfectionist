/*
 * Warm documents before they are opened, so the click finds them ready.
 *
 * Each warm-up is a full server render (about ten database reads), so it is spent with care:
 *  - hover: the pointer has to REST on a row for a moment, not just cross it; a press skips the wait;
 *  - background: the rows on screen are fetched one at a time, top first, a short while after the
 *    list appears — never all at once, and capped;
 *  - the same document is not asked for again while the last answer is still fresh (hover and the
 *    background queue share that memory).
 */
export interface IntentPrefetcher {
  /** The pointer is over this row — warm it if it stays. */
  soon(href: string): void;
  /** The pointer went down on this row — warm it now. */
  now(href: string): void;
  /** The pointer left — drop a hover warm-up that was still waiting. */
  cancel(): void;
  /** Warm these in order, gently, in the background. Replaces any queue already running. */
  queue(hrefs: string[], options?: { startMs?: number; gapMs?: number; max?: number }): void;
  /** Stop the background queue (hover warm-ups are unaffected). */
  stopQueue(): void;
}

export function createIntentPrefetcher(
  prefetch: (href: string) => void,
  { restMs = 90, freshMs = 20_000, clock = Date.now }: { restMs?: number; freshMs?: number; clock?: () => number } = {},
): IntentPrefetcher {
  let hoverTimer: ReturnType<typeof setTimeout> | null = null;
  let queueTimer: ReturnType<typeof setTimeout> | null = null;
  const askedAt = new Map<string, number>();

  const isFresh = (href: string) => {
    const last = askedAt.get(href);
    return last !== undefined && clock() - last < freshMs;
  };
  const warm = (href: string) => {
    if (isFresh(href)) return;
    askedAt.set(href, clock());
    prefetch(href);
  };
  const cancel = () => {
    if (hoverTimer) clearTimeout(hoverTimer);
    hoverTimer = null;
  };
  const stopQueue = () => {
    if (queueTimer) clearTimeout(queueTimer);
    queueTimer = null;
  };

  return {
    soon(href) {
      cancel();
      hoverTimer = setTimeout(() => {
        hoverTimer = null;
        warm(href);
      }, restMs);
    },
    now(href) {
      cancel();
      warm(href);
    },
    cancel,
    queue(hrefs, { startMs = 800, gapMs = 250, max = 30 } = {}) {
      stopQueue();
      const todo = [...new Set(hrefs)].slice(0, max);
      let i = 0;
      const step = () => {
        queueTimer = null;
        // Anything already fresh (a hover got there first) costs no time slot.
        while (i < todo.length && isFresh(todo[i])) i++;
        if (i >= todo.length) return;
        warm(todo[i++]);
        if (i < todo.length) queueTimer = setTimeout(step, gapMs);
      };
      queueTimer = setTimeout(step, startMs);
    },
    stopQueue,
  };
}
