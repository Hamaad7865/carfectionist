import { describe, it, expect, vi, beforeEach } from "vitest";

// Every PDF the Worker makes goes through htmlToPdf over the BROWSER binding. On
// Browser Run's Chrome 152, setContent + "networkidle0" never settles — not even
// for a blank page — so every invoice, share link, statement and Z-report timed
// out after 30 s (2026-11-03). These pin the wait mode that does settle.

const setContent = vi.fn();
const page = {
  setContent,
  evaluate: vi.fn(async () => 1200),
  pdf: vi.fn(async () => new Uint8Array([37, 80, 68, 70])),
  close: vi.fn(async () => {}),
};
const browser = { newPage: vi.fn(async () => page), close: vi.fn(async () => {}), disconnect: vi.fn(async () => {}) };
const pp = vi.hoisted(() => ({
  launch: vi.fn(),
  connect: vi.fn(),
  sessions: vi.fn(),
}));

vi.mock("@opennextjs/cloudflare", () => ({
  getCloudflareContext: () => ({ env: { BROWSER: {} } }),
}));
vi.mock("@cloudflare/puppeteer", () => ({ default: pp }));

import { htmlToPdf } from "./render";

describe("htmlToPdf over the Browser Run binding", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    pp.launch.mockResolvedValue(browser);
    pp.connect.mockResolvedValue(browser);
    pp.sessions.mockResolvedValue([]);
    page.pdf.mockResolvedValue(new Uint8Array([37, 80, 68, 70]));
  });

  it('waits for "load", never "networkidle0"', async () => {
    await htmlToPdf("<p>x</p>");
    expect(setContent).toHaveBeenCalledTimes(1);
    expect(setContent.mock.calls[0][1]).toMatchObject({ waitUntil: "load" });
  });

  it("uses the same wait for a paginated report", async () => {
    await htmlToPdf("<p>x</p>", { footerLeft: "Generated today" });
    expect(setContent.mock.calls[0][1]).toMatchObject({ waitUntil: "load" });
  });

  // Starting a browser is 3.5–5 s of a ~10 s PDF (2026-12-02): a good one is kept for the next.
  it("returns the rendered bytes and leaves the browser running for the next PDF", async () => {
    const out = await htmlToPdf("<p>x</p>");
    expect(new Uint8Array(out)).toEqual(new Uint8Array([37, 80, 68, 70]));
    expect(pp.launch).toHaveBeenCalledWith(expect.anything(), { keep_alive: 60_000 });
    expect(page.close).toHaveBeenCalled();
    expect(browser.disconnect).toHaveBeenCalled();
    expect(browser.close).not.toHaveBeenCalled();
  });

  it("reconnects to a browser nobody is using instead of starting one", async () => {
    pp.sessions.mockResolvedValue([{ sessionId: "busy", connectionId: "c1" }, { sessionId: "free" }]);
    await htmlToPdf("<p>x</p>");
    expect(pp.connect).toHaveBeenCalledTimes(1);
    expect(pp.connect).toHaveBeenCalledWith(expect.anything(), "free");
    expect(pp.launch).not.toHaveBeenCalled();
  });

  it("starts a fresh browser when the free one was taken a moment ago", async () => {
    pp.sessions.mockResolvedValue([{ sessionId: "free" }]);
    pp.connect.mockRejectedValue(new Error("already connected"));
    await htmlToPdf("<p>x</p>");
    expect(pp.launch).toHaveBeenCalledTimes(1);
  });

  it("shuts a browser whose PDF failed, so a broken one is never handed on", async () => {
    page.pdf.mockRejectedValue(new Error("Target closed"));
    await expect(htmlToPdf("<p>x</p>")).rejects.toThrow("Target closed");
    expect(browser.close).toHaveBeenCalled();
    expect(browser.disconnect).not.toHaveBeenCalled();
  });
});
