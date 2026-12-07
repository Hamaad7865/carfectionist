import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createIntentPrefetcher } from "./intent-prefetch";

describe("createIntentPrefetcher", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const make = () => {
    const prefetch = vi.fn();
    let now = 0;
    const p = createIntentPrefetcher(prefetch, { restMs: 90, freshMs: 20_000, clock: () => now });
    return { p, prefetch, tick: (ms: number) => { now += ms; vi.advanceTimersByTime(ms); } };
  };

  it("warms a row only once the pointer has rested on it", () => {
    const { p, prefetch, tick } = make();
    p.soon("/sales/a");
    tick(60);
    expect(prefetch).not.toHaveBeenCalled();
    tick(40);
    expect(prefetch).toHaveBeenCalledExactlyOnceWith("/sales/a");
  });

  it("does not warm rows the pointer only crossed", () => {
    const { p, prefetch, tick } = make();
    p.soon("/sales/a");
    tick(40);
    p.soon("/sales/b");
    tick(40);
    p.cancel();
    tick(500);
    expect(prefetch).not.toHaveBeenCalled();
  });

  it("warms at once on a press and cancels the pending wait", () => {
    const { p, prefetch, tick } = make();
    p.soon("/sales/a");
    p.now("/sales/a");
    tick(500);
    expect(prefetch).toHaveBeenCalledExactlyOnceWith("/sales/a");
  });

  it("does not ask for the same document again while the answer is fresh, then does", () => {
    const { p, prefetch, tick } = make();
    p.now("/sales/a");
    tick(10_000);
    p.now("/sales/a");
    expect(prefetch).toHaveBeenCalledTimes(1);
    tick(10_001);
    p.now("/sales/a");
    expect(prefetch).toHaveBeenCalledTimes(2);
  });

  describe("background queue", () => {
    it("fetches one document at a time, in order, after a short pause", () => {
      const { p, prefetch, tick } = make();
      p.queue(["/sales/a", "/sales/b", "/sales/c"], { startMs: 800, gapMs: 250 });
      tick(799);
      expect(prefetch).not.toHaveBeenCalled();
      tick(1);
      expect(prefetch.mock.calls).toEqual([["/sales/a"]]);
      tick(250);
      expect(prefetch.mock.calls).toEqual([["/sales/a"], ["/sales/b"]]);
      tick(250);
      expect(prefetch.mock.calls).toEqual([["/sales/a"], ["/sales/b"], ["/sales/c"]]);
      tick(5_000);
      expect(prefetch).toHaveBeenCalledTimes(3);
    });

    it("stops when told to, and a new queue replaces the old one", () => {
      const { p, prefetch, tick } = make();
      p.queue(["/sales/a", "/sales/b"], { startMs: 100, gapMs: 100 });
      tick(100);
      p.stopQueue();
      tick(1_000);
      expect(prefetch.mock.calls).toEqual([["/sales/a"]]);
      p.queue(["/sales/x"], { startMs: 100 });
      p.queue(["/sales/y"], { startMs: 100 });
      tick(100);
      expect(prefetch.mock.calls).toEqual([["/sales/a"], ["/sales/y"]]);
    });

    it("caps the queue and skips what a hover already fetched without waiting a slot", () => {
      const { p, prefetch, tick } = make();
      p.now("/sales/b");
      p.queue(["/sales/a", "/sales/b", "/sales/c", "/sales/d"], { startMs: 100, gapMs: 100, max: 3 });
      tick(100);
      tick(100);
      expect(prefetch.mock.calls).toEqual([["/sales/b"], ["/sales/a"], ["/sales/c"]]);
      tick(5_000);
      expect(prefetch).toHaveBeenCalledTimes(3);
    });

    it("never has more than two in flight, and moves on as each one settles", () => {
      const { p, prefetch, tick } = make();
      const done = new Set<string>();
      p.queue(["/sales/a", "/sales/b", "/sales/c", "/sales/d"], {
        startMs: 0,
        gapMs: 50,
        concurrency: 2,
        settled: (h) => done.has(h),
      });
      tick(1_000);
      expect(prefetch.mock.calls).toEqual([["/sales/a"], ["/sales/b"]]);
      done.add("/sales/a");
      tick(200);
      expect(prefetch.mock.calls).toEqual([["/sales/a"], ["/sales/b"], ["/sales/c"]]);
      done.add("/sales/b").add("/sales/c");
      tick(500);
      expect(prefetch.mock.calls).toEqual([["/sales/a"], ["/sales/b"], ["/sales/c"], ["/sales/d"]]);
    });

    it("gives up on one that never settles, so the queue cannot stall", () => {
      const { p, prefetch, tick } = make();
      p.queue(["/sales/a", "/sales/b", "/sales/c"], { startMs: 0, gapMs: 50, concurrency: 1, giveUpMs: 5_000, settled: () => false });
      for (let t = 0; t < 4_000; t += 100) tick(100);
      expect(prefetch.mock.calls).toEqual([["/sales/a"]]);
      for (let t = 0; t < 2_000; t += 100) tick(100);
      expect(prefetch.mock.calls).toEqual([["/sales/a"], ["/sales/b"]]);
    });
  });
});
