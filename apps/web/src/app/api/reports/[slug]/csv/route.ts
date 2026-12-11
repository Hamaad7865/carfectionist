import { getReportsData, getExtraReports, getDiscountsReport, getCollectedPayments } from "@/lib/supabase/queries/reports";
import { getSessionContext } from "@/lib/auth/session";
import { hasModule } from "@/lib/auth/roles";
import { createClient } from "@/lib/supabase/server";
import { logAudit } from "@/lib/supabase/audit";
import { getPnlMonth } from "@/lib/supabase/queries/pnl";
import { getSupplierStatement } from "@/lib/supabase/queries/bills";
import { getPurchasesMonth } from "@/lib/supabase/queries/purchases-report";
import { pnlProductRows, pnlSummaryRows } from "@/lib/pnl/csv";

function cell(v: string | number): string {
  let s = String(v);
  // Neutralize spreadsheet formula injection (a cell starting with = + - @ is
  // evaluated by Excel/Sheets). Prefix with a leading apostrophe (OWASP).
  // A plain number (a loss, a credit note) is data, not a formula: leave it alone.
  const plainNumber = typeof v === "number" || /^-?\d+(\.\d+)?$/.test(s);
  if (!plainNumber && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
function toCsv(rows: (string | number)[][]): string {
  return rows.map((r) => r.map(cell).join(",")).join("\r\n");
}
const rs = (cents: number) => (cents / 100).toFixed(2);

export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const session = await getSessionContext();
  if (!session || !["owner", "manager", "accountant"].includes(session.role)) {
    return new Response("Unauthorized", { status: 401 });
  }
  // The owner can switch the Reports module off for one person: honour it for the profit figures too.
  if ((slug === "pnl" || slug === "pnl-products") && !hasModule(session.role, session.modules, "/reports")) {
    return new Response("Unauthorized", { status: 401 });
  }
  const url = new URL(req.url);
  const from = url.searchParams.get("from") ?? undefined;
  const to = url.searchParams.get("to") ?? undefined;
  const m = url.searchParams.get("m") ?? undefined;

  let rows: (string | number)[][];
  let name = slug;

  switch (slug) {
    case "collected": {
      const pays = await getCollectedPayments(from, to, m); // uncapped, unlike the display list
      // A shop with several companies (tyre centre): which company each payment was taken for.
      const sb = await createClient();
      const { data: ents } = await sb.from("legal_entities").select("id, legal_name, trading_name, is_default").eq("is_active", true);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const cos = (ents ?? []) as any[];
      if (cos.length > 1) {
        const main = cos.find((c) => c.is_default);
        const nameOf = (id: string | null | undefined) => {
          const c = cos.find((x) => x.id === id) ?? main;
          return c ? c.trading_name || c.legal_name : "";
        };
        rows = [["Date", "Document", "Company", "Customer", "Method", "Amount (Rs)"], ...pays.map((p) => [p.date, p.number ?? "", nameOf(p.legalEntityId), p.customer ?? "", p.method, rs(p.amountCents)])];
      } else {
        rows = [["Date", "Document", "Customer", "Method", "Amount (Rs)"], ...pays.map((p) => [p.date, p.number ?? "", p.customer ?? "", p.method, rs(p.amountCents)])];
      }
      name = "payments";
      break;
    }
    case "purchases":
    case "purchases-vat": {
      if (!hasModule(session.role, session.modules, "/purchases")) return new Response("Unauthorized", { status: 401 });
      const pm = await getPurchasesMonth(url.searchParams.get("m") ?? undefined);
      const r = pm.report;
      rows =
        slug === "purchases"
          ? [
              ["Purchases", pm.month],
              ["By supplier", "Bills", "Ex-VAT (Rs)", "VAT (Rs)", "Total (Rs)"],
              ...r.bySupplier.map((x) => [x.label, x.bills, rs(x.netCents), rs(x.vatCents), rs(x.grossCents)]),
              ["Total", r.bills, rs(r.netCents), rs(r.vatCents), rs(r.grossCents)],
              [],
              ["By product category (confirmed supplier bill lines)", "Lines", "Ex-VAT (Rs)"],
              ...r.byCategory.map((x) => [x.label, x.bills, rs(x.netCents)]),
            ]
          : [
              ["Input VAT by company", pm.month],
              ["Company", "VAT registered", "Bills", "Ex-VAT (Rs)", "Input VAT paid (Rs)", "Input VAT claimable (Rs)"],
              ...r.byCompany.map((x) => [x.name, x.vatRegistered ? "Yes" : "No", x.bills, rs(x.netCents), rs(x.vatCents), x.claimableCents == null ? "not set" : rs(x.claimableCents)]),
            ];
      name = `${slug}-${pm.month}`;
      break;
    }
    case "supplier-statement": {
      if (!hasModule(session.role, session.modules, "/purchases")) return new Response("Unauthorized", { status: 401 });
      const s = url.searchParams.get("s") ?? "";
      if (!/^[0-9a-f-]{36}$/i.test(s)) return new Response("Unknown supplier", { status: 404 });
      const st = await getSupplierStatement(s);
      if (!st) return new Response("Unknown supplier", { status: 404 });
      rows = [
        ["Supplier statement", st.supplier.name],
        ["Date", "Bill", "Status", "Amount (Rs)", "Still owed after (Rs)"],
        ...st.rows.map((r) => [r.date, r.description, r.paid ? `Paid ${r.paidAt ?? ""}`.trim() : "Not paid", rs(r.billedCents), rs(r.balanceCents)]),
        ["Total", "", "", rs(st.billedCents), rs(st.owedCents)],
      ];
      name = `statement-${st.supplier.name.replace(/[^A-Za-z0-9]+/g, "-").toLowerCase()}`;
      break;
    }
    case "pnl":
    case "pnl-products": {
      // Profit & loss for one month (?m=yyyy-mm). Same people as the rest of this route.
      const pnl = await getPnlMonth(url.searchParams.get("m") ?? undefined);
      rows = slug === "pnl" ? pnlSummaryRows(pnl.month, pnl.result) : pnlProductRows(pnl.result);
      name = `${slug}-${pnl.month}`;
      break;
    }
    case "vat": {
      const d = await getReportsData(from, to);
      rows = [
        ["Month", "Output VAT (Rs)", "Input VAT (Rs)", "Net VAT payable (Rs)"],
        ...d.vatMonthly.map((mo) => [mo.label, rs(mo.outputCents), rs(mo.inputCents), rs(mo.netCents)]),
        ["Total", rs(d.vat.outputCents), rs(d.vat.inputCents), rs(d.vat.netCents)],
        // A two-company shop: each company's invoicing and output VAT, under the months.
        ...(d.byCompany
          ? [[], ["Company", "Invoiced (Rs)", "Output VAT (Rs)", "VAT registered"],
             ...d.byCompany.map((c) => [c.name, rs(c.invoicedCents), rs(c.outputVatCents), c.vatRegistered ? "Yes" : "No"])]
          : []),
      ];
      break;
    }
    case "receivables": {
      const d = await getReportsData(from, to);
      rows = [["Age bucket", "Amount (Rs)"], ...d.aged.map((b) => [b.label, rs(b.cents)]), ["Total outstanding", rs(d.outstandingCents)]];
      break;
    }
    case "cash": {
      // Date-scoped straight off cash_sessions - getCashSessions() ignores
      // from/to (it feeds the Point of Sale screen's fixed recent list).
      const sbc = await createClient();
      let q = sbc.from("cash_sessions").select("opened_at, device_id, opening_float, expected_cash, closing_count, variance, status").order("opened_at", { ascending: true }).limit(1000);
      if (from) q = q.gte("opened_at", `${from}T00:00:00+04:00`);
      if (to) q = q.lte("opened_at", `${to}T23:59:59.999+04:00`);
      const { data: sessRows } = await q;
      rows = [["Opened", "Device", "Opening float (Rs)", "Expected (Rs)", "Counted (Rs)", "Variance (Rs)"]];
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      for (const s of (sessRows ?? []) as any[]) {
        const open = s.status === "open";
        rows.push([
          String(s.opened_at).slice(0, 10),
          s.device_id,
          Number(s.opening_float ?? 0).toFixed(2),
          open ? "" : Number(s.expected_cash ?? 0).toFixed(2),
          open ? "OPEN" : Number(s.closing_count ?? 0).toFixed(2),
          open ? "" : Number(s.variance ?? 0).toFixed(2),
        ]);
      }
      name = "cash-up";
      break;
    }
    case "pnl": {
      const d = await getExtraReports(from, to);
      rows = [
        ["Line", "Amount (Rs)"],
        ["Revenue invoiced", rs(d.pnl.revenueCents)],
        ["Cost of goods sold", rs(-d.pnl.cogsCents)],
        ["Gross profit", rs(d.pnl.grossCents)],
        ["Operating expenses", rs(-d.pnl.expensesCents)],
        ["Net profit", rs(d.pnl.netCents)],
      ];
      break;
    }
    case "bestsellers": {
      const d = await getExtraReports(from, to);
      rows = [["Item", "Qty", "Revenue (Rs)"], ...d.bestSellers.map((b) => [b.name, b.qty, rs(b.revenueCents)])];
      name = "best-sellers";
      break;
    }
    case "technician": {
      const d = await getExtraReports(from, to);
      rows = [["Technician", "Jobs", "Revenue (Rs)"], ...d.byTechnician.map((t) => [t.name, t.jobs, rs(t.revenueCents)])];
      name = "revenue-by-technician";
      break;
    }
    case "discounts": {
      const d = await getDiscountsReport(from, to);
      rows = [
        ["Date", "Invoice", "Customer", "Gross ex-VAT (Rs)", "Line discount (Rs)", "Order discount (Rs)", "Total discount (Rs)", "Discount %", "Total incl (Rs)"],
        ...d.rows.map((r) => [r.date ?? "", r.number ?? "", r.customer ?? "", rs(r.grossExclCents), rs(r.lineDiscountCents), rs(r.orderDiscountCents), rs(r.totalDiscountCents), r.discountPct.toFixed(1), rs(r.netTotalCents)]),
        ["Total", "", "", "", rs(d.lineDiscountCents), rs(d.orderDiscountCents), rs(d.totalDiscountCents), "", ""],
      ];
      name = "discounts-given";
      break;
    }
    default:
      return new Response("Unknown report", { status: 404 });
  }

  // Traceability: data leaving the system is an event (Cashmag: "EXPORTATION
  // DE DONNÉES"). Best-effort — the export itself must never fail on it.
  try {
    const sb = await createClient();
    const { data: au } = await sb.from("app_users").select("id").eq("auth_user_id", session.userId).maybeSingle();
    await logAudit(sb, {
      tenantId: session.tenantId,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      actorId: ((au as any)?.id as string) ?? null,
      eventType: "data_export",
      payload: { report: slug, from: from ?? null, to: to ?? null },
      deviceId: "back-office",
    });
  } catch { /* ignore */ }

  return new Response(toCsv(rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name}.csv"`,
    },
  });
}
