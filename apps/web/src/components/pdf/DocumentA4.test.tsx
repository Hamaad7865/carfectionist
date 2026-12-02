import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { DocumentA4, type DocumentA4Props } from "./DocumentA4";

const base: DocumentA4Props = {
  docType: "quote",
  number: "A00116",
  issueDate: "2026-07-04",
  createdBy: "Rakesh",
  from: {
    tradingName: "Carfectionist",
    legalName: "Diamondbrite Reunion (Mauritius) Ltd",
    country: "Mauritius",
    brn: "C22190760",
    email: "carfectionist@gmail.com",
    phone: "+230 5258 8854",
    vatNo: "VAT28070619",
  },
  billTo: { name: "Jean-Pierre Laval", country: "Mauritius" },
  lines: [
    { title: "Full Decontamination & Body Polish", qty: 1, rateCents: 3200000, amountCents: 3200000 },
    { title: "Remove Wheel, Decontamination & Polish", qty: 4, rateCents: 380000, amountCents: 1520000 },
    { title: "Diamondbrite 3-Year Protection (Exterior Only)", qty: 1, rateCents: 3000000, amountCents: 3000000 },
  ],
  subtotalCents: 7720000,
  vatCents: 1158000,
  totalCents: 8878000,
  bank: { accountName: "Diamondbrite Reunion (Mauritius) Ltd", accountNumber: "000449884716", bankName: "MCB" },
  terms: ["Quotation is valid for 5 days."],
};

describe("DocumentA4 — reproduces the Diamondbrite Rs 88,780 document", () => {
  const html = renderToStaticMarkup(<DocumentA4 {...base} />);

  it("renders the correct title and number", () => {
    expect(html).toContain("Quotation");
    expect(html).toContain("A00116");
  });

  it("renders the exact column headers", () => {
    for (const col of ["Item", "Quantity", "Rate", "Amount"]) expect(html).toContain(col);
  });

  it("renders MUR-prefixed money — VAT, total and line amounts", () => {
    expect(html).toContain("MUR 11,580.00"); // VAT
    expect(html).toContain("MUR 88,780.00"); // Total (MUR)
    expect(html).toContain("MUR 32,000.00"); // line amount
    expect(html).toContain("MUR 30,000.00");
  });

  it("renders subtotal before VAT and total even without a discount", () => {
    const subtotalAt = html.indexOf(">Subtotal<");
    const vatAt = html.indexOf(">VAT<");
    const totalAt = html.indexOf(">Total (MUR)<");

    expect(subtotalAt).toBeGreaterThan(-1);
    expect(html).toContain("MUR 77,200.00");
    expect(subtotalAt).toBeLessThan(vatAt);
    expect(vatAt).toBeLessThan(totalAt);
  });

  it("trims the whole-rupee rate (MUR 32,000, not MUR 32,000.00)", () => {
    expect(html).toContain(">MUR 32,000<");
  });

  it("renders the amount in words", () => {
    expect(html).toContain("EIGHTY EIGHT THOUSAND SEVEN HUNDRED EIGHTY RUPEES ONLY");
  });

  it("renders the identity, customer, bank, terms and disclaimer", () => {
    expect(html).toContain("C22190760");
    expect(html).toContain("VAT28070619");
    expect(html).toContain("Jean-Pierre Laval");
    expect(html).toContain("Diamondbrite Reunion (Mauritius) Ltd"); // bank account name
    expect(html).toContain("MCB");
    expect(html).toContain("Quotation is valid for 5 days.");
    expect(html).toContain("This is an electronically generated document, no signature is required.");
  });

  it("never borrows the Diamondbrite artwork: a shop without its own prints none", () => {
    // The tyre centre once printed Carfectionist's letterhead through this fallback.
    expect(html).not.toContain("/brand/covered-by-diamonds.png");
    expect(html).not.toContain("/brand/diamondbrite-forever.png");
    expect(html).not.toContain("/brand/diamondbrite-logo.png");
    expect(html).not.toContain("<img");
  });

  it("prints the artwork its own template names", () => {
    const own = renderToStaticMarkup(
      <DocumentA4
        {...base}
        assets={{ headerBannerUrl: "/brand/covered-by-diamonds.png", footerBannerUrl: "/brand/diamondbrite-forever.png", logoUrl: "/brand/diamondbrite-logo.png" }}
      />,
    );
    expect(own).toContain("/brand/covered-by-diamonds.png");
    expect(own).toContain("/brand/diamondbrite-forever.png");
    expect(own).toContain("/brand/diamondbrite-logo.png");
  });
});

describe("DocumentA4 — invoice fiscal lock", () => {
  it("keeps the tax identity (BRN + VAT) even when config tries to hide the From box", () => {
    const html = renderToStaticMarkup(
      <DocumentA4 {...base} docType="invoice" number="INV-0001" sectionConfig={{ from: false }} />,
    );
    expect(html).toContain("Invoice");
    expect(html).toContain("C22190760");
    expect(html).toContain("VAT28070619");
  });
});

describe("DocumentA4 — a business client's fiscal identity", () => {
  it("prints the client's BRN and VAT number in the For box", () => {
    const html = renderToStaticMarkup(
      <DocumentA4 {...base} billTo={{ name: "ACME Ltd", country: "Mauritius", brn: "C99887766", vatNo: "VAT55667788" }} />,
    );
    expect(html).toContain("C99887766");
    expect(html).toContain("VAT55667788");
  });

  it("leaves the For box as name + country for an individual with neither", () => {
    const html = renderToStaticMarkup(
      <DocumentA4 {...base} billTo={{ name: "Jean-Pierre Laval", country: "Mauritius" }} />,
    );
    // The client half never invents a label the client doesn't have a value for.
    const forBox = html.slice(html.indexOf("Jean-Pierre Laval"));
    expect(forBox).not.toContain("BRN:");
    expect(forBox).not.toContain("VAT NUMBER:");
  });

  it("prints the client's address in the For box, between the name and the country", () => {
    const html = renderToStaticMarkup(
      <DocumentA4 {...base} billTo={{ name: "ACME Ltd", address: "12 Royal Road, Moka", country: "Mauritius" }} />,
    );
    const forBox = html.slice(html.indexOf("ACME Ltd"));
    expect(forBox).toContain("12 Royal Road, Moka");
    expect(forBox.indexOf("12 Royal Road, Moka")).toBeLessThan(forBox.indexOf("Mauritius"));
  });

  it("adds no line to the For box for a client with no address", () => {
    const withBlank = renderToStaticMarkup(
      <DocumentA4 {...base} billTo={{ name: "Jean-Pierre Laval", address: "   ", country: "Mauritius" }} />,
    );
    const without = renderToStaticMarkup(
      <DocumentA4 {...base} billTo={{ name: "Jean-Pierre Laval", country: "Mauritius" }} />,
    );
    expect(withBlank).toBe(without);
  });
});

describe("DocumentA4 — client acceptance stamp", () => {
  it("renders the signature block when accepted", () => {
    const html = renderToStaticMarkup(
      <DocumentA4 {...base} accepted={{ name: "ANESH", at: "13 Jul 2026, 14:31", signatureUrl: "https://x/sig.png" }} />,
    );
    expect(html).toContain("Accepted by the client");
    expect(html).toContain("ANESH");
    expect(html).toContain("https://x/sig.png");
  });
  it("omits the block entirely when not accepted", () => {
    const html = renderToStaticMarkup(<DocumentA4 {...base} />);
    expect(html).not.toContain("Accepted by the client");
  });
});

describe("DocumentA4 — a line that explains itself", () => {
  // The line this whole feature exists for: a Rs 30,434.78 price with the four
  // bullets underneath that justify it.
  const diamondbrite = {
    schemaVersion: 1 as const,
    blocks: [
      {
        type: "ul" as const,
        items: [
          [{ text: "Full Vehicle decontamination" }],
          [{ text: "Paint Correction ( 1 - 5 Step polishing depending on surface damages)" }],
          [{ text: "Ceramic Coating 3 years protection on body only" }],
          [{ text: "Plastic treatment and restoration" }],
        ],
      },
    ],
  };

  it("prints the bullets as a real list under the title", () => {
    const html = renderToStaticMarkup(
      <DocumentA4
        {...base}
        lines={[{ title: "Diamondbrite 3 YEARS PROTECTION Exterior only", qty: 1, rateCents: 3043478, amountCents: 3043478, rich: diamondbrite }]}
      />,
    );
    expect(html).toContain("<ul");
    // Inside list items, not run together in one pre-wrap blob. (Counting every
    // <li on the page would also catch the terms list at the foot of the document.)
    expect(html).toContain("Full Vehicle decontamination</li>");
    expect(html).toContain("Paint Correction ( 1 - 5 Step polishing depending on surface damages)</li>");
    expect(html).toContain("Ceramic Coating 3 years protection on body only</li>");
    expect(html).toContain("Plastic treatment and restoration</li>");
  });

  it("still prints a plain detail for a line saved before rich content existed", () => {
    const html = renderToStaticMarkup(
      <DocumentA4 {...base} lines={[{ title: "Wash", qty: 1, rateCents: 30000, amountCents: 30000, detail: "Exterior only" }]} />,
    );
    expect(html).toContain("Exterior only");
  });

  it("prefers the tree over the flat mirror when a line carries both", () => {
    const html = renderToStaticMarkup(
      <DocumentA4
        {...base}
        lines={[{ title: "X", qty: 1, rateCents: 100, amountCents: 100, detail: "flat mirror", rich: diamondbrite }]}
      />,
    );
    expect(html).toContain("Full Vehicle decontamination");
    expect(html).not.toContain("flat mirror");
  });

  it("shows the unit beside the quantity", () => {
    const html = renderToStaticMarkup(
      <DocumentA4 {...base} lines={[{ title: "Waterspot treatment", qty: 3, unit: "panels", rateCents: 100000, amountCents: 300000 }]} />,
    );
    expect(html).toContain("3 panels");
  });

  it("keeps a bare quantity when the line has no unit", () => {
    const html = renderToStaticMarkup(
      <DocumentA4 {...base} lines={[{ title: "Wash", qty: 2, rateCents: 100000, amountCents: 200000 }]} />,
    );
    expect(html).not.toContain("2 undefined");
  });

  it("tells the printer not to split a table inside a line across pages", () => {
    const html = renderToStaticMarkup(<DocumentA4 {...base} />);
    expect(html).toContain("table { page-break-inside: avoid; }");
  });
});

/**
 * Yogen brings three cars. He signs ONE quotation and pays ONE bill, but the question he
 * asks at the counter is "what does my Hilux cost" — so the charges group under the plate
 * they belong to, each with that car's own subtotal.
 */
describe("DocumentA4 — one document, several cars", () => {
  const hilux = { id: "v1", plate: "2087 JL 25", label: "Toyota Hilux" };
  const swift = { id: "v2", plate: "9876 ZZ 19", label: "Suzuki Swift" };
  const multi: DocumentA4Props = {
    ...base,
    lines: [
      { title: "Full detail", qty: 1, rateCents: 500000, amountCents: 500000, vehicle: hilux },
      { title: "Wax", qty: 1, rateCents: 100000, amountCents: 100000, vehicle: hilux },
      { title: "Interior clean", qty: 1, rateCents: 250000, amountCents: 250000, vehicle: swift },
      { title: "Air freshener", qty: 1, rateCents: 20000, amountCents: 20000 },
    ],
    subtotalCents: 870000,
    vatCents: 130500,
    totalCents: 1000500,
  };
  const html = renderToStaticMarkup(<DocumentA4 {...multi} />);

  it("heads each car's charges with its plate", () => {
    expect(html).toContain("2087 JL 25");
    expect(html).toContain("9876 ZZ 19");
    expect(html).toContain("Toyota Hilux");
  });

  it("subtotals each car ex-VAT — the basis every other figure on the sheet uses", () => {
    // Hilux: 5,000 + 1,000. Swift: 2,500. Neither is the document total.
    expect(html).toContain("6,000.00");
    expect(html).toContain("2,500.00");
  });

  it("puts charges that belong to no car under their own heading, last", () => {
    expect(html).toContain("Other items");
    expect(html.indexOf("Other items")).toBeGreaterThan(html.indexOf("9876 ZZ 19"));
  });

  it("the grand total is still the document's own — grouping is presentation, not money", () => {
    expect(html).toContain("10,005.00");
  });

  it("a one-car document draws no headings at all", () => {
    const one = renderToStaticMarkup(
      <DocumentA4 {...base} lines={base.lines.map((l) => ({ ...l, vehicle: hilux }))} />,
    );
    expect(one).not.toContain("2087 JL 25");
    expect(one).not.toContain("Other items");
  });

  /**
   * The cashier prices the Hilux, switches to the Swift, then goes BACK to the Hilux —
   * exactly what the car switcher invites. Lines are stored in the order they were typed,
   * so the Hilux's charges arrive scattered. It must still be named once, with ONE
   * subtotal: heading it twice printed Rs 6,000 twice against an Rs 8,500 document.
   */
  describe("a car whose charges were typed out of order", () => {
    const interleaved = renderToStaticMarkup(
      <DocumentA4
        {...base}
        lines={[
          { title: "Full detail", qty: 1, rateCents: 500000, amountCents: 500000, vehicle: hilux },
          { title: "Interior clean", qty: 1, rateCents: 250000, amountCents: 250000, vehicle: swift },
          { title: "Wax", qty: 1, rateCents: 100000, amountCents: 100000, vehicle: hilux },
        ]}
        subtotalCents={850000}
        vatCents={127500}
        totalCents={977500}
      />,
    );
    const times = (needle: string) => interleaved.split(needle).length - 1;

    it("names each car exactly once", () => {
      expect(times("2087 JL 25")).toBe(1);
      expect(times("9876 ZZ 19")).toBe(1);
    });

    it("states each car's subtotal once, and they add up to the document's", () => {
      // Hilux 5,000 + 1,000 = 6,000; Swift 2,500. 6,000 + 2,500 = 8,500 = subtotalCents.
      expect(times("6,000.00")).toBe(1);
      expect(times("2,500.00")).toBe(2); // the Swift's line amount AND its subtotal
      expect(interleaved).toContain("8,500.00");
    });

    it("gathers the scattered charges under their own car, in the order it was first worked on", () => {
      expect(interleaved.indexOf("Full detail")).toBeLessThan(interleaved.indexOf("Wax"));
      expect(interleaved.indexOf("Wax")).toBeLessThan(interleaved.indexOf("Interior clean"));
      expect(interleaved.indexOf("2087 JL 25")).toBeLessThan(interleaved.indexOf("9876 ZZ 19"));
    });
  });
});

describe("DocumentA4 — a fully paid invoice prints as the receipt", () => {
  const paid = {
    rows: [
      { method: "Juice", at: "Nov 27, 2026 10:00", amountCents: 5000000, reversal: false },
      { method: "Cash", at: "Nov 27, 2026 14:51", amountCents: 3878000, reversal: false },
    ],
    changeCents: 22000,
  };
  const inv = { ...base, docType: "invoice" as const, number: "INV-0042" };

  it("titles itself Receipt, keeps the VAT invoice number, and shows how it was paid", () => {
    const html = renderToStaticMarkup(<DocumentA4 {...inv} paid={paid} />);
    expect(html).toContain(">Receipt</h1>");
    expect(html).toContain("VAT Invoice No #");
    expect(html).toContain("INV-0042");
    expect(html).toContain("Receipt For");
    expect(html).toContain("Paid");
    expect(html).toContain("Juice");
    expect(html).toContain("MUR 50,000.00");
    expect(html).toContain("Change given");
    expect(html).toContain("Balance due");
    // The totals a receipt states are the invoice's own.
    expect(html).toContain("MUR 88,780.00");
    // Nobody needs the bank account — or quote/overdue terms — once it is paid.
    expect(html).not.toContain("Bank Details");
    expect(html).not.toContain("Terms and Conditions");
  });

  it("says Invoice No # (not VAT) for a company that is not VAT-registered", () => {
    const html = renderToStaticMarkup(<DocumentA4 {...inv} vatRegistered={false} paid={paid} />);
    expect(html).toContain("Invoice No #");
    expect(html).not.toContain("VAT Invoice No #");
  });

  it("stays an Invoice with bank details while unpaid", () => {
    const html = renderToStaticMarkup(<DocumentA4 {...inv} paid={null} />);
    expect(html).toContain(">Invoice</h1>");
    expect(html).toContain("Bank Details");
    expect(html).toContain("Terms and Conditions");
    expect(html).not.toContain("Balance due");
  });

  it("never reads as paid when voided, nor on a quote", () => {
    const voided = renderToStaticMarkup(<DocumentA4 {...inv} voided paid={paid} />);
    expect(voided).toContain(">Invoice</h1>");
    expect(voided).not.toContain("Balance due");
    const quote = renderToStaticMarkup(<DocumentA4 {...base} paid={paid} />);
    expect(quote).toContain(">Quotation</h1>");
    expect(quote).not.toContain("Balance due");
  });
});
