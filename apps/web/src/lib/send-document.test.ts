import { describe, expect, it, vi, beforeEach } from "vitest";

// A quotation is sent BEFORE it is agreed — the customer has to read a price to accept
// one. So sending a DRAFT quote issues it on the way out. These pin the gate that decides
// that: which documents may travel numberless, and on exactly what terms.

const issueDocument = vi.fn();
const issueCheckout = vi.fn();
vi.mock("@/lib/supabase/rpc", () => ({
  issueDocument: (...a: unknown[]) => issueDocument(...a),
  issueCheckout: (...a: unknown[]) => issueCheckout(...a),
  checkoutDocumentIds: async () => [],
}));

import { sendDocument, sendFailure } from "./send-document";

type Row = Record<string, unknown> | null;

/** The slice of supabase-js sendDocument actually uses to load the document. `companies` is
 *  what a head-count of the shop's active issuing companies answers (one = Carfectionist). */
function client(rows: Row[], companies = 1) {
  const queue = [...rows];
  return {
    from: () => ({
      select: () => ({
        eq: () => ({ count: companies, maybeSingle: async () => ({ data: queue.shift() ?? null }) }),
      }),
    }),
  } as never;
}

const draftQuote = {
  id: "doc-1", tenant_id: "t1", doc_type: "quote", number: null, status: "draft",
  total_incl: "1500.00", issue_date: null, customer_id: "c1", accepted_signature: null,
  customers: { name: "INTERGRAH LTEE" },
};

// Deliberately unsendable, so the run stops right after the gate: the recipient is
// validated AFTER the issue, which is exactly the seam we want to observe.
const send = (sb: never) =>
  sendDocument({ sb, docId: "doc-1", channel: "email", to: "not-an-email", origin: "https://x.test" });

describe("sendDocument — what may be sent without a number", () => {
  beforeEach(() => {
    issueDocument.mockClear();
    issueDocument.mockResolvedValue({ id: "doc-1", number: "A00124", status: "issued" });
  });

  it("issues a draft quotation on the way out, then sends it", async () => {
    issueDocument.mockResolvedValue({ id: "doc-1", number: "A00124", status: "issued" });
    const sb = client([draftQuote, { ...draftQuote, number: "A00124", status: "issued", issue_date: "2026-08-04" }]);

    const r = await send(sb);

    expect(issueDocument).toHaveBeenCalledTimes(1);
    // No stock location (a quote moves none) and NO SESSION — passing one would let a
    // stale till refuse a quotation. The key mirrors quote-accept:<id>, so a double-tap
    // replays instead of burning a second number.
    expect(issueDocument).toHaveBeenCalledWith(sb, "doc-1", null, "quote-send:doc-1", null);
    // Past the gate: it failed on the bad address, not on being a draft — and the failure says
    // the quote WAS issued, or the caller keeps a draft the server has frozen (see below).
    expect(r).toEqual({ ok: false, error: "That email address doesn't look right.", issued: { number: "A00124", status: "issued", parts: 1 } });
  });

  it("a quote that was already numbered before the send carries no `issued` on failure", async () => {
    const r = await send(client([{ ...draftQuote, number: "A00124", status: "issued" }]));
    expect(r).not.toHaveProperty("issued");
  });

  it("refuses a draft invoice — issuing one takes stock and files a sale", async () => {
    const r = await send(client([{ ...draftQuote, doc_type: "invoice" }]));

    expect(issueDocument).not.toHaveBeenCalled();
    expect(r).toEqual({ ok: false, error: "This invoice is still a draft — issue it at the till first." });
  });

  it("calls a credit note a credit note", async () => {
    const r = await send(client([{ ...draftQuote, doc_type: "credit_note" }]));

    expect(issueDocument).not.toHaveBeenCalled();
    expect(r).toEqual({ ok: false, error: "This credit note is still a draft — issue it at the till first." });
  });

  it("refuses a numberless quote that is no longer a draft", async () => {
    const r = await send(client([{ ...draftQuote, status: "void" }]));

    expect(issueDocument).not.toHaveBeenCalled();
    expect(r).toEqual({ ok: false, error: "This quotation is void and can no longer be sent." });
  });

  it("leaves an already-issued document alone", async () => {
    const r = await send(client([{ ...draftQuote, number: "A00124", status: "issued" }]));

    expect(issueDocument).not.toHaveBeenCalled();
    expect(r).toEqual({ ok: false, error: "That email address doesn't look right." });
  });

  it("does not send when the quote could not be issued", async () => {
    issueDocument.mockImplementation(() => { throw new Error("the day is closed"); });

    const r = await send(client([draftQuote]));

    expect(r).toEqual({ ok: false, error: "Couldn't issue this quotation to send it: the day is closed" });
  });

  // The sandbox exists so testing can be undone. A test quotation arriving in a real
  // customer's WhatsApp is the one part of a rehearsal that cannot be — so the typed
  // recipient is DISCARDED there, not merely defaulted. An operator rehearsing a send
  // types a real number, because that is what rehearsing looks like.
  it("throws away the typed recipient on the sandbox tenant", async () => {
    const sb = client([
      { ...draftQuote, number: "TESTQ-1", status: "issued" },
      { is_sandbox: true, sandbox_send_to: "nope" },
    ]);

    const r = await sendDocument({ sb, docId: "doc-1", channel: "email", to: "real@customer.com", origin: "https://x.test" });

    // It validated "nope", not the perfectly good address the operator typed.
    expect(r).toEqual({ ok: false, error: "That email address doesn't look right." });
  });

  it("sends nothing from a sandbox with no test recipient set", async () => {
    const sb = client([
      { ...draftQuote, number: "TESTQ-1", status: "issued" },
      { is_sandbox: true, sandbox_send_to: "  " },
    ]);

    const r = await sendDocument({ sb, docId: "doc-1", channel: "email", to: "real@customer.com", origin: "https://x.test" });

    expect(r).toEqual({ ok: false, error: "This is the test company and it has no test recipient set — nothing was sent." });
  });

  it("leaves the real company's recipients alone", async () => {
    const sb = client([
      { ...draftQuote, number: "A00124", status: "issued" },
      { is_sandbox: false, sandbox_send_to: null },
    ]);

    const r = await send(sb);

    // The typed address is what got validated — no redirect on the live books.
    expect(r).toEqual({ ok: false, error: "That email address doesn't look right." });
  });

  it("reports nothing to send when the document is gone", async () => {
    const r = await send(client([null]));

    expect(r).toEqual({ ok: false, error: "Document not found." });
  });
});

describe("sendDocument — a two-company shop (tyre centre)", () => {
  beforeEach(() => { issueDocument.mockClear(); issueCheckout.mockClear(); });

  it("a quote both companies sell is issued as one quote per company, then every one is sent", async () => {
    issueCheckout.mockResolvedValue([
      { id: "doc-1", number: "Q-0001", status: "issued", legal_entity_id: "garage", checkout_group_id: "doc-1" },
      { id: "doc-2", number: "SQ-0001", status: "issued", legal_entity_id: "service", checkout_group_id: "doc-1" },
    ]);
    const sb = client([
      draftQuote,
      { status: "draft", template_overrides: {} }, // the issue seam reads the draft's stored discounts
      { ...draftQuote, number: "Q-0001", status: "issued" }, // delivering the first quote re-reads it
      { is_sandbox: false, sandbox_send_to: null },
    ], 2);

    const r = await send(sb);

    expect(issueDocument).not.toHaveBeenCalled();
    // Same key and no till, exactly as a one-company send — the split is the database's.
    expect(issueCheckout).toHaveBeenCalledWith(sb, "doc-1", null, "quote-send:doc-1", null, null);
    // The first quote reached delivery (and stopped on the bad address); the second follows it.
    // The failure still names what was issued. Without it the tablet kept its DRAFT chip, and
    // Accept → create job re-saved the whole cart over the issued first-company quote, then asked
    // issue_checkout for a second split: "only a draft can be split by company (this one is issued)".
    expect(r).toEqual({
      ok: false,
      error: "That email address doesn't look right.",
      issued: { number: "Q-0001 + SQ-0001", status: "issued", parts: 2 },
    });
  });
});

describe("sendFailure — both companies' quotes go side by side", () => {
  it("is just the reason when nothing went", () => {
    expect(sendFailure([{ ok: false, error: "Could not render the PDF: x", number: "Q-1" }, { ok: false, error: "y", number: "SQ-1" }]))
      .toBe("Could not render the PDF: x");
  });
  it("names what went and what did not when only some did", () => {
    expect(sendFailure([{ ok: true, number: "Q-1" }, { ok: false, error: "Could not render the PDF: x", number: "SQ-1" }]))
      .toBe("Could not render the PDF: x (Q-1 went; SQ-1 did not.)");
  });
  it("is null when everything went", () => {
    expect(sendFailure([{ ok: true, number: "Q-1" }, { ok: true, number: "SQ-1" }])).toBeNull();
  });
});

describe("sendDocument — a shop with no WhatsApp", () => {
  beforeEach(() => issueDocument.mockClear());

  it("refuses a tyre-centre WhatsApp send BEFORE issuing the quote", async () => {
    // The deployment's one WhatsApp number is Carfectionist's: refusing after the issue
    // would leave a quote numbered for a send that never happened.
    const tyreQuote = { ...draftQuote, tenant_id: "1f060b86-ad63-4dc7-93fb-a1fdfae18b27" };
    const r = await sendDocument({ sb: client([tyreQuote]), docId: "doc-1", channel: "whatsapp", to: "+230 5252 5252", origin: "https://x.test" });

    expect(r).toEqual({ ok: false, error: "WhatsApp isn't offered for this business." });
    expect(issueDocument).not.toHaveBeenCalled();
  });
});
