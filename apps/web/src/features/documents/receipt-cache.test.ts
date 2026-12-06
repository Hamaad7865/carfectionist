import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Cache = typeof import("./receipt-cache");

/** A fetch whose answers are released by hand, so the test sees what is in flight. */
function heldFetch() {
  const calls: { id: string; answer: (body?: object) => void; fail: () => void }[] = [];
  const fn = vi.fn((url: string) => {
    const id = url.split("/")[3];
    return new Promise((resolve) => {
      calls.push({
        id,
        answer: (body = {}) => resolve({ ok: true, json: async () => ({ number: id, logoUrl: null, ...body }) }),
        fail: () => resolve({ ok: false }),
      });
    });
  });
  vi.stubGlobal("fetch", fn);
  return calls;
}

const settle = () => vi.advanceTimersByTimeAsync(0);

let cache: Cache;
beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetModules();
  cache = await import("./receipt-cache");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("prefetchReceipts", () => {
  it("loads every bill once, three at a time, in the order given", async () => {
    const calls = heldFetch();
    cache.prefetchReceipts(["a", "b", "a", "c", "d", "e"]);
    expect(calls.map((c) => c.id)).toEqual(["a", "b", "c"]);

    calls[1].answer();
    await settle();
    expect(calls.map((c) => c.id)).toEqual(["a", "b", "c", "d"]);

    calls[0].fail(); // one bill that won't load must not stall the rest
    await settle();
    expect(calls.map((c) => c.id)).toEqual(["a", "b", "c", "d", "e"]);
  });

  it("asks for nothing more once cancelled", async () => {
    const calls = heldFetch();
    const cancel = cache.prefetchReceipts(["a", "b", "c", "d"]);
    cancel();
    calls.forEach((c) => c.answer());
    await settle();
    expect(calls).toHaveLength(3);
  });

  it("asks for no more bills than the screen cap", async () => {
    const calls = heldFetch();
    const ids = Array.from({ length: 80 }, (_, i) => `p${i}`);
    cache.prefetchReceipts(ids);
    expect(calls).toHaveLength(3);
    // Answering the oldest in flight lets the queue take the next — and never past the cap.
    for (let n = 0; n < 60; n++) {
      calls[n].answer();
      await settle();
      if (n + 3 < 60) expect(calls[n + 3]?.id).toBe(`p${n + 3}`);
    }
    calls[59].answer();
    await settle();
    expect(calls).toHaveLength(60);
  });

  it("does not reload slips it already holds, however old", async () => {
    const calls = heldFetch();
    cache.prefetchReceipts(["a"]);
    calls[0].answer();
    await settle();
    await vi.advanceTimersByTimeAsync(10 * 60_000);

    cache.prefetchReceipts(["a", "b"]);
    expect(calls.map((c) => c.id)).toEqual(["a", "b"]);
  });
});

describe("the slip cache", () => {
  it("still shows a slip after a minute, while a hover fetches the fresh one", async () => {
    const calls = heldFetch();
    void cache.warmReceipt("a");
    calls[0].answer({ paidCents: 0 });
    await settle();
    await vi.advanceTimersByTimeAsync(5 * 60_000);

    expect(cache.cachedReceipt("a")).toMatchObject({ paidCents: 0 });
    const next = cache.warmReceipt("a");
    expect(calls).toHaveLength(2);
    calls[1].answer({ paidCents: 500 });
    await expect(next).resolves.toMatchObject({ paidCents: 500 });
    expect(cache.cachedReceipt("a")).toMatchObject({ paidCents: 500 });
  });

  it("shares one signed logo address between slips, so the logo downloads once", async () => {
    const calls = heldFetch();
    void cache.warmReceipt("a");
    void cache.warmReceipt("b");
    calls[0].answer({ logoUrl: "https://x.test/logo.png?token=1" });
    calls[1].answer({ logoUrl: "https://x.test/logo.png?token=2" });
    await settle();
    expect(cache.cachedReceipt("b")?.logoUrl).toBe("https://x.test/logo.png?token=1");

    // Signed links expire after an hour — an old one is not handed out again.
    await vi.advanceTimersByTimeAsync(31 * 60_000);
    void cache.warmReceipt("c");
    calls[2].answer({ logoUrl: "https://x.test/logo.png?token=3" });
    await settle();
    expect(cache.cachedReceipt("c")?.logoUrl).toBe("https://x.test/logo.png?token=3");
  });

  it("drops the oldest held slips when the hold cap is exceeded", async () => {
    const calls = heldFetch();
    const ids = Array.from({ length: 205 }, (_, i) => `h${i}`);
    for (const id of ids) void cache.warmReceipt(id);
    calls.forEach((c) => c.answer());
    await settle();
    expect(cache.cachedReceipt("h0")).toBeUndefined();
    expect(cache.cachedReceipt("h204")).toBeDefined();
  });
});
