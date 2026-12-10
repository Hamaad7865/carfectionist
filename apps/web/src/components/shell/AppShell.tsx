"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { clearAppliedTheme, restoreSavedTheme } from "@/lib/theme";
import type { SessionContext } from "@/lib/auth/session";
import type { BrandInfo } from "@/lib/brand";
import { ClassicSidebar } from "./ClassicSidebar";
import { Topbar } from "./Topbar";
import { TyreShell } from "@/components/tyrecentre/TyreShell";
import { BottomNav } from "./BottomNav";
import { hasWhatsApp, hasDeviceWhatsAppShare, hasModule, hiddenModulesFor } from "@/lib/auth/roles";
import { ShopFeaturesProvider } from "./ShopFeatures";
import { useBackToClose } from "./useBackToClose";

export function AppShell({
  ctx,
  brand,
  fiscalYears,
  children,
}: {
  ctx: SessionContext;
  brand: BrandInfo;
  fiscalYears: { label: string; from: string; to: string }[];
  children: React.ReactNode;
}) {
  const [navOpen, setNavOpen] = useState(false);
  const pathname = usePathname();
  const router = useRouter();
  // Phones: Back closes the drawer instead of leaving the page. Every other way
  // out (X, backdrop, Escape, More, a link) goes through closeNav, which pops the
  // drawer's history entry first.
  const closeNav = useBackToClose(navOpen, () => setNavOpen(false));
  // Close the mobile drawer whenever the route changes.
  useEffect(() => setNavOpen(false), [pathname]);
  // Dark mode belongs to the back office only: re-apply the saved choice on
  // entry (a client navigation in from /login skips the layout's inline
  // script) and drop it on the way out, so login and public pages stay light.
  const followSystem = brand.key === "tyrecentre";
  useEffect(() => {
    restoreSavedTheme(followSystem);
    return clearAppliedTheme;
  }, [followSystem]);

  if (brand.key === "tyrecentre") {
    return (
      <TyreShell ctx={ctx} brand={brand}>
        <ShopFeaturesProvider whatsapp={hasWhatsApp(ctx.tenantId)} deviceShare={hasDeviceWhatsAppShare(ctx.tenantId)}>{children}</ShopFeaturesProvider>
      </TyreShell>
    );
  }

  return (
    // Pinned to the window (not h-dvh): anything that makes the document taller — a popover, a
    // zoomed browser — then scrolls an empty body behind the shell instead of sliding the whole
    // shell up and leaving a blank strip under it.
    <div className="fixed inset-0 flex overflow-hidden bg-app">
      {/* Desktop: the collapsible sidebar. Phones: the same menu as a drawer ("More" in the tab bar). */}
      <ClassicSidebar
        brand={brand}
        role={ctx.role}
        displayName={ctx.displayName}
        modules={ctx.modules}
        hidden={hiddenModulesFor(ctx.tenantId)}
        mobileOpen={navOpen}
        onMobileOpenChange={(open) => (open ? setNavOpen(true) : closeNav())}
        onNavigate={(href) => closeNav(() => router.push(href))}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar
          brand={brand}
          fiscalYears={fiscalYears}
          canSell={["owner", "manager", "cashier"].includes(ctx.role) && hasModule(ctx.role, ctx.modules, "/sales")}
        />
        <main
          className="flex-1 overflow-x-hidden overflow-y-auto overscroll-contain"
          style={{ background: "radial-gradient(900px 500px at 100% 0%, rgba(43,140,255,.045), transparent 60%)" }}
        >
          <ShopFeaturesProvider whatsapp={hasWhatsApp(ctx.tenantId)} deviceShare={hasDeviceWhatsAppShare(ctx.tenantId)}>{children}</ShopFeaturesProvider>
        </main>
        <BottomNav
          role={ctx.role}
          modules={ctx.modules}
          hidden={hiddenModulesFor(ctx.tenantId)}
          menuOpen={navOpen}
          onMore={() => (navOpen ? closeNav() : setNavOpen(true))}
        />
      </div>
    </div>
  );
}
