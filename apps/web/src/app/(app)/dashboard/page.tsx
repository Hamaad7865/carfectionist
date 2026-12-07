import Link from "next/link";
import { ReceiptText, Banknote, Clock, FileText, Package, Users, MapPin, Wrench } from "lucide-react";
import { getDashboard } from "@/lib/supabase/queries/dashboard";
import { getSessionContext } from "@/lib/auth/session";
import { isTyreShop, canViewReconciliation } from "@/lib/auth/roles";
import { PrintOwedButton } from "@/features/reports/PrintOwedButton";
import { StatusPill } from "@/components/ui/StatusPill";
import { formatMUR } from "@/lib/money";
import { ResponsiveSalesPerformanceChart } from "@/features/dashboard/SalesPerformanceChart";
import {
  normalizeSalesPeriodInput,
  type SalesSearchParams,
} from "@/features/dashboard/sales-performance";
import { getBrand } from "@/lib/brand-server";
import { TyreDashboard } from "@/features/tyrecentre/TyreDashboard";

const card = "rounded-[15px] border border-line bg-card";
const METHOD_COLOR: Record<string, string> = {
  card: "#2b8cff",
  cash: "#0da77c",
  juice: "#6a5cff",
  bank_transfer: "#f5a623",
  cheque: "#5a8f7b",
};
const METHOD_LABEL: Record<string, string> = { card: "Card", cash: "Cash", juice: "Juice", bank_transfer: "Bank transfer", cheque: "Cheque" };

/** A headline figure. Phones: one full-width row (icon · label · figure) so a
 *  seven-digit rupee amount never breaks across lines. sm and up: a card. */
function Kpi({ icon: Icon, value, label, tint }: { icon: typeof ReceiptText; value: string; label: string; tint: string }) {
  return (
    <div className={`${card} flex items-center gap-3 px-4 py-3 sm:block sm:p-[17px]`}>
      <span className="grid size-[34px] shrink-0 place-items-center rounded-[10px]" style={{ background: `${tint}22`, color: tint }}>
        <Icon size={18} />
      </span>
      <div className="min-w-0 flex-1 text-[13.5px] font-semibold text-muted sm:hidden">{label}</div>
      <div className="num whitespace-nowrap text-[18px] font-extrabold leading-tight tracking-tight text-ink-strong sm:mt-3.5 sm:text-[24.5px] lg:text-[29px]">{value}</div>
      <div className="mt-0.5 hidden text-[13px] font-medium text-muted sm:block">{label}</div>
    </div>
  );
}

export default async function DashboardPage({ searchParams }: { searchParams: Promise<SalesSearchParams> }) {
  if ((await getBrand()).key === "tyrecentre") return <TyreDashboard />;
  const params = normalizeSalesPeriodInput(await searchParams);
  const [d, session] = await Promise.all([getDashboard(params), getSessionContext()]);
  const name = (session?.displayName ?? "").replace(/\s*\(.*\)\s*$/, "").trim();

  const methodTotal = d.byMethod.reduce((s, m) => s + m.cents, 0) || 1;
  const methodStops = d.byMethod.reduce(
    (result, m) => {
      const start = (result.cents / methodTotal) * 360;
      const nextCents = result.cents + m.cents;
      const end = (nextCents / methodTotal) * 360;
      return {
        cents: nextCents,
        stops: [...result.stops, `${METHOD_COLOR[m.method] ?? "#8c96a1"} ${start}deg ${end}deg`],
      };
    },
    { cents: 0, stops: [] as string[] },
  );
  const stops = methodStops.stops.join(",");

  const bestMax = d.bestServices[0]?.cents ?? 1;

  return (
    <div className="flex flex-col gap-4 p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-[22px] font-extrabold text-ink-strong">
            Welcome back{name ? `, ${name}` : ""}
          </h2>
          <p className="mt-0.5 text-[13.5px] font-medium text-muted">Live figures below read straight from the database through row-level security.</p>
        </div>
        {session && canViewReconciliation(session.role, session.modules, session.tenantId) && <PrintOwedButton />}
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 sm:gap-3.5 lg:grid-cols-4">
        <Kpi icon={ReceiptText} value={formatMUR(d.invoicedCents)} label="Invoiced (issued)" tint="#2b8cff" />
        <Kpi icon={Banknote} value={formatMUR(d.collectedCents)} label="Collected" tint="#0da77c" />
        <Kpi icon={Clock} value={formatMUR(d.outstandingCents)} label="Outstanding" tint="#f5a623" />
        <Kpi icon={FileText} value={String(d.docCount)} label="Invoices" tint="#6a5cff" />
      </div>

      {/* Two-company shop (the tyre centre): the same four figures for each company. */}
      {d.companies && (
        <div className={`${card} p-5`}>
          <div className="font-display text-[15px] font-bold text-ink">By company</div>
          <div className="mt-0.5 text-[12.5px] font-medium text-muted">
            Each company&apos;s own bills and payments — together they make the totals above
          </div>
          {/* Phones: one block per company. */}
          <div className="mt-3 flex flex-col gap-2.5 sm:hidden">
            {d.companies.map((c) => (
              <div key={c.id} className="rounded-[12px] bg-sub px-3.5 py-3">
                <div className="flex items-baseline gap-2">
                  <span className="min-w-0 flex-1 truncate text-[14px] font-bold text-ink-strong">{c.name}</span>
                  <span className="shrink-0 text-[11px] font-medium text-muted">{c.vatRegistered ? "VAT 15%" : "VAT exempt"}</span>
                </div>
                <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5 text-[12.5px]">
                  <dt className="text-muted">Invoiced</dt>
                  <dd className="num text-right font-semibold text-ink">{formatMUR(c.invoicedCents)}</dd>
                  <dt className="text-muted">Collected</dt>
                  <dd className="num text-right font-semibold text-ink">{formatMUR(c.collectedCents)}</dd>
                  <dt className="text-muted">Outstanding</dt>
                  <dd className="num text-right font-semibold text-ink">{formatMUR(c.outstandingCents)}</dd>
                  <dt className="text-muted">Invoices</dt>
                  <dd className="num text-right font-semibold text-ink">{c.invoiceCount}</dd>
                </dl>
              </div>
            ))}
          </div>
          <div className="mt-3 hidden overflow-x-auto sm:block">
            <table className="w-full min-w-[560px] text-[13.5px]">
              <thead>
                <tr className="text-left text-[11px] font-bold uppercase tracking-wider text-muted">
                  <th className="py-2 pr-3">Company</th>
                  <th className="py-2 pr-3 text-right">Invoiced</th>
                  <th className="py-2 pr-3 text-right">Collected</th>
                  <th className="py-2 pr-3 text-right">Outstanding</th>
                  <th className="py-2 text-right">Invoices</th>
                </tr>
              </thead>
              <tbody>
                {d.companies.map((c) => (
                  <tr key={c.id} className="border-t border-line">
                    <td className="py-2.5 pr-3 font-semibold text-ink-strong">
                      {c.name}
                      <span className="ml-2 text-[11px] font-medium text-muted">{c.vatRegistered ? "VAT 15%" : "VAT exempt"}</span>
                    </td>
                    <td className="num py-2.5 pr-3 text-right">{formatMUR(c.invoicedCents)}</td>
                    <td className="num py-2.5 pr-3 text-right">{formatMUR(c.collectedCents)}</td>
                    <td className="num py-2.5 pr-3 text-right">{formatMUR(c.outstandingCents)}</td>
                    <td className="num py-2.5 text-right">{c.invoiceCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <ResponsiveSalesPerformanceChart data={d.salesPerformance} />

      {/* Collected by method + catalogue */}
      <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-[minmax(0,400px)_1fr]">
        <div className={`${card} p-5`}>
          <div className="font-display text-[15px] font-bold text-ink">Collected by method</div>
          <div className="mt-0.5 text-[12.5px] font-medium text-muted">All recorded payments</div>
          {d.byMethod.length === 0 ? (
            <div className="py-10 text-center text-[13.5px] font-medium text-faint">No payments recorded yet.</div>
          ) : (
            <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-4">
              <div className="relative grid size-[136px] shrink-0 place-items-center rounded-full" style={{ background: `conic-gradient(${stops})` }}>
                <div className="grid size-[100px] place-items-center rounded-full bg-card">
                  <span className="num max-w-[94px] text-center text-[13px] font-extrabold leading-tight text-ink-strong">{formatMUR(d.collectedCents)}</span>
                </div>
              </div>
              <div className="flex min-w-[176px] flex-1 flex-col gap-2.5">
                {d.byMethod.map((m) => (
                  <div key={m.method} className="flex items-center gap-2.5">
                    <span className="size-2.5 rounded-[3px]" style={{ background: METHOD_COLOR[m.method] ?? "#8c96a1" }} />
                    <span className="flex-1 text-[13px] font-semibold text-body">{METHOD_LABEL[m.method] ?? m.method}</span>
                    <span className="num text-[13px] font-bold text-ink">{formatMUR(m.cents)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className={`${card} p-5`}>
          <div className="font-display text-[15px] font-bold text-ink">Catalogue &amp; team</div>
          <div className="mt-3 grid grid-cols-1 gap-2.5 text-[13.5px] font-medium min-[400px]:grid-cols-2">
            {[
              { icon: Wrench, label: "Services", value: d.counts.services },
              { icon: Package, label: "Stocked products", value: d.counts.stocked },
              { icon: MapPin, label: "Locations", value: d.counts.locations },
              { icon: Users, label: "Team", value: d.counts.team },
            ].map((r) => (
              <div key={r.label} className="flex items-center gap-2.5 rounded-[11px] bg-sub px-3 py-2.5">
                <r.icon size={16} className="text-link" />
                <span className="flex-1 text-muted">{r.label}</span>
                <span className="num font-bold text-ink">{r.value}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Recent + best sellers */}
      <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
        <div className={`${card} p-5`}>
          <div className="mb-3.5 flex items-center justify-between">
            <span className="font-display text-[15px] font-bold text-ink">Recent documents</span>
            <Link href="/sales" className="text-[12.5px] font-semibold text-link">View all →</Link>
          </div>
          {d.recent.length === 0 ? (
            <div className="py-8 text-center text-[13.5px] font-medium text-faint">No documents yet.</div>
          ) : (
            <div className="flex flex-col">
              {d.recent.map((r) => (
                <Link key={r.id} href={`/sales/${r.id}`} className="flex items-center gap-2.5 rounded-[9px] px-1.5 py-2 hover:bg-sub">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13.5px] font-semibold text-body">{r.customer ?? "—"}</div>
                    <div className="num text-[11.5px] font-medium text-faint">{r.number ?? "Draft"} · {r.date}</div>
                  </div>
                  <span className="num shrink-0 text-[13px] font-bold text-ink">{formatMUR(r.totalCents)}</span>
                  <StatusPill status={r.status} />
                </Link>
              ))}
            </div>
          )}
        </div>

        <div className={`${card} p-5`}>
          <div className="mb-4 font-display text-[15px] font-bold text-ink">{session && isTyreShop(session.tenantId) ? "Best sellers" : "Best-selling services"}</div>
          {d.bestServices.length === 0 ? (
            <div className="py-8 text-center text-[13.5px] font-medium text-faint">Sales analytics activate as invoices are paid.</div>
          ) : (
            <div className="flex flex-col gap-3.5">
              {d.bestServices.map((s, i) => (
                <div key={s.name} className="flex items-center gap-3">
                  <span className="num w-5 text-[14px] font-extrabold text-link">{i + 1}</span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13.5px] font-semibold text-body">{s.name}</div>
                    <div className="mt-1.5 h-[5px] overflow-hidden rounded-[3px] bg-shade/[0.06]">
                      <div className="h-full rounded-[3px]" style={{ width: `${Math.round((s.cents / bestMax) * 100)}%`, background: "#10b5aa" }} />
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="num text-[13px] font-bold text-ink">{formatMUR(s.cents)}</div>
                    <div className="text-[11px] font-medium text-faint">{s.qty} sold</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
