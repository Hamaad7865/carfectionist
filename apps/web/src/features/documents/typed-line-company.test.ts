import { describe, expect, it } from "vitest";
import { lineCompanyId } from "@/lib/documents/company-split";
import { saveDraftInputSchema, toRpcLines } from "./payload";
import { toSaveDraftLines, blankLine, moveLineToCompany } from "./builder/state";

// A typed line billed by the company picked under "Billed by" (20261130000010). Same rule as the
// tablet's lineCompanyId and the database's app.lines_stamp_entity: a typed line's own company,
// else the draft's, else the main one; a catalogue line always follows its product.
const tyres = { id: "11111111-1111-4111-8111-111111111111", isDefault: true };
const services = { id: "22222222-2222-4222-8222-222222222222", isDefault: false };
const companies = [tyres, services];
const products = new Map<string, string | null>([["p-tyre", tyres.id]]);

describe("a typed line's company", () => {
  it("is the one picked, then the draft's, then the main one", () => {
    expect(lineCompanyId(null, products, companies, null, services.id)).toBe(services.id);
    expect(lineCompanyId(null, products, companies, services.id, null)).toBe(services.id);
    expect(lineCompanyId(null, products, companies, null, "gone")).toBe(tyres.id);
  });

  it("never moves a catalogue line off its product", () => {
    expect(lineCompanyId("p-tyre", products, companies, null, services.id)).toBe(tyres.id);
  });

  it("rides the save payload on a typed line only, and survives the zod seam", () => {
    const typed = { ...blankLine(), title: "Alignment", unitCents: 80_000, companyId: services.id };
    const catalogue = { ...blankLine(), productId: "p-tyre", title: "Tyre", unitCents: 260_000, lineKind: null, companyId: services.id };
    const parsed = saveDraftInputSchema.parse({ doc: { docType: "invoice" }, lines: toSaveDraftLines([typed, catalogue]) });
    const rpc = toRpcLines(parsed.lines);
    expect(rpc[0].legal_entity_id).toBe(services.id);
    expect("legal_entity_id" in rpc[1]).toBe(false);
  });

  it("sends nothing when none was picked (one-company shops unchanged)", () => {
    const rpc = toRpcLines(saveDraftInputSchema.parse({ doc: { docType: "quote" }, lines: toSaveDraftLines([{ ...blankLine(), title: "Wash" }]) }).lines);
    expect("legal_entity_id" in rpc[0]).toBe(false);
  });
});

describe("moving a typed line to another company", () => {
  it("puts the VAT back when it moves to a VAT-registered company", () => {
    // Saved under the non-VAT company, the line came back at 0%.
    expect(moveLineToCompany({ vatRatePct: 0 }, tyres.id, true)).toEqual({ companyId: tyres.id, vatRatePct: 15 });
  });
  it("leaves a rate alone otherwise", () => {
    expect(moveLineToCompany({ vatRatePct: 15 }, services.id, false)).toEqual({ companyId: services.id, vatRatePct: 15 });
    expect(moveLineToCompany({ vatRatePct: 15 }, tyres.id, true)).toEqual({ companyId: tyres.id, vatRatePct: 15 });
  });
});
