"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogOut, Plus, X } from "lucide-react";
import { groupNav, navForUser, ROLE_LABEL, type Role } from "@/lib/auth/roles";
import { signOut } from "@/lib/auth/actions";
import type { BrandInfo } from "@/lib/brand";
import { btn } from "@/components/ui/button";
import { Sidebar, useSidebar, type SidebarSection } from "@/components/ui/easy-sidebar";
import { Brand } from "./Brand";
import { ANIMATED_NAV_ICONS } from "./NavIcons";
import { ThemeToggle } from "./ThemeToggle";

const NEW_DOC_HREF = "/sales/new?type=invoice";

function initials(name: string): string {
  const clean = name.replace(/\s*\(.*\)\s*$/, "").trim();
  const parts = clean.split(/\s+/);
  const letters = parts.length > 1 ? parts[0][0] + parts[1][0] : clean.slice(0, 2);
  return letters.toUpperCase();
}

function Header({ brand, onNavigate }: { brand: BrandInfo; onNavigate?: (href: string) => void }) {
  const { collapsed, drawer, close } = useSidebar();
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 px-1 pt-0.5">
        {collapsed ? (
          <span
            role="img"
            aria-label={brand.name}
            className="mx-auto grid size-9 place-items-center rounded-[10px] bg-linear-to-br from-[#2b8cff] to-[#4a6cff] font-display text-[15px] font-extrabold text-white"
          >
            {brand.name.trim().charAt(0).toUpperCase()}
          </span>
        ) : (
          <div className="min-w-0 flex-1">
            <Brand brand={brand} />
          </div>
        )}
        {drawer && (
          <button
            type="button"
            onClick={close}
            aria-label="Close menu"
            className="grid size-10 shrink-0 place-items-center rounded-[11px] text-muted hover:bg-shade/4 hover:text-body"
          >
            <X size={20} />
          </button>
        )}
      </div>
      <Link
        href={NEW_DOC_HREF}
        aria-label="New document"
        title={collapsed ? "New document" : undefined}
        onClick={(e) => {
          if (!drawer) return;
          if (!onNavigate) return close();
          if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
          e.preventDefault();
          onNavigate(NEW_DOC_HREF);
        }}
        className={btn("primary", "lg", collapsed ? "mx-auto !w-9 !px-0 !h-9" : "mx-0.5 w-[calc(100%-4px)] gap-2 text-[14px]")}
      >
        <Plus size={17} strokeWidth={2.4} />
        {!collapsed && "New document"}
      </Link>
    </div>
  );
}

function Footer({ displayName, role }: { displayName: string; role: Role }) {
  const { collapsed } = useSidebar();
  const name = displayName.replace(/\s*\(.*\)\s*$/, "").trim();
  const avatar = (
    <span className="grid size-[34px] shrink-0 place-items-center rounded-[10px] bg-band font-display text-[12px] font-extrabold text-th">
      {initials(displayName)}
    </span>
  );
  const signOutButton = (
    <form action={signOut}>
      <button
        type="submit"
        title="Sign out"
        aria-label="Sign out"
        className="grid size-10 place-items-center rounded-lg text-faint transition-colors hover:bg-card hover:text-rose md:size-8"
      >
        <LogOut size={16} />
      </button>
    </form>
  );

  if (collapsed) {
    return (
      <div className="flex flex-col items-center gap-1.5 py-1">
        <span title={`${name} · ${ROLE_LABEL[role]}`}>{avatar}</span>
        {signOutButton}
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2.5 rounded-xl border border-line bg-shade/4 px-2.5 py-[11px]">
      {avatar}
      <div className="min-w-0 flex-1 leading-tight">
        <div className="truncate text-[13px] font-bold text-ink">{name}</div>
        <div className="text-[11px] font-medium text-muted">{ROLE_LABEL[role]} · Admin</div>
      </div>
      {/* On a phone the topbar has no room for the theme switch; it lives here. */}
      <div className="sm:hidden">
        <ThemeToggle />
      </div>
      {signOutButton}
    </div>
  );
}

/** The classic (Carfectionist / HAZ) menu: Easy UI's sidebar fed by the role-based nav. */
export function ClassicSidebar({
  role,
  displayName,
  modules,
  brand,
  hidden = [],
  mobileOpen,
  onMobileOpenChange,
  onNavigate,
}: {
  role: Role;
  displayName: string;
  modules: string[] | null;
  brand: BrandInfo;
  hidden?: readonly string[];
  mobileOpen: boolean;
  onMobileOpenChange: (open: boolean) => void;
  /** Drawer only: close it (popping its history entry) before the page changes, so Back
   *  returns in one press. */
  onNavigate: (href: string) => void;
}) {
  const pathname = usePathname();
  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);

  const sections: SidebarSection[] = groupNav(navForUser(role, modules).filter((i) => !hidden.includes(i.href))).map((g) => ({
    id: g.key,
    title: g.label ?? undefined,
    foldable: !!g.label,
    items: g.items.map((item) => {
      const active = isActive(item.href);
      // Each icon has its own bespoke hover animation (see NavIcons.tsx).
      const Icon = ANIMATED_NAV_ICONS[item.href] ?? item.icon;
      return {
        id: item.href,
        label: item.label,
        href: item.href,
        active,
        icon: <Icon size={18} strokeWidth={active ? 2.3 : 2} />,
      };
    }),
  }));

  return (
    <Sidebar
      tone="classic"
      sections={sections}
      header={<Header brand={brand} onNavigate={onNavigate} />}
      footer={<Footer displayName={displayName} role={role} />}
      mobileOpen={mobileOpen}
      onMobileOpenChange={onMobileOpenChange}
      onNavigate={onNavigate}
      foldStorageKey="sidebar-collapsed"
      drawerClassName="z-[60]"
    />
  );
}
