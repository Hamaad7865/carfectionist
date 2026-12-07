import { createElement } from "react";
import { OwedA4, type OwedA4Props, type OwedCustomerView } from "@/components/pdf/OwedA4";
import { htmlToPdf, documentHtml } from "@/lib/pdf/render";
import { formatMUR } from "@/lib/money";
import { muDayLabel } from "@/lib/mu-date";
import type { OwedCustomer, OwedReport } from "@/lib/supabase/queries/owed-report";

// OwedReport → the printable A4 shape. Kept out of the route (and free of any browser) so the
// mapping can be unit-tested: the sheet has to agree with the owing list figure for figure.

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-03-17" → "17 Mar 2026". Hand-rolled (no Intl) so workerd and the browser agree. */
export function shortDate(iso: string | null): string {
  const m = iso ? /^(\d{4})-(\d{2})-(\d{2})/.exec(iso) : null;
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : "—";
}

export function ageLabel(days: number | null): string {
  if (days === null) return "—";
  if (days <= 0) return "today";
  return days === 1 ? "1 day" : `${days} days`;
}

function toCustomerView(c: OwedCustomer): OwedCustomerView {
  const parts: string[] = [];
  if (c.bills.length > 0) parts.push(`${c.bills.length} bill${c.bills.length === 1 ? "" : "s"}`);
  if (c.carriedCents !== 0) parts.push("carried balance");
  if (c.overdueCents > 0) parts.push(`${formatMUR(c.overdueCents)} overdue`);
  return {
    name: c.name,
    summary: parts.join(" · "),
    balance: formatMUR(c.balanceCents),
    bills: c.bills.map((b) => ({
      ref: b.number ?? "Invoice",
      date: shortDate(b.issueDate),
      age: ageLabel(b.ageDays),
      overdue: b.overdue,
      amount: formatMUR(b.outstandingCents),
    })),
    carried:
      c.carriedCents === 0
        ? null
        : {
            label: c.carriedCents > 0 ? "Carried forward from the previous system" : "Store credit carried forward",
            amount: formatMUR(c.carriedCents),
          },
  };
}

export function toOwedPdfProps(report: OwedReport, businessName: string): OwedA4Props {
  return {
    businessName,
    // Noon Mauritius, so the label can't slip a day whichever way the date is read.
    asAtLabel: muDayLabel(`${report.asAt}T12:00:00+04:00`),
    filterNote: report.query ? `Customers matching “${report.query}”` : null,
    totalLabel: formatMUR(report.totalCents),
    customerCount: report.customers.length,
    overdueLabel: formatMUR(report.overdueCents),
    graceDays: report.graceDays,
    customers: report.customers.map(toCustomerView),
  };
}

/** "Generated on Monday 7 December 2026" — the running footer, like the Sales Journal's. */
export function footerLine(nowIso: string): string {
  return `Generated on ${muDayLabel(nowIso)}`;
}

export async function renderOwedPdf(props: OwedA4Props, nowIso: string, baseHref?: string): Promise<ArrayBuffer> {
  const { renderToStaticMarkup } = await import("react-dom/server");
  const html = documentHtml(renderToStaticMarkup(createElement(OwedA4, props)), baseHref);
  return htmlToPdf(html, { footerLeft: footerLine(nowIso) });
}
