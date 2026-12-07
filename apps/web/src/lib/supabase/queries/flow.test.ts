import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let db: unknown;
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn(async () => db) }));

import { getDealFlow } from "./flow";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Row = Record<string, any>;
const LATENCY = 100;

function fakeDb(tables: Record<string, Row[]>) {
  const wait = () => new Promise((r) => setTimeout(r, LATENCY));
  return {
    from(name: string) {
      let rows = [...(tables[name] ?? [])];
      let lim: number | null = null;
      const out = () => (lim ? rows.slice(0, lim) : rows);
      const api: any = {
        select: () => api,
        eq: (c: string, v: unknown) => ((rows = rows.filter((r) => r[c] === v)), api),
        neq: (c: string, v: unknown) => ((rows = rows.filter((r) => r[c] !== v)), api),
        order: (c: string, o: { ascending?: boolean } = {}) => {
          const dir = o.ascending === false ? -1 : 1;
          rows.sort((a, b) => String(a[c]).localeCompare(String(b[c])) * dir);
          return api;
        },
        limit: (n: number) => ((lim = n), api),
        maybeSingle: async () => {
          await wait();
          const r = out();
          return r.length > 1 ? { data: null, error: { message: "multiple rows" } } : { data: r[0] ?? null, error: null };
        },
        then: (res: any, rej: any) =>
          (async () => {
            await wait();
            return { data: out(), error: null };
          })().then(res, rej),
      };
      return api;
    },
  };
}

const T = "2026-12-01T10:00:00Z";
const doc = (id: string, doc_type: string, extra: Row = {}): Row => ({
  id, doc_type, status: "issued", number: id.toUpperCase(), created_at: T, issued_at: T, intake: null, job_id: null,
  source_document_id: null, accepted_signature: null, vehicle_id: null, amount_paid: 0, total_incl: 100, ...extra,
});
const job = (id: string, extra: Row = {}): Row => ({
  id, status: "in_progress", created_at: T, scheduled_at: null, started_at: null, ready_at: null, delivered_at: null,
  source_quote_id: null, damage_markers: [], vehicle_id: null, ...extra,
});
const lines = (documentId: string, kind = "service"): Row[] => [{ document_id: documentId, line_kind: kind, products: null }];

const scenarios: Record<string, { tables: Record<string, Row[]>; input: { documentId?: string; jobId?: string } }> = {
  "quote with a job, its invoice, a certificate and a plate": {
    tables: {
      documents: [doc("q1", "quote", { job_id: "j1", vehicle_id: "v1" }), doc("i1", "invoice", { job_id: "j1", source_document_id: "q1", created_at: "2026-12-02T10:00:00Z" })],
      jobs: [job("j1", { source_quote_id: "q1", vehicle_id: "v1" })],
      certificates: [{ id: "c1", job_id: "j1", number: "CERT-1", applied_at: "2026-12-03", expires_at: "2027-12-03" }],
      vehicles: [{ id: "v1", plate: "1727 JZ 19" }],
    },
    input: { documentId: "q1" },
  },
  "quote whose job is found through source_quote_id": {
    tables: {
      documents: [doc("q1", "quote", { vehicle_id: "v1" })],
      jobs: [job("j1", { source_quote_id: "q1", vehicle_id: "v1" })],
      vehicles: [{ id: "v1", plate: "AB 12" }],
    },
    input: { documentId: "q1" },
  },
  "quote that produced three job cards": {
    tables: {
      documents: [doc("q1", "quote")],
      jobs: [job("j1", { source_quote_id: "q1", created_at: "2026-12-01T10:00:00Z" }), job("j2", { source_quote_id: "q1", created_at: "2026-12-01T11:00:00Z" }), job("j3", { source_quote_id: "q1", created_at: "2026-12-01T12:00:00Z" })],
    },
    input: { documentId: "q1" },
  },
  "quote converted to an invoice with no job": {
    tables: {
      documents: [doc("q1", "quote", { vehicle_id: "v1" }), doc("i1", "invoice", { source_document_id: "q1", amount_paid: 100 })],
      document_lines: lines("q1"),
      vehicles: [{ id: "v1", plate: "XY 99" }],
    },
    input: { documentId: "q1" },
  },
  "goods-only quote (intake and job steps drop out)": {
    tables: { documents: [doc("q1", "quote")], document_lines: lines("q1", "product") },
    input: { documentId: "q1" },
  },
  "service quote with nothing else": {
    tables: { documents: [doc("q1", "quote")], document_lines: lines("q1") },
    input: { documentId: "q1" },
  },
  "quote with two invoices, one void: the live one is used": {
    tables: {
      documents: [doc("q1", "quote"), doc("i1", "invoice", { source_document_id: "q1", status: "void", created_at: "2026-12-05T10:00:00Z" }), doc("i2", "invoice", { source_document_id: "q1", created_at: "2026-12-04T10:00:00Z" })],
      document_lines: lines("q1"),
    },
    input: { documentId: "q1" },
  },
  "invoice raised from a quote, with the job on the invoice": {
    tables: {
      documents: [doc("q1", "quote", { vehicle_id: "v1" }), doc("i1", "invoice", { job_id: "j1", source_document_id: "q1" })],
      jobs: [job("j1", { source_quote_id: "q1", vehicle_id: "v1" })],
      certificates: [{ id: "c1", job_id: "j1", number: "CERT-1", applied_at: "2026-12-03", expires_at: null }],
      vehicles: [{ id: "v1", plate: "AB 12" }],
    },
    input: { documentId: "i1" },
  },
  "invoice raised from a quote, no job": {
    tables: { documents: [doc("q1", "quote"), doc("i1", "invoice", { source_document_id: "q1" })], document_lines: lines("q1") },
    input: { documentId: "i1" },
  },
  "standalone invoice (counter sale)": {
    tables: { documents: [doc("i1", "invoice", { vehicle_id: "v9" })], document_lines: lines("i1", "product"), vehicles: [{ id: "v9", plate: "ZZ 1" }] },
    input: { documentId: "i1" },
  },
  "invoice whose source is another invoice (a copy, not a quote)": {
    tables: { documents: [doc("i0", "invoice"), doc("i1", "invoice", { source_document_id: "i0" })], document_lines: lines("i1") },
    input: { documentId: "i1" },
  },
  "document pointing at a job that cannot be read: its invoice is not borrowed": {
    tables: {
      documents: [doc("q1", "quote", { job_id: "jGone" }), doc("iX", "invoice", { job_id: "jGone", number: "SHOULD-NOT-SHOW" })],
      document_lines: lines("q1"),
    },
    input: { documentId: "q1" },
  },
  "the job's quote differs from the invoice's source": {
    tables: {
      documents: [doc("qA", "quote"), doc("qB", "quote", { number: "Q-B" }), doc("i1", "invoice", { job_id: "j1", source_document_id: "qA" })],
      jobs: [job("j1", { source_quote_id: "qB" })],
    },
    input: { documentId: "i1" },
  },
  "plate falls back to the invoice's vehicle": {
    tables: {
      documents: [doc("q1", "quote"), doc("i1", "invoice", { source_document_id: "q1", vehicle_id: "v2" })],
      document_lines: lines("q1"),
      vehicles: [{ id: "v2", plate: "INV 2" }],
    },
    input: { documentId: "q1" },
  },
  "the job's car wins over the quote's": {
    tables: {
      documents: [doc("q1", "quote", { vehicle_id: "vq", job_id: "j1" })],
      jobs: [job("j1", { source_quote_id: "q1", vehicle_id: "vj" })],
      vehicles: [{ id: "vq", plate: "QUOTE CAR" }, { id: "vj", plate: "JOB CAR" }],
    },
    input: { documentId: "q1" },
  },
  "delivered job and a paid invoice": {
    tables: {
      documents: [doc("q1", "quote", { job_id: "j1", status: "accepted" }), doc("i1", "invoice", { job_id: "j1", source_document_id: "q1", amount_paid: 100 })],
      jobs: [job("j1", { source_quote_id: "q1", status: "delivered", delivered_at: "2026-12-06T09:00:00Z" })],
    },
    input: { documentId: "q1" },
  },
  "declined quote": {
    tables: { documents: [doc("q1", "quote", { status: "declined" })], document_lines: lines("q1") },
    input: { documentId: "q1" },
  },
  "anchored on a job": {
    tables: {
      documents: [doc("q1", "quote", { vehicle_id: "v1" }), doc("i1", "invoice", { job_id: "j1", source_document_id: "q1" })],
      jobs: [job("j1", { source_quote_id: "q1", vehicle_id: "v1" })],
      certificates: [{ id: "c1", job_id: "j1", number: "CERT-1", applied_at: "2026-12-03", expires_at: null }],
      vehicles: [{ id: "v1", plate: "AB 12" }],
    },
    input: { jobId: "j1" },
  },
  "anchored on a job with no quote or invoice": {
    tables: { documents: [], jobs: [job("j1", { vehicle_id: "v1" })], vehicles: [{ id: "v1", plate: "LONE" }] },
    input: { jobId: "j1" },
  },
  "unknown document": { tables: { documents: [] }, input: { documentId: "nope" } },
  "unknown job": { tables: { documents: [] }, input: { jobId: "nope" } },
};

const project = (steps: Awaited<ReturnType<typeof getDealFlow>>) =>
  steps === null ? "null" : "\n" + steps.map((s) => [s.key, s.state, s.at ?? "-", s.detail ?? "-", s.href ?? "-"].join(" | ")).join("\n") + "\n";

/** Run to completion under fake timers, counting how many database round trips ran in sequence. */
async function run(tables: Record<string, Row[]>, input: { documentId?: string; jobId?: string }) {
  db = fakeDb(tables);
  const p = getDealFlow(input);
  let done = false;
  void p.finally(() => (done = true));
  let waves = 0;
  while (!done && waves < 40) {
    await vi.advanceTimersByTimeAsync(LATENCY);
    waves++;
  }
  return { out: project(await p), waves };
}

// The expected journeys below were recorded from the original one-query-at-a-time resolver and
// matched by the parallel one on every scenario, so they pin the RULES (which job, quote, invoice,
// certificate and plate a document resolves to) independently of how the reads are scheduled.
describe("getDealFlow", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  for (const [name, { tables, input }] of Object.entries(scenarios)) {
    it(name, async () => {
      expect((await run(tables, input)).out).toMatchSnapshot();
    });
  }

  // Each read is a network round trip (~230ms from Mauritius to a Frankfurt database off Cloudflare's
  // nearest edge), so the length of the chain is the page's load time.
  it.each([
    "quote with a job, its invoice, a certificate and a plate",
    "quote whose job is found through source_quote_id",
    "the job's car wins over the quote's",
    "invoice raised from a quote, with the job on the invoice",
  ])("needs no more than three round trips in a row: %s", async (name) => {
    const { tables, input } = scenarios[name];
    expect((await run(tables, input)).waves).toBeLessThanOrEqual(3);
  });
});

