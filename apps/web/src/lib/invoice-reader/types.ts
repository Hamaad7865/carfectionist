export type InvoiceDocumentType =
  | "supplier_invoice"
  | "credit_note"
  | "receipt"
  | "delivery_note"
  | "quote"
  | "statement"
  | "other";

export interface InvoiceReaderPage {
  mimeType: string;
  base64: string;
}

export interface InvoiceReaderInput {
  pages: InvoiceReaderPage[];
}

export interface ExtractedSupplier {
  name: string | null;
  brn: string | null;
  vat_number: string | null;
  address: string | null;
  confidence: {
    name: number;
    brn: number;
    vat_number: number;
    address: number;
  };
}

export interface ExtractedInvoiceLine {
  description: string;
  supplier_sku: string | null;
  qty: number;
  unit: string | null;
  unit_price: number;
  line_total: number;
  confidence: number;
}

export interface InvoiceExtraction {
  document_type: InvoiceDocumentType;
  supplier: ExtractedSupplier;
  invoice_number: string | null;
  invoice_date: string | null;
  currency: string;
  prices_include_vat: boolean;
  lines: ExtractedInvoiceLine[];
  subtotal: number | null;
  vat_amount: number | null;
  total: number | null;
  confidence: {
    document_type: number;
    invoice_number: number;
    invoice_date: number;
    currency: number;
    prices_include_vat: number;
    lines: number;
    subtotal: number;
    vat_amount: number;
    total: number;
  };
}

export interface InvoiceReader {
  readonly engine: string;
  readonly model: string;
  read(input: InvoiceReaderInput): Promise<InvoiceExtraction>;
}

export interface InvoiceReaderWarning {
  code: string;
  message: string;
  severity: "warning" | "error";
}
