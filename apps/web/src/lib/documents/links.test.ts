import { describe, expect, it } from "vitest";
import { deriveLinks, relationLabel, saleOf, type LinkableDoc } from "./links";

const doc = (over: Partial<LinkableDoc> & { id: string; docType: string }): LinkableDoc => ({
  number: over.id.toUpperCase(),
  status: "issued",
  checkoutGroupId: null,
  sourceDocumentId: null,
  legalEntityId: null,
  ...over,
});

const COMPANIES = [
  { id: "tyres", name: "Tyre Shop" },
  { id: "service", name: "Service" },
];
const ids = (m: ReturnType<typeof deriveLinks>, id: string) => (m.get(id) ?? []).map((l) => l.id);

describe("deriveLinks", () => {
  // Quote pair (group gq) → one invoice per company (group gi), both sourced from the first quote.
  const visit: LinkableDoc[] = [
    doc({ id: "q1", docType: "quote", checkoutGroupId: "q1", legalEntityId: "tyres" }),
    doc({ id: "q2", docType: "quote", checkoutGroupId: "q1", legalEntityId: "service" }),
    doc({ id: "i1", docType: "invoice", checkoutGroupId: "gi", sourceDocumentId: "q1", legalEntityId: "tyres" }),
    doc({ id: "i2", docType: "invoice", checkoutGroupId: "gi", sourceDocumentId: "q1", legalEntityId: "service" }),
  ];

  it("ties a quote pair and the invoice pair made from it into one visit", () => {
    const links = deriveLinks(visit, COMPANIES);
    expect(ids(links, "q2")).toEqual(["q1", "i1", "i2"]);
    expect(ids(links, "i2")).toEqual(["q1", "q2", "i1"]);
    expect(links.get("i1")?.map((l) => l.companyIndex)).toEqual([0, 1, 1]);
    expect(links.get("i1")?.map((l) => l.companyName)).toEqual(["Tyre Shop", "Service", "Service"]);
  });

  it("links a combined quote to both of its invoices", () => {
    const links = deriveLinks(
      [
        doc({ id: "c", docType: "quote", legalEntityId: "tyres" }),
        doc({ id: "i1", docType: "invoice", checkoutGroupId: "gi", sourceDocumentId: "c", legalEntityId: "tyres" }),
        doc({ id: "i2", docType: "invoice", checkoutGroupId: "gi", sourceDocumentId: "c", legalEntityId: "service" }),
      ],
      COMPANIES,
    );
    expect(ids(links, "c")).toEqual(["i1", "i2"]);
  });

  it("pairs a counter sale's invoices that have no quote", () => {
    const links = deriveLinks(
      [
        doc({ id: "a", docType: "invoice", checkoutGroupId: "a", legalEntityId: "tyres" }),
        doc({ id: "b", docType: "invoice", checkoutGroupId: "a", legalEntityId: "service" }),
      ],
      COMPANIES,
    );
    expect(ids(links, "a")).toEqual(["b"]);
  });

  it("does not treat a duplicated invoice as linked", () => {
    const links = deriveLinks(
      [
        doc({ id: "i1", docType: "invoice", legalEntityId: "tyres" }),
        doc({ id: "copy", docType: "invoice", sourceDocumentId: "i1", legalEntityId: "tyres" }),
      ],
      COMPANIES,
    );
    expect(links.size).toBe(0);
  });

  it("keeps separate visits apart and adds a credit note to its invoice's visit", () => {
    const other = [
      doc({ id: "x1", docType: "quote", checkoutGroupId: "x1", legalEntityId: "tyres" }),
      doc({ id: "x2", docType: "quote", checkoutGroupId: "x1", legalEntityId: "service" }),
    ];
    const links = deriveLinks(
      [...visit, ...other, doc({ id: "cn", docType: "credit_note", sourceDocumentId: "i1", legalEntityId: "tyres" })],
      COMPANIES,
    );
    expect(ids(links, "cn")).toEqual(["q1", "q2", "i1", "i2"]);
    expect(ids(links, "x1")).toEqual(["x2"]);
  });

  it("ignores voided documents and documents that stand alone", () => {
    const links = deriveLinks(
      [...visit.slice(0, 3), { ...visit[3], status: "void" }, doc({ id: "solo", docType: "invoice" })],
      COMPANIES,
    );
    expect(ids(links, "q1")).toEqual(["q2", "i1"]);
    expect(links.has("i2")).toBe(false);
    expect(links.has("solo")).toBe(false);
  });
  it("returns the whole sale, the document itself included, quotes before invoices", () => {
    const sale = saleOf(visit, COMPANIES, "i2");
    expect(sale.map((d) => d.id)).toEqual(["q1", "q2", "i1", "i2"]);
    expect(saleOf(visit, COMPANIES, "nope")).toEqual([]);
  });
});

describe("relationLabel", () => {
  it("names what the other document is to this one", () => {
    expect(relationLabel("quote", "quote")).toBe("Paired quote");
    expect(relationLabel("quote", "invoice")).toBe("Billed as");
    expect(relationLabel("invoice", "quote")).toBe("From quote");
    expect(relationLabel("invoice", "credit_note")).toBe("Credited by");
  });
});
