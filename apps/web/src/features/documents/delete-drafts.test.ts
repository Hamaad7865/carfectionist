import { describe, expect, it, vi } from "vitest";

const { TENANT } = vi.hoisted(() => ({ TENANT: "11111111-1111-4111-8111-000000000001" }));

let db: unknown;

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn(async () => db) }));
vi.mock("@/lib/auth/session", () => ({
  requireRole: vi.fn(async () => ({ userId: "u", tenantId: TENANT, role: "owner", displayName: "Hamaad", modules: null })),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { deleteDraftAction, deleteDraftsAction } from "./actions";
import { splitSelection } from "./bulk-delete";
import type { DocListRow } from "@/lib/supabase/queries/documents";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

/** A stand-in client: `rpc` answers per document, and the `documents` lookup that names a
 *  blocking child returns one fixed row. */
function fakeDb(answer: (docId: string) => string | null) {
  const child = { data: { doc_type: "invoice", number: "INV-0001", status: "issued" } };
  const chain: Record<string, unknown> = {};
  for (const m of ["select", "eq", "order", "limit"]) chain[m] = () => chain;
  chain.maybeSingle = async () => child;
  return {
    rpc: vi.fn(async (_fn: string, args: { p_document_id: string }) => {
      const message = answer(args.p_document_id);
      return message ? { data: null, error: { message } } : { data: null, error: null };
    }),
    from: () => chain,
  };
}

describe("deleteDraftAction", () => {
  it("reports a refusal instead of claiming the draft is gone", async () => {
    db = fakeDb(() => "only a draft can be discarded");
    const r = await deleteDraftAction(id(1));
    expect(r).toEqual({ ok: false, error: "Only a draft can be deleted — this one has been issued." });
  });

  it("succeeds when the RPC does", async () => {
    db = fakeDb(() => null);
    expect(await deleteDraftAction(id(1))).toEqual({ ok: true, data: { id: id(1) } });
  });
});

describe("deleteDraftsAction", () => {
  it("deletes what it can and names why the rest stayed", async () => {
    db = fakeDb((d) => (d === id(2) ? "only a draft can be discarded" : null));
    const r = await deleteDraftsAction([id(1), id(2), id(3)]);
    expect(r).toEqual({
      ok: true,
      data: { deleted: [id(1), id(3)], failed: [{ id: id(2), error: "Only a draft can be deleted — this one has been issued." }] },
    });
  });

  it("retries a draft that another draft in the batch still pointed at", async () => {
    const gone = new Set<string>();
    const client = fakeDb((d) => {
      if (d === id(1) && !gone.has(id(2))) return 'violates foreign key constraint "documents_source_document_id_fkey"';
      gone.add(d);
      return null;
    });
    db = client;
    const r = await deleteDraftsAction([id(1), id(2)]);
    expect(r).toEqual({ ok: true, data: { deleted: [id(2), id(1)], failed: [] } });
  });

  it("does not loop when nothing can be deleted", async () => {
    const client = fakeDb(() => "only a draft can be discarded");
    db = client;
    const r = await deleteDraftsAction([id(1), id(2)]);
    expect(r.ok && r.data.deleted).toEqual([]);
    expect(client.rpc).toHaveBeenCalledTimes(2);
  });

  it("rejects an empty or malformed selection", async () => {
    db = fakeDb(() => null);
    expect((await deleteDraftsAction([])).ok).toBe(false);
    expect((await deleteDraftsAction(["not-a-uuid"])).ok).toBe(false);
  });
});

describe("splitSelection", () => {
  const row = (n: number, status: string) => ({ id: id(n), status }) as DocListRow;

  it("keeps only drafts for deletion and counts the issued ones left alone", () => {
    const rows = [row(1, "draft"), row(2, "issued"), row(3, "draft"), row(4, "paid")];
    const { drafts, kept } = splitSelection(rows, [id(1), id(2), id(4)]);
    expect(drafts.map((d) => d.id)).toEqual([id(1)]);
    expect(kept).toBe(2);
  });
});
