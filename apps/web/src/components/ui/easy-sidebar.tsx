"use client";

// Easy UI's `sidebar` (easyui.site, MIT) — an animated, collapsible menu with a gliding
// active pill, a hover pill that follows the pointer, icon-only tooltips and a phone drawer.
//
// Ported onto this repo's theme tokens instead of the hard-coded neutrals, so it flips with dark
// mode, and rows are real links (the original's rows are buttons). The shadcn sidebar in
// `ui/sidebar.tsx` is a different component; nothing here touches it.

import * as React from "react";
import Link from "next/link";
import { AnimatePresence, motion, type PanInfo } from "framer-motion";
import { ChevronDown, ChevronRight, PanelLeft } from "lucide-react";
import { cn } from "@/lib/utils";

function useControllableState<T>(
  value: T | undefined,
  defaultValue: T,
  onChange?: (value: T) => void,
): [T, (next: T) => void] {
  const [internal, setInternal] = React.useState<T>(defaultValue);
  const controlled = value !== undefined;
  const current = controlled ? (value as T) : internal;

  const onChangeRef = React.useRef(onChange);
  React.useEffect(() => {
    onChangeRef.current = onChange;
  });

  const set = React.useCallback(
    (next: T) => {
      if (!controlled) setInternal(next);
      onChangeRef.current?.(next);
    },
    [controlled],
  );

  return [current, set];
}

const spring = { type: "spring", stiffness: 420, damping: 36, mass: 0.8 } as const;
const EXPANDED = 256;
const COLLAPSED = 56;

export type SidebarChild = {
  id: string;
  label: string;
  href: string;
  active?: boolean;
  trailing?: React.ReactNode;
};

export type SidebarItem = {
  id: string;
  label: string;
  /** A row that navigates. Leave it off for a row that only opens its `children`. */
  href?: string;
  icon?: React.ReactNode;
  active?: boolean;
  /** Counts, key hints, status text — shown only while the menu is expanded. */
  trailing?: React.ReactNode;
  children?: SidebarChild[];
  defaultOpen?: boolean;
};

export type SidebarSection = {
  id: string;
  title?: string;
  items: SidebarItem[];
  /** The title becomes a button that folds the group (it never folds while it holds the open page). */
  foldable?: boolean;
  defaultFolded?: boolean;
  /** Sits at the bottom of the menu, under the scrolling groups. */
  pinned?: boolean;
};

export type SidebarTone = "classic" | "tyre";

// Full class names only — Tailwind reads these as literals.
const TONES: Record<
  SidebarTone,
  {
    shell: string;
    weight: string;
    idle: string;
    active: string;
    pill: string;
    hoverPill: string;
    title: string;
    titleHover: string;
    muted: string;
    faint: string;
    divider: string;
    border: string;
    ring: string;
    dot: string;
    childIdle: string;
    childActive: string;
    tip: string;
    kbd: string;
    action: string;
  }
> = {
  classic: {
    shell: "border-line bg-linear-to-b from-card to-sub",
    weight: "font-semibold",
    idle: "text-body",
    active: "text-link",
    pill: "bg-brand/10",
    hoverPill: "bg-shade/4",
    title: "text-[12px] font-extrabold uppercase tracking-[0.08em] text-ink",
    titleHover: "hover:text-link",
    muted: "text-muted",
    faint: "text-faint",
    divider: "bg-line",
    border: "border-line",
    ring: "focus-visible:ring-brand/50",
    dot: "bg-link",
    childIdle: "text-muted hover:text-ink",
    childActive: "text-ink",
    tip: "bg-ink text-card",
    kbd: "border-line text-faint",
    action: "text-muted hover:bg-shade/4 hover:text-ink",
  },
  tyre: {
    shell: "border-tc-sidebar-border bg-tc-sidebar",
    weight: "font-medium",
    idle: "text-tc-body",
    active: "text-tc-ink",
    pill: "bg-tc-sidebar-active",
    hoverPill: "bg-tc-sidebar-active/60",
    title: "text-[12px] font-semibold text-tc-faint",
    titleHover: "hover:text-tc-ink",
    muted: "text-tc-muted",
    faint: "text-tc-faint",
    divider: "bg-tc-sidebar-border",
    border: "border-tc-sidebar-border",
    ring: "focus-visible:ring-tc-ink/30",
    dot: "bg-tc-ink",
    childIdle: "text-tc-muted hover:text-tc-ink",
    childActive: "text-tc-ink",
    tip: "bg-tc-ink text-tc-sidebar",
    kbd: "border-tc-sidebar-border text-tc-faint",
    action: "text-tc-muted hover:bg-tc-sidebar-active/60 hover:text-tc-ink",
  },
};

const SidebarContext = React.createContext({ collapsed: false, drawer: false, close: () => {} });
/** Use inside `header` / `footer` to adapt to the icon-only state and the phone drawer. */
export const useSidebar = () => React.useContext(SidebarContext);

export interface SidebarProps {
  sections: SidebarSection[];
  tone?: SidebarTone;
  header?: React.ReactNode;
  footer?: React.ReactNode;
  collapsed?: boolean;
  defaultCollapsed?: boolean;
  onCollapsedChange?: (collapsed: boolean) => void;
  mobileOpen?: boolean;
  onMobileOpenChange?: (open: boolean) => void;
  /** Drawer only: takes over plain link taps so the caller can close the drawer first (and pop
   *  its history entry) before the page changes. Without it a tap just closes the drawer. */
  onNavigate?: (href: string) => void;
  /** Remember which foldable sections are folded under this localStorage key. */
  foldStorageKey?: string;
  /** Stacking for the phone drawer (default `z-50`). */
  drawerClassName?: string;
  className?: string;
  "data-tour"?: string;
}

export function Sidebar({
  sections,
  tone = "classic",
  header,
  footer,
  collapsed: collapsedProp,
  defaultCollapsed = false,
  onCollapsedChange,
  mobileOpen: mobileProp,
  onMobileOpenChange,
  onNavigate,
  foldStorageKey,
  drawerClassName,
  className,
  "data-tour": dataTour,
}: SidebarProps) {
  const t = TONES[tone];
  const [collapsed, setCollapsed] = useControllableState(collapsedProp, defaultCollapsed, onCollapsedChange);
  const [mobileOpen, setMobileOpen] = useControllableState(mobileProp, false, onMobileOpenChange);

  const [folded, setFolded] = React.useState<string[]>(() =>
    sections.filter((s) => s.foldable && s.defaultFolded).map((s) => s.id),
  );
  React.useEffect(() => {
    if (!foldStorageKey) return;
    try {
      const saved = JSON.parse(localStorage.getItem(foldStorageKey) ?? "null");
      // eslint-disable-next-line react-hooks/set-state-in-effect -- one read of browser storage after hydration
      if (Array.isArray(saved)) setFolded(saved.filter((k): k is string => typeof k === "string"));
    } catch {
      /* storage blocked — folds just aren't remembered */
    }
  }, [foldStorageKey]);
  const toggleFold = React.useCallback(
    (id: string) => {
      setFolded((prev) => {
        const next = prev.includes(id) ? prev.filter((k) => k !== id) : [...prev, id];
        if (foldStorageKey) {
          try {
            localStorage.setItem(foldStorageKey, JSON.stringify(next));
          } catch {
            /* not remembered — fine */
          }
        }
        return next;
      });
    },
    [foldStorageKey],
  );

  // ⌘B / Ctrl+B
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "b") {
        e.preventDefault();
        if (window.matchMedia("(min-width: 768px)").matches) setCollapsed(!collapsed);
        else setMobileOpen(!mobileOpen);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [collapsed, mobileOpen, setCollapsed, setMobileOpen]);

  // drawer: Esc to close + scroll lock
  React.useEffect(() => {
    if (!mobileOpen || window.matchMedia("(min-width: 768px)").matches) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMobileOpen(false);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [mobileOpen, setMobileOpen]);

  const closeDrawer = React.useCallback(() => setMobileOpen(false), [setMobileOpen]);
  const onLinkClick = React.useCallback(
    (e: React.MouseEvent, href: string) => {
      if (!onNavigate) {
        closeDrawer();
        return;
      }
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      onNavigate(href);
    },
    [onNavigate, closeDrawer],
  );

  return (
    <>
      <motion.aside
        initial={false}
        animate={{ width: collapsed ? COLLAPSED : EXPANDED }}
        transition={spring}
        data-tour={dataTour}
        className={cn("hidden h-full shrink-0 overflow-hidden border-r md:block", t.shell, className)}
      >
        <Panel
          sections={sections}
          tone={tone}
          header={header}
          footer={footer}
          collapsed={collapsed}
          drawer={false}
          close={closeDrawer}
          onToggle={() => setCollapsed(!collapsed)}
          onLinkClick={() => {}}
          folded={folded}
          onToggleFold={toggleFold}
        />
      </motion.aside>

      <AnimatePresence>
        {mobileOpen && (
          <div key="drawer" className={cn("fixed inset-0 md:hidden", drawerClassName ?? "z-50")}>
            <motion.div
              aria-hidden
              className="absolute inset-0 bg-black/45 backdrop-blur-[1px]"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={closeDrawer}
            />
            <motion.aside
              role="dialog"
              aria-modal="true"
              aria-label="Menu"
              className={cn(
                "absolute inset-y-0 left-0 w-[300px] max-w-[86%] overflow-hidden border-r shadow-[0_20px_60px_-10px_rgba(15,23,32,0.5)]",
                t.shell,
              )}
              style={{ paddingTop: "env(safe-area-inset-top)", paddingBottom: "env(safe-area-inset-bottom)" }}
              initial={{ x: "-100%" }}
              animate={{ x: 0 }}
              exit={{ x: "-100%" }}
              transition={spring}
              drag="x"
              dragConstraints={{ left: 0, right: 0 }}
              dragElastic={{ left: 0.5, right: 0 }}
              dragMomentum={false}
              onDragEnd={(_, info: PanInfo) => {
                if (info.offset.x < -80 || info.velocity.x < -400) closeDrawer();
              }}
            >
              <Panel
                sections={sections}
                tone={tone}
                header={header}
                footer={footer}
                collapsed={false}
                drawer
                close={closeDrawer}
                onLinkClick={onLinkClick}
                folded={folded}
                onToggleFold={toggleFold}
              />
            </motion.aside>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}

/** Put anywhere (e.g. your top bar). Wire `onClick` to open the drawer or fold the menu. */
export function SidebarTrigger({ className, ...props }: React.ComponentProps<"button">) {
  return (
    <button type="button" aria-label="Toggle navigation" className={cn("grid place-items-center", className)} {...props}>
      <PanelLeft className="size-[18px]" />
    </button>
  );
}

/* ───────────────────────── internals ───────────────────────── */

type PanelProps = {
  sections: SidebarSection[];
  tone: SidebarTone;
  header?: React.ReactNode;
  footer?: React.ReactNode;
  collapsed: boolean;
  drawer: boolean;
  close: () => void;
  onToggle?: () => void;
  onLinkClick: (e: React.MouseEvent, href: string) => void;
  folded: string[];
  onToggleFold: (id: string) => void;
};

function Panel({
  sections,
  tone,
  header,
  footer,
  collapsed,
  drawer,
  close,
  onToggle,
  onLinkClick,
  folded,
  onToggleFold,
}: PanelProps) {
  const t = TONES[tone];
  const uid = React.useId();
  const [hoverBox, setHoverBox] = React.useState<{ y: number; h: number; collapsed: boolean } | null>(null);
  const [hovering, setHovering] = React.useState(false);
  const [tip, setTip] = React.useState<{ label: string; x: number; y: number } | null>(null);
  const [open, setOpen] = React.useState<Set<string>>(
    () =>
      new Set(
        sections
          .flatMap((s) => s.items)
          .filter((i) => i.children?.length && (i.defaultOpen || i.active || i.children.some((c) => c.active)))
          .map((i) => i.id),
      ),
  );

  const clearHover = () => {
    setHovering(false);
    setTip(null);
  };
  const enter = (e: React.MouseEvent<HTMLElement> | React.FocusEvent<HTMLElement>, label: string) => {
    const el = e.currentTarget;
    setHoverBox({ y: el.offsetTop, h: el.offsetHeight, collapsed });
    setHovering(true);
    if (collapsed) {
      const r = el.getBoundingClientRect();
      setTip({ label, x: r.right + 10, y: r.top + r.height / 2 });
    } else setTip(null);
  };

  const rowCls = (highlighted: boolean) =>
    cn(
      "group relative flex w-full items-center gap-3 rounded-lg px-2.5 outline-none transition-colors focus-visible:ring-2",
      drawer ? "h-11 text-[15px]" : "h-9 text-[14px]",
      t.weight,
      t.ring,
      highlighted ? t.active : t.idle,
    );

  const renderItem = (item: SidebarItem) => {
    const hasChildren = !!item.children?.length;
    const isOpen = hasChildren && open.has(item.id) && !collapsed;
    const highlighted = !!item.active || !!item.children?.some((c) => c.active);

    const content = (
      <>
        {item.active && (
          <motion.span
            layoutId={`${uid}-active`}
            transition={spring}
            className={cn("absolute inset-0 rounded-lg", t.pill)}
          />
        )}
        <span className="relative grid size-5 shrink-0 place-items-center [&>svg]:size-[18px]">{item.icon}</span>
        <motion.span
          initial={false}
          animate={{ opacity: collapsed ? 0 : 1 }}
          transition={{ duration: 0.15 }}
          className="relative flex-1 truncate whitespace-nowrap text-left"
        >
          {item.label}
        </motion.span>
        {!collapsed && item.trailing != null && (
          <span className="relative flex shrink-0 items-center">{item.trailing}</span>
        )}
        {!collapsed && hasChildren && (
          <ChevronRight
            className={cn("relative size-3.5 shrink-0 transition-transform duration-200", t.faint, isOpen && "rotate-90")}
          />
        )}
      </>
    );

    const toggleOpen = () => {
      if (collapsed) {
        onToggle?.();
        setOpen((p) => new Set(p).add(item.id));
        return;
      }
      setOpen((p) => {
        const n = new Set(p);
        if (n.has(item.id)) n.delete(item.id);
        else n.add(item.id);
        return n;
      });
    };

    return (
      <div key={item.id}>
        {hasChildren ? (
          <button
            type="button"
            onClick={toggleOpen}
            onMouseEnter={(e) => enter(e, item.label)}
            onFocus={(e) => enter(e, item.label)}
            aria-label={collapsed ? item.label : undefined}
            aria-expanded={isOpen}
            className={rowCls(highlighted)}
          >
            {content}
          </button>
        ) : item.href ? (
          <Link
            href={item.href}
            onClick={(e) => onLinkClick(e, item.href!)}
            onMouseEnter={(e) => enter(e, item.label)}
            onFocus={(e) => enter(e, item.label)}
            aria-label={collapsed ? item.label : undefined}
            aria-current={item.active ? "page" : undefined}
            className={rowCls(highlighted)}
          >
            {content}
          </Link>
        ) : (
          <div
            onMouseEnter={(e) => enter(e, item.label)}
            aria-label={collapsed ? item.label : undefined}
            className={cn(rowCls(false), "cursor-default")}
          >
            {content}
          </div>
        )}

        <AnimatePresence initial={false}>
          {isOpen && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.22, ease: [0.32, 0.72, 0, 1] }}
              className="overflow-hidden"
            >
              <div className={cn("ml-[19px] mt-0.5 space-y-0.5 border-l py-0.5 pl-3", t.border)}>
                {item.children!.map((c) => (
                  <Link
                    key={c.id}
                    href={c.href}
                    onClick={(e) => onLinkClick(e, c.href)}
                    onMouseEnter={clearHover}
                    aria-current={c.active ? "page" : undefined}
                    className={cn(
                      "relative flex w-full items-center gap-2 rounded-md px-2 text-[13px] outline-none transition-colors focus-visible:ring-2",
                      drawer ? "h-10" : "h-8",
                      t.ring,
                      c.active ? t.childActive : t.childIdle,
                    )}
                  >
                    {c.active && (
                      <motion.span
                        layoutId={`${uid}-dot`}
                        transition={spring}
                        className={cn("absolute -left-[15.5px] top-1/2 size-1.5 -translate-y-1/2 rounded-full", t.dot)}
                      />
                    )}
                    <span className="flex-1 truncate text-left">{c.label}</span>
                    {c.trailing}
                  </Link>
                ))}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    );
  };

  return (
    <SidebarContext.Provider value={{ collapsed, drawer, close }}>
      <div className="flex h-full flex-col">
        {header && <div className="shrink-0 px-2 pb-1 pt-3">{header}</div>}

        <nav
          aria-label="Main"
          onMouseLeave={clearHover}
          className={cn(
            "relative flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto overflow-x-hidden p-2",
            collapsed ? "[scrollbar-width:none] [&::-webkit-scrollbar]:hidden" : "hover-scroll",
          )}
        >
          {hoverBox && (
            <motion.span
              aria-hidden
              initial={false}
              animate={{ y: hoverBox.y, height: hoverBox.h, opacity: hovering && hoverBox.collapsed === collapsed ? 1 : 0 }}
              transition={{ y: spring, height: spring, opacity: { duration: 0.15 } }}
              className={cn("pointer-events-none absolute inset-x-2 top-0 rounded-lg", t.hoverPill)}
            />
          )}

          {sections.map((section) => {
            const holdsActive = section.items.some((i) => i.active || i.children?.some((c) => c.active));
            const expanded = !section.foldable || collapsed || holdsActive || !folded.includes(section.id);
            return (
              <div key={section.id} className={cn("space-y-0.5", section.pinned && "mt-auto")}>
                {section.title &&
                  (collapsed ? (
                    <div className={cn("mx-2.5 my-2 h-px", t.divider)} />
                  ) : section.foldable ? (
                    <button
                      type="button"
                      onClick={() => onToggleFold(section.id)}
                      onMouseEnter={clearHover}
                      aria-expanded={expanded}
                      className={cn(
                        "relative mt-1.5 flex w-full items-center gap-1 rounded-md px-2.5 outline-none transition-colors",
                        drawer ? "h-9" : "h-7",
                        t.title,
                        t.titleHover,
                      )}
                    >
                      <span className="flex-1 truncate text-left">{section.title}</span>
                      <ChevronDown
                        size={15}
                        strokeWidth={2.6}
                        className={cn("shrink-0 transition-transform", t.muted, !expanded && "-rotate-90")}
                      />
                    </button>
                  ) : (
                    <p className={cn("truncate px-2.5 pb-1 pt-3", t.title)}>{section.title}</p>
                  ))}
                {expanded && section.items.map(renderItem)}
              </div>
            );
          })}
        </nav>

        {(footer || onToggle) && (
          <div className={cn("shrink-0 space-y-1 border-t p-2", t.border)}>
            {footer}
            {onToggle && (
              <button
                type="button"
                onClick={onToggle}
                onMouseEnter={(e) => {
                  if (!collapsed) return;
                  const r = e.currentTarget.getBoundingClientRect();
                  setTip({ label: "Expand", x: r.right + 10, y: r.top + r.height / 2 });
                }}
                onMouseLeave={() => setTip(null)}
                aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
                className={cn(
                  "flex h-9 w-full items-center gap-3 rounded-lg px-2.5 text-sm outline-none transition-colors focus-visible:ring-2",
                  t.action,
                  t.ring,
                )}
              >
                <span className="grid size-5 shrink-0 place-items-center">
                  <PanelLeft className="size-[18px]" />
                </span>
                <motion.span
                  initial={false}
                  animate={{ opacity: collapsed ? 0 : 1 }}
                  transition={{ duration: 0.15 }}
                  className="flex-1 whitespace-nowrap text-left"
                >
                  Collapse
                </motion.span>
                {!collapsed && <kbd className={cn("rounded border px-1 font-sans text-[10px]", t.kbd)}>Ctrl B</kbd>}
              </button>
            )}
          </div>
        )}
      </div>

      <AnimatePresence>
        {collapsed && tip && (
          <div key="tip" className="pointer-events-none fixed z-[60] -translate-y-1/2" style={{ left: tip.x, top: tip.y }}>
            <motion.div
              initial={{ opacity: 0, x: -4 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.12 }}
              className={cn("whitespace-nowrap rounded-md px-2 py-1 text-xs font-medium shadow-lg", t.tip)}
            >
              {tip.label}
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </SidebarContext.Provider>
  );
}
