import { describe, expect, it, vi, beforeEach } from "vitest";

// "only a draft can be split by company (this one is issued)": a send issued and split a
// two-company quote, then its delivery failed, and whatever issued it next (the builder's Issue,
// a resend) asked issue_checkout to split it AGAIN under a different key. Only a draft can be
// split, so the database refused. The seam now hands the issued split back as it stands.

const issueDocument = vi.fn();
const issueCheckout = vi.fn();
vi.mock("@/lib/supabase/rpc", () => ({
  issueDocument: (...a: unknown[]) => issueDocument(...a),
  issueCheckout: (...a: unknown[]) => issueCheckout(...a),
  checkoutDocumentIds: async () => [],
}));

import { issueAcrossCompanies } from "./issue-across-companies";
import { KEEP_QUOTE_TOGETHER_KEY } from "@/lib/documents/company-split";

/** A thenable query chain: every filter returns the chain; awaiting it (or maybeSingle) answers. */
function chain(result: { data?: unknown; count?: number }) {
  const c: Record<string, unknown> = {};
  for (const m of ["select", "eq", "neq", "order"]) c[m] = () => c;
  c.maybeSingle = async () => ({ data: result.data ?? null });
  c.then = (ok: (v: unknown) => unknown) => ok({ data: result.data ?? null, count: result.count ?? null });
  return c;
}

/** documents: first the seam's read of the document, then the group read. */
function client(doc: Record<string, unknown>, group: Record<string, unknown>[] = []) {
  const docReads = [{ data: doc }, { data: group }];
  return {
    from: (table: string) => {
      if (table === "legal_entities") {
        return {
          select: (cols: string, opts?: { count?: string }) =>
            opts?.count
              ? chain({ count: 2 })
              : chain({ data: [{ id: "service", sort_order: 2 }, { id: "tyres", sort_order: 1 }] }),
        };
      }
      return chain(docReads.shift() ?? { data: null });
    },
  } as never;
}

describe("issueAcrossCompanies — a two-company shop", () => {
  beforeEach(() => { issueDocument.mockReset(); issueCheckout.mockReset(); });

  it("hands back an already-split quote in company order instead of splitting it again", async () => {
    const sb = client(
      { status: "issued", doc_type: "quote", template_overrides: {}, checkout_group_id: "q1" },
      [
        { id: "q2", number: "TSQ-00013", status: "issued", doc_type: "quote", legal_entity_id: "service", checkout_group_id: "q1" },
        { id: "q1", number: "TTQ-00011", status: "issued", doc_type: "quote", legal_entity_id: "tyres", checkout_group_id: "q1" },
      ],
    );

    const rows = await issueAcrossCompanies(sb, "q1", { idempotencyKey: "quote-accept:q1" });

    expect(issueCheckout).not.toHaveBeenCalled();
    expect(rows.map((r) => r.number)).toEqual(["TTQ-00011", "TSQ-00013"]);
  });

  it("still issues a draft through issue_checkout", async () => {
    issueCheckout.mockResolvedValue([{ id: "q1", number: "TTQ-00012", status: "issued", legal_entity_id: "tyres", checkout_group_id: null }]);
    const sb = client({ status: "draft", doc_type: "quote", template_overrides: {}, checkout_group_id: null });

    const rows = await issueAcrossCompanies(sb, "q1", { idempotencyKey: "quote-send:q1" });

    expect(issueCheckout).toHaveBeenCalledWith(sb, "q1", null, "quote-send:q1", null, null);
    expect(rows[0].number).toBe("TTQ-00012");
  });

  it("keeps the tyre till's One quote choice on issue instead of splitting it", async () => {
    issueDocument.mockResolvedValue({
      id: "q1",
      number: "TTQ-00012",
      status: "issued",
      legal_entity_id: "tyres",
      checkout_group_id: null,
    });
    const sb = client({
      status: "draft",
      doc_type: "quote",
      template_overrides: { [KEEP_QUOTE_TOGETHER_KEY]: true },
      checkout_group_id: null,
    });

    const rows = await issueAcrossCompanies(sb, "q1", { idempotencyKey: "quote-send:q1" });

    expect(issueCheckout).not.toHaveBeenCalled();
    expect(issueDocument).toHaveBeenCalledWith(sb, "q1", null, "quote-send:q1", null);
    expect(rows).toHaveLength(1);
  });

  it("refuses a One quote draft that would silently drop per-company discounts", async () => {
    const sb = client({
      status: "draft",
      doc_type: "quote",
      template_overrides: {
        [KEEP_QUOTE_TOGETHER_KEY]: true,
        companyDiscounts: { tyres: { kind: "percent", value: 5 } },
      },
      checkout_group_id: null,
    });

    await expect(issueAcrossCompanies(sb, "q1")).rejects.toThrow("single quote");
  });

  it("leaves an issued document that was never split to the database's own refusal", async () => {
    issueCheckout.mockRejectedValue(new Error("document already issued (status issued)"));
    const sb = client({ status: "issued", doc_type: "invoice", template_overrides: {}, checkout_group_id: null });

    await expect(issueAcrossCompanies(sb, "i1")).rejects.toThrow("document already issued");
  });
});
