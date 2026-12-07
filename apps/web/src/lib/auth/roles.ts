import {
  LayoutDashboard,
  ClipboardList,
  CalendarClock,
  Users,
  ReceiptText,
  Package,
  Truck,
  BarChart3,
  Inbox,
  BadgeCheck,
  Settings2,
  History,
  MonitorSmartphone,
  Megaphone,
  MessageCircle,
  BookText,
  Scale,
  type LucideIcon,
} from "lucide-react";

export type Role = "owner" | "manager" | "cashier" | "technician" | "accountant";

export const ROLE_LABEL: Record<Role, string> = {
  owner: "Owner",
  manager: "Manager",
  cashier: "Cashier",
  technician: "Technician",
  accountant: "Accountant",
};

export type NavGroupKey = "home" | "workshop" | "sales" | "customers" | "stock" | "finance" | "admin";

export interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  roles: Role[];
  group: NavGroupKey;
}

/** Sidebar sections, in order. "home" has no heading — Dashboard sits on its
 *  own at the top. A new module only needs a `group`; the sidebar does the rest. */
export const NAV_GROUPS: { key: NavGroupKey; label: string | null }[] = [
  { key: "home", label: null },
  { key: "workshop", label: "Workshop" },
  { key: "sales", label: "Sales" },
  { key: "customers", label: "Customers" },
  { key: "stock", label: "Stock & Purchasing" },
  { key: "finance", label: "Finance" },
  { key: "admin", label: "Admin" },
];

const ALL: Role[] = ["owner", "manager", "cashier", "technician", "accountant"];

// Sidebar order and per-role visibility. Cashier deliberately excludes
// Accounting & Reports (and Purchases/Settings) — enforced again at the
// route layout and by RLS.
export const NAV: NavItem[] = [
  { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard, roles: ALL, group: "home" },
  { label: "Jobs", href: "/jobs", icon: ClipboardList, roles: ["owner", "manager", "cashier", "technician"], group: "workshop" },
  { label: "Appointments", href: "/appointments", icon: CalendarClock, roles: ["owner", "manager", "cashier"], group: "workshop" },
  { label: "Contacts", href: "/contacts", icon: Users, roles: ["owner", "manager", "cashier", "accountant"], group: "customers" },
  { label: "Sales & Invoices", href: "/sales", icon: ReceiptText, roles: ["owner", "manager", "cashier", "accountant"], group: "sales" },
  { label: "Products & Inventory", href: "/products", icon: Package, roles: ["owner", "manager", "cashier"], group: "stock" },
  { label: "Point of Sale", href: "/point-of-sale", icon: MonitorSmartphone, roles: ["owner", "manager"], group: "sales" },
  { label: "Certificates", href: "/certificates", icon: BadgeCheck, roles: ["owner", "manager", "cashier", "technician"], group: "workshop" },
  { label: "Purchases & Expenses", href: "/purchases", icon: Truck, roles: ["owner", "manager", "accountant"], group: "stock" },
  { label: "Sales Journal", href: "/sales-journal", icon: BookText, roles: ["owner", "manager", "accountant"], group: "sales" },
  { label: "Reconciliation", href: "/reconciliation", icon: Scale, roles: ["owner", "manager", "accountant"], group: "finance" },
  { label: "Accounting & Reports", href: "/reports", icon: BarChart3, roles: ["owner", "manager", "accountant"], group: "finance" },
  { label: "Forms & Enquiries", href: "/enquiries", icon: Inbox, roles: ["owner", "manager"], group: "customers" },
  { label: "Messages", href: "/messages", icon: MessageCircle, roles: ["owner", "manager", "cashier"], group: "customers" },
  { label: "Marketing", href: "/marketing", icon: Megaphone, roles: ["owner"], group: "customers" },
  { label: "Team & Settings", href: "/settings", icon: Settings2, roles: ["owner", "manager"], group: "admin" },
  { label: "Activity", href: "/activity", icon: History, roles: ["owner"], group: "admin" },
];

export function navForRole(role: Role): NavItem[] {
  return NAV.filter((item) => item.roles.includes(role));
}

// ── Per-user module access ───────────────────────────────────────────────────
// A user's `modules` override (list of hrefs) narrows OR widens the role default.
// Owners are always full-access; Dashboard is always available to everyone.
export const ALWAYS_ON = ["/dashboard"];

/** The nav sections an owner can toggle per user (everything except Dashboard and
 *  owner-only sections like Activity, which no non-owner can be granted). */
export const TOGGLEABLE_MODULES = NAV.filter((n) => !ALWAYS_ON.includes(n.href) && n.roles.some((r) => r !== "owner")).map((n) => ({ href: n.href, label: n.label }));

export function defaultModulesForRole(role: Role): string[] {
  return NAV.filter((n) => n.roles.includes(role)).map((n) => n.href);
}

/** Effective set of allowed hrefs for a user. */
export function effectiveModules(role: Role, override: string[] | null | undefined): string[] {
  if (role === "owner") return NAV.map((n) => n.href); // owner = full access, always
  const base = override != null ? override : defaultModulesForRole(role); // [] = dashboard only
  return [...new Set([...ALWAYS_ON, ...base])];
}

export function hasModule(role: Role, override: string[] | null | undefined, href: string): boolean {
  if (role === "owner" || ALWAYS_ON.includes(href)) return true;
  return effectiveModules(role, override).includes(href);
}

/** Who may see what customers owe the shop: the Reconciliation role floor, the user's module
 *  access, and a shop that offers it. Gates the printable "who owes" list and every button for it. */
export function canViewReconciliation(role: Role, override: string[] | null | undefined, tenantId: string): boolean {
  return (
    (["owner", "manager", "accountant"] as Role[]).includes(role) &&
    hasModule(role, override, "/reconciliation") &&
    !hiddenModulesFor(tenantId).includes("/reconciliation")
  );
}

export function navForUser(role: Role, override: string[] | null | undefined): NavItem[] {
  const allowed = new Set(effectiveModules(role, override));
  return NAV.filter((item) => allowed.has(item.href));
}

/** The user's nav cut into sidebar sections; empty sections are dropped. */
export function groupNav(items: NavItem[]): { key: NavGroupKey; label: string | null; items: NavItem[] }[] {
  return NAV_GROUPS.map((g) => ({ ...g, items: items.filter((i) => i.group === g.key) })).filter((g) => g.items.length > 0);
}

/** Best-matching nav label for a pathname (for the topbar title). */
export function titleForPath(pathname: string): string {
  const match = NAV.filter((n) => pathname === n.href || pathname.startsWith(`${n.href}/`)).sort(
    (a, b) => b.href.length - a.href.length,
  )[0];
  return match?.label ?? "Carfectionist";
}

/** Shops that are tyre centres, not detailing studios: Garage De L'Est (tyres + Service) and its
 *  TEST Tyre Sandbox (scripts/setup-tyre-sandbox.mjs). The tablet mirrors this list. */
export const TYRE_TENANTS: readonly string[] = [
  "1f060b86-ad63-4dc7-93fb-a1fdfae18b27",
  "44444444-4444-4444-8444-000000000004",
];

/** Detailing-studio modules a tyre centre never uses: WhatsApp messages, marketing campaigns,
 *  coating certificates and the detailing enquiry form. Hidden from its menu and refused by URL. */
export const TYRE_HIDDEN_MODULES: readonly string[] = ["/messages", "/marketing", "/certificates", "/enquiries"];

/** The modules this shop does not offer at all, whatever the user's role. */
export function hiddenModulesFor(tenantId: string): readonly string[] {
  return TYRE_TENANTS.includes(tenantId) ? TYRE_HIDDEN_MODULES : [];
}

/** True for a tyre-centre tenant: its screens drop detailing wording and tools. */
export function isTyreShop(tenantId: string): boolean {
  return TYRE_TENANTS.includes(tenantId);
}

/** WhatsApp runs on ONE number per deployment (the WHATSAPP_* secrets), and that number is
 *  Carfectionist's. The tyre centre asked for no WhatsApp at all, and its customers must never
 *  get a message from another business's number — so no screen offers it and every send path
 *  refuses it. The tablet mirrors this list (core/TenantFeatures.kt). */
export function hasWhatsApp(tenantId: string | null | undefined): boolean {
  return !!tenantId && !isTyreShop(tenantId);
}

/** The tyre centre's own way to WhatsApp a customer: the cashier taps Send in the WhatsApp app
 *  on THEIR device (the tablet's WhatsApp Business, or wa.me on the web), on the shop's own
 *  number. No server ever sends it, so it never touches the deployment's WhatsApp number that
 *  [hasWhatsApp] guards — which is why that gate stays shut for the tyre centre. Unknown tenant
 *  reads as false (the opposite of the tablet's hasWhatsApp), so nothing new shows for anyone
 *  else. The tablet mirrors this (core/data/TenantFeatures.kt). */
export function hasDeviceWhatsAppShare(tenantId: string | null | undefined): boolean {
  return !!tenantId && isTyreShop(tenantId);
}

export const NO_WHATSAPP = "WhatsApp isn't offered for this business.";
