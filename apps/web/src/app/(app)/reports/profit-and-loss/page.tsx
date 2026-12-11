import { requireRole } from "@/lib/auth/session";
import { getPnlPageData } from "@/lib/supabase/queries/pnl";
import { PnlNav, type PnlTab } from "@/features/pnl/PnlNav";
import { OverviewTab } from "@/features/pnl/OverviewTab";
import { ProductsTab } from "@/features/pnl/ProductsTab";
import { BreakdownsTab } from "@/features/pnl/BreakdownsTab";

export const metadata = { title: "Profit & loss" };

export default async function ProfitAndLossPage({ searchParams }: { searchParams: Promise<{ m?: string; tab?: string }> }) {
  // Same people as expenses and the rest of Accounting; /reports' layout also checks module access.
  await requireRole("owner", "manager", "accountant");
  const sp = await searchParams;
  const tab: PnlTab = sp.tab === "products" || sp.tab === "breakdowns" ? sp.tab : "overview";
  const data = await getPnlPageData(sp.m);
  return (
    <div className="mx-auto flex w-full max-w-[1180px] flex-col gap-6 p-4 sm:p-7">
      <PnlNav month={data.month} currentMonth={data.currentMonth} tab={tab} />
      {tab === "overview" && <OverviewTab data={data} />}
      {tab === "products" && (
        <ProductsTab
          rows={data.result.products}
          from={data.from}
          to={data.to}
          targetPct={data.targetMarginPct}
          discountAdjustmentCents={data.result.discountAdjustmentCents}
          revenueCents={data.result.revenueCents}
        />
      )}
      {tab === "breakdowns" && <BreakdownsTab result={data.result} />}
    </div>
  );
}
