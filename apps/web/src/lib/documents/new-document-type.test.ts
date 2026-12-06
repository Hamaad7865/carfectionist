import { describe, expect, it } from "vitest";
import { newDocumentType } from "./new-document-type";

describe("newDocumentType", () => {
  it("always starts Tyre Centre documents as quotes", () => {
    expect(newDocumentType(true, undefined)).toBe("quote");
    expect(newDocumentType(true, "invoice")).toBe("quote");
  });

  it("keeps the requested type for the classic app", () => {
    expect(newDocumentType(false, "invoice")).toBe("invoice");
    expect(newDocumentType(false, undefined)).toBe("quote");
  });
});
