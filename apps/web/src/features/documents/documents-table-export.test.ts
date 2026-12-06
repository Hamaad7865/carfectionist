import { describe, expect, it } from "vitest";
import type { DocListRow } from "@/lib/supabase/queries/documents";
import { selectedDocumentsCsv } from "./documents-table-export";

const row = (id: string, customerName: string, number: string | null): DocListRow => ({
  id,
  doc_type: "invoice",
  status: "partly_paid",
  number,
  issue_date: "2026-12-06",
  created_at: "2026-12-06T12:00:00Z",
  total_incl: "32000.00",
  amount_paid: "1000.00",
  customerName,
  methodLabel: "Cash",
  hasDiscount: false,
  comment: null,
  voidReason: null,
  archivedReason: null,
  archivedNote: null,
});

describe("selectedDocumentsCsv", () => {
  it("exports only selected rows and safely quotes text", () => {
    const csv = selectedDocumentsCsv(
      [row("a", "Client, Ltd", "INV-1"), row("b", "=HYPERLINK(\"bad\")", null)],
      ["b"],
    );

    expect(csv).toContain('"Number","Customer","Date","Method","Status","Total (MUR)"');
    expect(csv).toContain('"Draft","\'=HYPERLINK(""bad"")"');
    expect(csv).not.toContain("Client");
  });
});
