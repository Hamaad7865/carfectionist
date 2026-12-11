import type {
  InvoiceExtraction,
  InvoiceReaderWarning,
  ExtractedInvoiceLine,
} from "./types";
import { TOTAL_TOLERANCE_CENTS } from "./review-math";

const VAT_RATE = 15;
const EPSILON = 0.021;
/** Rs 0.05: subtotal + VAT may differ from the printed total by rounding (see review-math). */
const TOTAL_EPSILON = TOTAL_TOLERANCE_CENTS / 100 + 0.0001;

/** A bill the review screen can confirm: a supplier invoice or a supplier credit note. */
export function isSupplierInvoiceExtraction(extraction: InvoiceExtraction): boolean {
  return extraction.document_type === "supplier_invoice" || extraction.document_type === "credit_note";
}

export interface NormalisedInvoice {
  extraction: InvoiceExtraction;
  lines: ExtractedInvoiceLine[];
  warnings: InvoiceReaderWarning[];
}

export function roundAmount(value: number, digits = 2): number {
  const factor = 10 ** digits;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

export function normaliseInvoice(
  extraction: InvoiceExtraction,
  vatRatePct = VAT_RATE,
): NormalisedInvoice {
  const factor = 1 + vatRatePct / 100;
  const lines = extraction.lines.map((line) => {
    if (!extraction.prices_include_vat) {
      return {
        ...line,
        unit_price: roundAmount(line.unit_price, 4),
        line_total: roundAmount(line.line_total, 2),
      };
    }
    return {
      ...line,
      unit_price: roundAmount(line.unit_price / factor, 4),
      line_total: roundAmount(line.line_total / factor, 2),
    };
  });
  const warnings: InvoiceReaderWarning[] = [];

  const normalisedLinesTotal = roundAmount(lines.reduce((sum, line) => sum + line.line_total, 0));
  if (extraction.subtotal == null) {
    warnings.push({
      code: "missing_subtotal",
      message: "The invoice subtotal could not be read.",
      severity: "error",
    });
  } else if (Math.abs(normalisedLinesTotal - extraction.subtotal) > EPSILON) {
    warnings.push({
      code: "line_subtotal_mismatch",
      message: `VAT-exclusive lines total Rs ${normalisedLinesTotal.toFixed(2)}, but the invoice shows a subtotal of Rs ${extraction.subtotal.toFixed(2)}.`,
      severity: "warning",
    });
  }

  if (extraction.subtotal != null && extraction.vat_amount != null) {
    const expectedVat = roundAmount(extraction.subtotal * (vatRatePct / 100));
    if (Math.abs(expectedVat - extraction.vat_amount) > EPSILON) {
      warnings.push({
        code: "vat_rate_mismatch",
        message: `The stated VAT differs from ${vatRatePct}% by Rs ${Math.abs(expectedVat - extraction.vat_amount).toFixed(2)}.`,
        severity: "warning",
      });
    }
  } else if (extraction.vat_amount == null) {
    warnings.push({
      code: "missing_vat",
      message: "The VAT amount could not be read.",
      severity: "error",
    });
  }

  if (extraction.subtotal != null && extraction.vat_amount != null && extraction.total != null) {
    const expectedTotal = roundAmount(extraction.subtotal + extraction.vat_amount);
    if (Math.abs(expectedTotal - extraction.total) > TOTAL_EPSILON) {
      warnings.push({
        code: "total_mismatch",
        message: `Subtotal plus VAT is Rs ${expectedTotal.toFixed(2)}, but the invoice total is Rs ${extraction.total.toFixed(2)}.`,
        severity: "warning",
      });
    }
  } else if (extraction.total == null) {
    warnings.push({
      code: "missing_total",
      message: "The invoice total could not be read.",
      severity: "error",
    });
  }

  for (const [index, line] of lines.entries()) {
    const extended = roundAmount(line.qty * line.unit_price);
    if (Math.abs(extended - line.line_total) > EPSILON) {
      warnings.push({
        code: `line_extension_${index + 1}`,
        message: `Line ${index + 1} calculates to Rs ${extended.toFixed(2)}, but its VAT-exclusive line total is Rs ${line.line_total.toFixed(2)}.`,
        severity: "warning",
      });
    }
  }

  if (extraction.currency !== "MUR") {
    warnings.push({
      code: "unsupported_currency",
      message: `${extraction.currency} is not supported for confirmation. Entered supplier bills must be in MUR.`,
      severity: "error",
    });
  }
  if (extraction.invoice_number == null) {
    warnings.push({
      code: "missing_invoice_number",
      message: "The supplier invoice number could not be read.",
      severity: "error",
    });
  }
  if (extraction.invoice_date == null) {
    warnings.push({
      code: "missing_invoice_date",
      message: "The supplier invoice date could not be read.",
      severity: "error",
    });
  }

  const lowConfidence: Array<[number, string]> = [
    [extraction.confidence.lines, "invoice lines"],
    [extraction.confidence.subtotal, "subtotal"],
    [extraction.confidence.vat_amount, "VAT"],
    [extraction.confidence.total, "invoice total"],
  ];
  for (const [score, label] of lowConfidence) {
    if (score < 0.65) {
      warnings.push({
        code: `low_confidence_${label.replaceAll(" ", "_")}`,
        message: `Reading confidence is low for the ${label}. Verify it against the proof image.`,
        severity: "warning",
      });
    }
  }

  return {
    extraction: {
      ...extraction,
      lines,
    },
    lines,
    warnings,
  };
}

export interface MarginInput {
  previousCost: number;
  newCost: number;
  sellingPrice: number;
  targetMarginPct?: number;
}

export function costAndMargin(input: MarginInput) {
  const target = input.targetMarginPct ?? 30;
  const changePct =
    input.previousCost > 0
      ? roundAmount(((input.newCost - input.previousCost) / input.previousCost) * 100, 2)
      : null;
  const marginPct =
    input.sellingPrice > 0
      ? roundAmount(((input.sellingPrice - input.newCost) / input.sellingPrice) * 100, 2)
      : null;
  const suggestedSellingPrice =
    target < 100
      ? roundAmount(input.newCost / (1 - target / 100), 2)
      : null;
  return {
    changePct,
    direction:
      input.newCost > input.previousCost + 0.00005
        ? "increase"
        : input.newCost < input.previousCost - 0.00005
          ? "decrease"
          : "unchanged",
    marginPct,
    belowTarget: marginPct != null && marginPct < target,
    suggestedSellingPrice,
  } as const;
}
