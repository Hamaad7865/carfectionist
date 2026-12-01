import Link from "next/link";
import { ChipRail } from "@/components/ui/ChipRail";
import { getInventory } from "@/lib/supabase/queries/inventory";
import { getSessionContext } from "@/lib/auth/session";
import { isTyreShop } from "@/lib/auth/roles";
import { CataloguePanel } from "@/features/products/CataloguePanel";
import { getTransfers } from "@/lib/supabase/queries/transfers";
import { TransfersPanel } from "@/features/transfers/TransfersPanel";
import { getRecipes } from "@/lib/supabase/queries/recipes";
import { RecipesPanel } from "@/features/recipes/RecipesPanel";
import { getInventoryOps } from "@/lib/supabase/queries/movements";
import { InventoryPanel } from "@/features/inventory/InventoryPanel";
import { getCategoryStats } from "@/lib/supabase/queries/categories";
import { CategoriesPanel } from "@/features/products/CategoriesPanel";
import { getBusinessProfile } from "@/lib/supabase/queries/settings";
import { ImportExport } from "@/features/dataio/ImportExport";
import { getActiveCompanies } from "@/lib/supabase/queries/companies";

const tabCls = (on: boolean) =>
  `inline-flex h-[38px] items-center justify-center rounded-[10px] px-4 text-[13px] font-bold ${on ? "grad-brand shadow-brand text-white" : "border border-line-2 bg-card text-body"}`;

export default async function ProductsPage({ searchParams }: { searchParams: Promise<{ tab?: string; archived?: string; low?: string; p?: string }> }) {
  const sp = await searchParams;
  // A tyre shop fits stock straight off the shelf: no consumable recipes, so no tab.
  const shop = await getSessionContext();
  const recipesOn = !(shop && isTyreShop(shop.tenantId));
  const tab =
    sp.tab === "transfers" ? "transfers" : sp.tab === "recipes" && recipesOn ? "recipes" : sp.tab === "inventory" ? "inventory" : sp.tab === "categories" ? "categories" : "catalogue";
  const showArchived = sp.archived === "1";
  const inventory = tab === "catalogue" ? await getInventory(showArchived) : null;
  // catalogue OR inventory: the Import/Export buttons render on both, and the import
  // dialog's price hint needs to know how this shop quotes.
  const profile = tab === "catalogue" || tab === "inventory" ? await getBusinessProfile() : null;
  const session = tab === "catalogue" ? shop : null;
  const companies = tab === "catalogue" ? await getActiveCompanies() : [];
  const vatDefault = profile?.vatRate ?? 15;
  const pricesInclVat = profile?.pricesVatInclusive ?? false;
  const transferData = tab === "transfers" ? await getTransfers() : null;
  const recipeData = tab === "recipes" ? await getRecipes() : null;
  const invOps = tab === "inventory" ? await getInventoryOps() : null;
  const categoryData = tab === "categories" ? await getCategoryStats() : null;

  return (
    <div className="flex flex-col gap-4 p-4 sm:p-6">
      <ChipRail className="-mx-4 flex items-center gap-1.5 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:px-0 [&::-webkit-scrollbar]:hidden [&>*]:shrink-0">
        <Link href="/products" aria-current={tab === "catalogue" ? "page" : undefined} className={tabCls(tab === "catalogue")}>Catalogue</Link>
        <Link href="/products?tab=inventory" aria-current={tab === "inventory" ? "page" : undefined} className={tabCls(tab === "inventory")}>Inventory</Link>
        <Link href="/products?tab=categories" aria-current={tab === "categories" ? "page" : undefined} className={tabCls(tab === "categories")}>Categories</Link>
        <Link href="/products?tab=transfers" aria-current={tab === "transfers" ? "page" : undefined} className={tabCls(tab === "transfers")}>Transfers</Link>
        {recipesOn && <Link href="/products?tab=recipes" aria-current={tab === "recipes" ? "page" : undefined} className={tabCls(tab === "recipes")}>Recipes</Link>}
        <div className="flex-1" />
        {(tab === "catalogue" || tab === "inventory") && <ImportExport kind="products" pricesInclVat={pricesInclVat} />}
      </ChipRail>

      {tab === "catalogue" && inventory && session && (
        <CataloguePanel
          // Keyed so a second search hit on this same page starts from that item again.
          key={sp.p ?? ""}
          focusId={sp.p}
          products={inventory.rows}
          locations={inventory.locations}
          showArchived={showArchived}
          vatDefault={vatDefault}
          pricesInclVat={pricesInclVat}
          lowOnly={sp.low === "1"}
          tenantId={session.tenantId}
          companies={companies}
        />
      )}
      {tab === "inventory" && invOps && <InventoryPanel data={invOps} isOwner={shop?.role === "owner"} />}
      {tab === "categories" && categoryData && <CategoriesPanel data={categoryData} />}
      {tab === "transfers" && transferData && <TransfersPanel transfers={transferData.transfers} refData={transferData.ref} />}
      {tab === "recipes" && recipeData && <RecipesPanel data={recipeData} />}
    </div>
  );
}
