import { issuerOf } from "./issuer";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { rupeesToCents, formatMUR, presentLine, presentLineDiscount } from "@/lib/money";
import { muDateTime } from "@/lib/mu-date";
import { resolveDocAssets } from "@/lib/pdf/assets";
import { billToAddress } from "@/lib/pdf/fiscal-lock";
import { parseRichDoc } from "@/lib/rich/schema";
import { paidSummary, type PaidPaymentRow } from "@/lib/pdf/paid-box";
import type { DocumentA4Props } from "@/components/pdf/DocumentA4";
import type { StatementA4Props } from "@/components/pdf/StatementA4";
import type { ZReportA4Props } from "@/components/pdf/ZReportA4";
import { getCustomerAgedStatement } from "@/lib/supabase/queries/reports";

/** Assemble ZReportA4 props for a closed till's Z-report — the frozen totals plus the
 *  business header. Shared by the Z-report PDF endpoint and the email path. */
export async function getZReportProps(id: string, sbOverride?: SupabaseClient<any>): Promise<ZReportA4Props | null> {
  const sb = sbOverride ?? (await createClient());
  const { data: z } = await sb.from("z_reports").select("tenant_id, number, scope, totals, note, closed_at, closer:app_users!z_reports_closed_by_fkey(display_name)").eq("id", id).maybeSingle();
  if (!z) return null;
  const { data: bs } = await sb.from("business_settings").select("*").eq("id", z.tenant_id).maybeSingle();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const b: any = bs ?? {};
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const d: any = z;
  return {
    from: {
      tradingName: b.trading_name ?? "Carfectionist",
      address: b.address ?? "",
      brn: b.brn ?? "",
      vatNo: b.vat_number ?? "",
      phone: b.phone ?? "",
    },
    number: d.number,
    scope: d.scope,
    closedAt: d.closed_at ?? null,
    // The person who closed the till. The slip used to name the first cashier instead, so a
    // no-sale day printed a blank (Z000114) and a handover named the wrong person.
    closedByName: d.closer?.display_name?.replace(/\s*\(.*\)\s*$/, "").trim() || null,
    note: d.note ?? null,
    totals: d.totals ?? {},
  };
}

/** Assemble StatementA4 props for a customer — the aged balance plus the business
 *  header, shared by the statement PDF endpoint and the email path. */
export async function getStatementProps(customerId: string, sbOverride?: SupabaseClient<any>): Promise<StatementA4Props | null> {
  const sb = sbOverride ?? (await createClient());
  const [aged, { data: cust }] = await Promise.all([
    getCustomerAgedStatement(customerId),
    sb.from("customers").select("tenant_id").eq("id", customerId).maybeSingle(),
  ]);
  if (!aged || !cust) return null;

  const { data: bs } = await sb.from("business_settings").select("*").eq("id", cust.tenant_id).maybeSingle();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const b: any = bs ?? {};

  const fmtDate = (iso: string) =>
    iso ? new Date(`${iso}T00:00:00+04:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Indian/Mauritius" }) : "—";

  return {
    from: {
      tradingName: b.trading_name ?? "Carfectionist",
      legalName: b.legal_name ?? "",
      country: "Mauritius",
      brn: b.brn ?? "",
      email: b.email ?? "",
      phone: b.phone ?? "",
      vatNo: b.vat_number ?? "",
    },
    customerName: aged.customerName,
    refDate: fmtDate(aged.refDate),
    soldeCents: aged.soldeCents,
    buckets: aged.buckets.map((bk) => ({ label: bk.label, cents: bk.cents })),
    carriedCents: aged.carriedCents,
    invoices: aged.invoices.map((inv) => ({
      date: fmtDate(inv.date),
      number: inv.number,
      detail: inv.lines.length ? inv.lines.map((l) => `${l.qty} × ${l.title}${l.discountPct ? ` (−${l.discountPct}%)` : ""}`).join(" · ") : "—",
      debitCents: inv.debitCents,
      creditCents: inv.creditCents,
    })),
  };
}

/** Assemble DocumentA4 props for a saved document (print route + PDF endpoint).
 *  Pass a client to override the cookie-bound one (the public tokenized PDF
 *  route has no session and supplies the service-role client instead). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function getDocumentProps(id: string, sbOverride?: SupabaseClient<any>): Promise<DocumentA4Props | null> {
  const sb = sbOverride ?? (await createClient());
  const { data: doc } = await sb
    .from("documents")
    .select("*, customers(name, address, country, brn, vat_number)")
    .eq("id", id)
    .maybeSingle();
  if (!doc) return null;

  const [{ data: lines }, { data: bs }, { data: tmpl }] = await Promise.all([
    // vehicles(...) rides along so a document covering several cars prints its charges
    // under the right plate — the join is what makes the grouping possible at all.
    sb.from("document_lines").select("*, vehicles(id, plate, make, model)").eq("document_id", id).order("sort_order"),
    // The shop that owns the document. RLS narrows these to one tenant already, but the
    // share link and the scheduled-send cron run on the service role, where an unfiltered
    // read is whichever row comes back first — the sandbox's name and no BRN on a
    // customer's invoice, or the live shop's terms on a sandbox one.
    sb.from("business_settings").select("*").eq("id", doc.tenant_id).maybeSingle(),
    // limit(1): a shop may keep one default per document type, and maybeSingle() errors
    // on two rows — which left config {} and silently dropped the terms and banners.
    sb.from("document_templates").select("config").eq("tenant_id", doc.tenant_id).eq("is_default", true).limit(1).maybeSingle(),
  ]);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const d: any = doc;
  // The issuing company's identity (tyre centre: tyres or services); the shop's own settings for
  // the default company, exactly as before.
  const issuer = await issuerOf(sb, d, bs ?? null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const b: any = issuer.shop;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const config: any = tmpl?.config ?? {};

  let createdBy = "";
  if (d.created_by) {
    const { data: u } = await sb.from("app_users").select("display_name").eq("id", d.created_by).maybeSingle();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    createdBy = ((u as any)?.display_name ?? "").replace(/\s*\(.*\)\s*$/, "").trim();
  }

  // Acceptance stamp: signature PNG lives in the private vehicle-photos bucket;
  // a short-lived signed URL lets the PDF renderer (and the emailed copy) load it.
  let accepted: DocumentA4Props["accepted"] = null;
  const sig = d.accepted_signature as { path?: string; name?: string; at?: string } | null;
  if (sig) {
    let signatureUrl: string | null = null;
    if (sig.path) {
      const { data: signed } = await sb.storage.from("vehicle-photos").createSignedUrl(sig.path, 3600);
      signatureUrl = signed?.signedUrl ?? null;
    }
    accepted = { name: sig.name ?? null, at: sig.at ? muDateTime(sig.at) : null, signatureUrl };
  }

  // A fully paid invoice prints as the customer's receipt, with how it was paid. Read only
  // then — a quote, a draft, an open or a voided bill never shows a PAID box.
  let paid: DocumentA4Props["paid"] = null;
  if (d.doc_type === "invoice" && d.status === "paid") {
    const { data: pays } = await sb
      .from("payments")
      .select("id, method, amount, change_given, reverses_payment_id, received_at")
      .eq("document_id", id)
      .eq("tenant_id", d.tenant_id)
      .order("received_at");
    paid = paidSummary((pays ?? []) as PaidPaymentRow[]);
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const grossSubtotalCents = ((lines ?? []) as any[]).reduce((s, l) => s + rupeesToCents(Number(l.line_total_excl)), 0);
  const discountExclCents = grossSubtotalCents - rupeesToCents(Number(d.subtotal_excl));

  // The document states ex-VAT figures with VAT as its own row (owner decision, 2026-08-14,
  // matching their reference proforma): Rate and Amount are the taxable price, Subtotal −
  // Discount + VAT = Total. Entry is untouched — a typed shelf price still stores gross and
  // still lands as the TOTAL to the cent; only the split shown above it changed.
  const totalInclCents = rupeesToCents(Number(d.total_incl));
  const discountLabel =
    d.discount_kind === "percent" ? `${Number(d.discount_value)}%`
    : d.discount_kind === "amount" ? `${formatMUR(rupeesToCents(Number(d.discount_value)))} incl. VAT`
    : null;

  return {
    docType: d.doc_type,
    number: d.number,
    issueDate: d.issue_date,
    createdBy,
    // Stamps the page VOID. A killed document that still renders as a live one is the whole
    // reason a customer can be chased for money the shop already wrote off.
    voided: d.status === "void",
    from: {
      tradingName: b.trading_name ?? "Carfectionist",
      legalName: d.issued_legal_name ?? b.legal_name ?? "",
      country: "Mauritius",
      brn: d.issued_brn ?? b.brn ?? "",
      email: b.email ?? "",
      phone: b.phone ?? "",
      vatNo: issuer.vatRegistered ? (d.issued_vat_number ?? b.vat_number ?? "") : "",
    },
    // A company that is not VAT-registered states no VAT: no VAT row, a plain note instead.
    vatRegistered: issuer.vatRegistered,
    billTo: {
      name: d.bill_to_name ?? d.customers?.name ?? "",
      // The address issue_document froze. Only a draft or a quotation falls back to the
      // customer's own — an issued invoice never picks up an address added later.
      address: billToAddress({ docType: d.doc_type, status: d.status, frozen: d.bill_to_address }, d.customers?.address),
      country: d.customers?.country === "MU" ? "Mauritius" : (d.customers?.country ?? "Mauritius"),
      // Frozen bill-to snapshot first (the fiscal truth once issued), else the live customer for
      // a draft. Empty for an individual — the "For" box then omits the lines.
      brn: String(d.bill_to_brn ?? d.customers?.brn ?? "").trim(),
      vatNo: String(d.bill_to_vat_number ?? d.customers?.vat_number ?? "").trim(),
    },
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    lines: (lines ?? []).map((l: any) => ({
      title: l.title,
      detail: l.description,
      // Which car this charge is for. DocumentA4 draws a plate heading and a per-car
      // subtotal only when a document actually covers more than one, so a single-car
      // sheet is untouched.
      vehicle: l.vehicles
        ? {
            id: String(l.vehicles.id),
            plate: l.vehicles.plate ?? null,
            label: [l.vehicles.make, l.vehicles.model].filter(Boolean).join(" ") || null,
          }
        : null,
      // Parsed, not cast: the tablet writes this column too, so a row can hold a
      // shape this build does not know. parseRichDoc returns null rather than
      // throwing, which would take out the print page and the emailed PDF at once.
      rich: parseRichDoc(l.description_richtext),
      unit: l.unit_label ?? null,
      qty: Number(l.qty),
      // The Rate column states the ex-VAT price; a flagged (gross-typed) line backs its shelf
      // figure out at the line's own rate. Amount stays the ledger's line_total_excl so the
      // column always foots to the TOTAL — which matters more on a fiscal document than
      // qty × Rate multiplying exactly (it can sit a cent off on a backed-out rate).
      // presentLine is shared with the back-office screen, which derived this itself and
      // disagreed with the very PDF it links to.
      ...presentLine(l, false),
      // presentLineDiscount is shared with the back-office screen — which showed no
      // discount at all, so the PDF and the screen disagreed about whether one existed.
      discountNote: (() => {
        const d = presentLineDiscount(l, false);
        return d ? `less ${d.label} · ${formatMUR(d.savedCents)}` : null;
      })(),
    })),
    // Subtotal row = pre-order-discount ex-VAT sum; the order discount shows as its own row.
    subtotalCents: grossSubtotalCents,
    discountCents: discountExclCents > 0 ? discountExclCents : undefined,
    discountLabel: discountExclCents > 0 ? discountLabel : undefined,
    vatCents: rupeesToCents(Number(d.vat_total)),
    totalCents: totalInclCents,
    bank: {
      accountName: b.bank_account_name ?? "",
      accountNumber: b.bank_account_number ?? "",
      bankName: b.bank_name ?? "",
    },
    terms: Array.isArray(config.terms) ? config.terms : [],
    assets: await resolveDocAssets(sb, config),
    sectionConfig: d.template_overrides ?? {},
    customFields: Array.isArray(d.template_overrides?.customFields) ? d.template_overrides.customFields : [],
    accepted,
    paid,
  };
}
