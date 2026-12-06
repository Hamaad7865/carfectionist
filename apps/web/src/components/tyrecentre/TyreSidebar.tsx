"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronRight, ChevronsUpDown, LogOut, Settings2 } from "lucide-react";
import { Sidebar, useSidebar, type SidebarItem, type SidebarSection } from "@/components/ui/easy-sidebar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Kbd } from "@/components/ui/kbd";
import { signOut } from "@/lib/auth/actions";
import { ROLE_LABEL, type Role } from "@/lib/auth/roles";
import { isActiveHref, type BadgeKind, type TcNav, type TcNavLink } from "@/lib/tyrecentre/nav";
import { ENTITY, entityColours, entityVars } from "@/lib/tyrecentre/entity-colours";
import type { ShellStatus } from "@/features/tyrecentre/shell-actions";
import { TyreMark } from "./TyreMark";

export function initials(name: string): string {
  const clean = name.replace(/\s*\(.*\)\s*$/, "").trim();
  const parts = clean.split(/\s+/);
  return (parts.length > 1 ? parts[0][0] + parts[1][0] : clean.slice(0, 2)).toUpperCase();
}

function badgeFor(kind: BadgeKind | undefined, status: ShellStatus | null) {
  if (!kind || !status) return null;
  if (kind === "readyJobs") {
    return status.readyJobs > 0 ? (
      <span className="grid h-[18px] min-w-[18px] place-items-center rounded-[5px] bg-tc-highlight px-1 text-[11px] font-bold text-tc-on-highlight">
        {status.readyJobs}
      </span>
    ) : null;
  }
  if (kind === "lowStock") {
    return status.lowStock > 0 ? (
      <span className="grid h-[18px] place-items-center rounded-[5px] bg-tc-danger-soft px-1.5 text-[11px] font-semibold text-tc-danger-ink">
        {status.lowStock} low
      </span>
    ) : null;
  }
  return null;
}

function toItem(link: TcNavLink, pathname: string, status: ShellStatus | null): SidebarItem {
  const Icon = link.icon;
  const trailing = link.kbd ? (
    <Kbd variant="flat" size="sm" className="bg-transparent font-mono text-[10.5px] text-tc-faint">
      {link.kbd}
    </Kbd>
  ) : link.chevron ? (
    <ChevronRight className="size-4 text-tc-faint" />
  ) : (
    badgeFor(link.badge, status)
  );

  if (link.children) {
    return {
      id: link.key,
      label: link.label,
      icon: <Icon />,
      active: isActiveHref(pathname, link.href),
      defaultOpen: true,
      children: link.children.map((c) => ({
        id: c.key,
        label: c.label,
        href: c.href,
        trailing:
          c.badge === "unpaidInvoices" && (status?.unpaidInvoices ?? 0) > 0 ? (
            <span className="text-[12px] font-medium text-tc-danger">{status!.unpaidInvoices} unpaid</span>
          ) : undefined,
      })),
    };
  }
  return {
    id: link.key,
    label: link.label,
    href: link.href,
    icon: <Icon />,
    active: isActiveHref(pathname, link.href),
    trailing,
  };
}

function Header({ nav, status, companyName }: { nav: TcNav; status: ShellStatus | null; companyName: string }) {
  const { collapsed } = useSidebar();
  const companies = status?.companies ?? [];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={collapsed ? companyName : undefined}
          className="flex h-12 w-full items-center gap-2.5 rounded-lg px-2 text-left outline-none transition-colors hover:bg-tc-sidebar-active/60 focus-visible:ring-2 focus-visible:ring-tc-ink/30 data-[state=open]:bg-tc-sidebar-active"
        >
          <span className="shrink-0">
            <TyreMark size={32} radius={8} />
          </span>
          {!collapsed && (
            <>
              <span className="grid min-w-0 flex-1 leading-tight">
                <span className="truncate text-[14px] font-bold text-tc-ink">{companyName}</span>
                {status?.shopName && <span className="truncate text-[12px] text-tc-muted">{status.shopName}</span>}
              </span>
              <ChevronsUpDown className="size-4 shrink-0 text-tc-faint" />
            </>
          )}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" side="bottom" className="w-60 rounded-[10px]">
        <DropdownMenuLabel className="text-[12px] text-tc-faint">Companies</DropdownMenuLabel>
        {companies.map((c, i) => (
          <DropdownMenuItem key={c.name} className="gap-2">
            <span className="size-3.5 rounded-[4px]" style={{ background: entityColours(i).accent }} />
            <span className="flex-1 truncate">{c.name}</span>
          </DropdownMenuItem>
        ))}
        {nav.settings && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild className="gap-2">
              <Link href="/settings">
                <Settings2 className="size-4" /> Business settings
              </Link>
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Footer({ displayName, role }: { displayName: string; role: Role }) {
  const { collapsed } = useSidebar();
  const name = displayName.replace(/\s*\(.*\)\s*$/, "").trim();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={collapsed ? name : undefined}
          className="flex h-12 w-full items-center gap-2.5 rounded-lg px-2 text-left outline-none transition-colors hover:bg-tc-sidebar-active/60 focus-visible:ring-2 focus-visible:ring-tc-ink/30 data-[state=open]:bg-tc-sidebar-active"
        >
          <Avatar className="size-8 shrink-0 rounded-[8px]">
            <AvatarFallback className="rounded-[8px] bg-linear-135 from-[#2b8cff] to-[#6a5cff] text-[12px] font-bold text-white">
              {initials(displayName)}
            </AvatarFallback>
          </Avatar>
          {!collapsed && (
            <>
              <span className="grid min-w-0 flex-1 leading-tight">
                <span className="truncate text-[14px] font-semibold text-tc-ink">{name}</span>
                <span className="truncate text-[12px] text-tc-muted">{ROLE_LABEL[role]}</span>
              </span>
              <ChevronsUpDown className="size-4 shrink-0 text-tc-faint" />
            </>
          )}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" side="top" className="w-56 rounded-[10px]">
        <DropdownMenuLabel className="leading-tight">
          <div className="text-[13px] font-semibold text-tc-ink">{name}</div>
          <div className="text-[12px] font-normal text-tc-muted">{ROLE_LABEL[role]}</div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <form action={signOut}>
          <DropdownMenuItem asChild className="w-full gap-2 text-tc-danger-ink">
            <button type="submit">
              <LogOut className="size-4" /> Sign out
            </button>
          </DropdownMenuItem>
        </form>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The tyre-centre sidebar — Easy UI's `sidebar`, fed by the shop's nav and live counts. */
export function TyreSidebar({
  nav,
  status,
  brandName,
  displayName,
  role,
  collapsed,
  onCollapsedChange,
  mobileOpen,
  onMobileOpenChange,
}: {
  nav: TcNav;
  status: ShellStatus | null;
  brandName: string;
  displayName: string;
  role: Role;
  collapsed: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
  mobileOpen: boolean;
  onMobileOpenChange: (open: boolean) => void;
}) {
  const pathname = usePathname();
  const companies = status?.companies ?? [];
  const companyName = companies[0]?.name ?? brandName;

  const sections: SidebarSection[] = [
    { id: "shop-floor", title: "Shop floor", items: nav.shopFloor.map((l) => toItem(l, pathname, status)) },
  ];

  if (companies.length > 0) {
    sections.push({
      id: "companies",
      title: "Companies",
      items: companies.map((c, i): SidebarItem => {
        const col = entityColours(i);
        return {
          id: `company-${i}`,
          label: c.name,
          href: nav.settings ? "/settings" : undefined,
          icon: <span className="size-4 rounded-[4px]" style={{ background: col.accent }} />,
          trailing: (
            <span className={`font-mono text-[10.5px] font-semibold tracking-[0.06em] ${ENTITY.ink}`} style={entityVars(i)}>
              {c.vatRegistered ? "VAT" : "NO VAT"}
            </span>
          ),
        };
      }),
    });
  }

  if (nav.till.length > 0) {
    sections.push({
      id: "till",
      title: "Till",
      items: nav.till.map((l): SidebarItem => {
        const Icon = l.icon;
        return {
          id: l.key,
          label: l.label,
          href: l.href,
          icon: <Icon />,
          active: isActiveHref(pathname, l.href),
          trailing:
            l.key === "drawer" && status ? (
              <span className={`text-[12.5px] font-medium ${status.tillOpen ? "text-tc-success" : "text-tc-faint"}`}>
                {status.tillOpen ? "● Open" : "Closed"}
              </span>
            ) : undefined,
        };
      }),
    });
  }

  if (nav.more.length > 0) {
    sections.push({
      id: "more",
      title: "More",
      foldable: true,
      defaultFolded: true,
      items: nav.more.map((l) => toItem(l, pathname, status)),
    });
  }

  if (nav.settings) {
    sections.push({ id: "settings", pinned: true, items: [toItem(nav.settings, pathname, status)] });
  }

  return (
    <Sidebar
      tone="tyre"
      data-tour="sidebar"
      sections={sections}
      header={<Header nav={nav} status={status} companyName={companyName} />}
      footer={<Footer displayName={displayName} role={role} />}
      collapsed={collapsed}
      onCollapsedChange={onCollapsedChange}
      mobileOpen={mobileOpen}
      onMobileOpenChange={onMobileOpenChange}
    />
  );
}
