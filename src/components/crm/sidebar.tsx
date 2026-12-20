"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard,
  Users,
  Utensils,
  Package,
  ShoppingBag,
  Map,
  MessageCircle,
  Receipt,
  Boxes,
  LineChart,
  Settings,
  Eye,
  FileText,
  RotateCw,
  Link2,
  IndianRupee,
  Megaphone,
  UserCog,
  CalendarClock,
  History as HistoryIcon,
  Plus,
  X,
} from "lucide-react";
import type { CrmRole } from "@/lib/crm/auth";
import { BrandMark } from "@/components/crm/brand-mark";
import type { CrmModule, RestrictedPage } from "@/lib/crm/permissions";
import { useCrmAccess } from "@/hooks/crm/use-crm-access";
import { useRefreshDashboard } from "@/hooks/crm/use-dashboard-data";
import { useFollowupCounts } from "@/hooks/crm/use-followups";
import { canOpenFollowups } from "@/lib/crm/followups";
import { AddLeadModal } from "@/components/crm/add-lead-modal";
import { LEAD_ADDED_EVENT } from "@/lib/crm/manual-lead";

interface NavItem {
  /** "people" = super admin only; "lead_logs" = system admin only; "followups" = anyone who works with leads. */
  moduleId: CrmModule | RestrictedPage;
  label: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  built: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { moduleId: "dashboard", label: "Sales Dashboard", href: "/crm/dashboard", icon: LayoutDashboard, built: true },
  { moduleId: "followups", label: "Followup Reminders", href: "/crm/followups", icon: CalendarClock, built: true },
  { moduleId: "meta", label: "Meta Leads", href: "/crm/meta-leads", icon: Megaphone, built: true },
  { moduleId: "utm", label: "UTM Sources", href: "/crm/utm", icon: Link2, built: true },
  { moduleId: "pricing", label: "Prices", href: "/crm/pricing", icon: IndianRupee, built: true },
  { moduleId: "people", label: "People", href: "/crm/people", icon: UserCog, built: true },
  { moduleId: "lead_logs", label: "Lead logs", href: "/crm/lead-logs", icon: HistoryIcon, built: true },
];

interface CrmSidebarProps {
  /** Kept for callers; visibility comes from the database permissions (useCrmAccess). */
  role?: CrmRole;
  /** Desktop: icon-only rail when true */
  collapsed?: boolean;
  /** Mobile: drawer visibility */
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
}

export function CrmSidebar({
  collapsed = false,
  mobileOpen = false,
  onCloseMobile,
}: CrmSidebarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { access, isSuperAdmin, isSystemAdmin, level, canEdit } = useCrmAccess();
  const refreshDashboard = useRefreshDashboard();
  const followupCounts = useFollowupCounts();
  const followupsDue = followupCounts ? followupCounts.today + followupCounts.overdue : 0;
  const [addLeadOpen, setAddLeadOpen] = useState(false);
  const closeAddLead = useCallback(() => setAddLeadOpen(false), []);
  const canAddLead = Boolean(access) && canEdit("dashboard");

  // After adding a lead: reload dashboard data and show the new lead on the Sales Dashboard.
  const handleLeadAdded = useCallback(
    (leadCode: string | null) => {
      if (pathname === "/crm/dashboard") {
        window.dispatchEvent(new CustomEvent(LEAD_ADDED_EVENT, { detail: { leadCode } }));
        return;
      }
      refreshDashboard.mutate(undefined);
      router.push(leadCode ? `/crm/dashboard?q=${encodeURIComponent(leadCode)}` : "/crm/dashboard");
    },
    [pathname, refreshDashboard, router]
  );

  // Esc closes the mobile drawer
  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseMobile?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mobileOpen, onCloseMobile]);

  // Until permissions load, show nothing rather than links the person may not be allowed to open.
  const visibleItems = !access
    ? []
    : NAV_ITEMS.filter((item) =>
        item.moduleId === "people"
          ? isSuperAdmin
          : item.moduleId === "lead_logs"
            ? isSystemAdmin
            : item.moduleId === "followups"
              ? canOpenFollowups(access)
              : level(item.moduleId) !== "none"
      );

  // On mobile the drawer always shows full labels.
  const rail = collapsed && !mobileOpen;

  return (
    <>
      {/* Mobile backdrop */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-crm-scrim/40 backdrop-blur-[1px] md:hidden"
          onClick={onCloseMobile}
          aria-hidden
        />
      )}

      <aside
        id="crm-sidebar"
        className={`fixed inset-y-0 left-0 z-50 flex h-screen shrink-0 flex-col overflow-hidden bg-crm-panel text-crm-panel-text transition-[width,transform] duration-200 ease-out md:static md:z-auto md:translate-x-0 ${
          mobileOpen ? "translate-x-0" : "-translate-x-full"
        } ${rail ? "w-64 md:w-[72px]" : "w-64"}`}
        aria-label="CRM navigation"
      >
        <div className={`flex h-16 shrink-0 items-center gap-3 border-b border-white/10 ${rail ? "md:justify-center md:px-0" : ""} px-5`}>
          <BrandMark size={32} />
          <div className={`leading-tight ${rail ? "md:hidden" : ""}`}>
            <p className="crm-display text-lg text-white">Bhookr</p>
            <p className="text-[10px] font-medium uppercase tracking-[0.18em] text-crm-panel-text/50">
              Sales CRM
            </p>
          </div>
          <button
            type="button"
            onClick={onCloseMobile}
            className="ml-auto inline-flex h-8 w-8 items-center justify-center rounded-crm text-crm-panel-text/70 hover:bg-white/10 hover:text-white md:hidden"
            aria-label="Close menu"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>

        <nav className="crm-scroll min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-3 py-5">
          {canAddLead && (
            <button
              type="button"
              onClick={() => {
                setAddLeadOpen(true);
                onCloseMobile?.();
              }}
              title={rail ? "Add lead" : undefined}
              className={`mb-5 flex h-10 w-full items-center justify-center gap-2 rounded-crm bg-crm-red text-sm font-semibold text-white transition-colors hover:bg-crm-red-hover ${
                rail ? "md:px-0" : ""
              }`}
            >
              <Plus className="h-[18px] w-[18px] shrink-0" aria-hidden />
              <span className={rail ? "md:sr-only" : ""}>Add lead</span>
            </button>
          )}
          <p className={`px-3 pb-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-crm-panel-text/40 ${rail ? "md:hidden" : ""}`}>
            Workspace
          </p>
          <ul className="space-y-1">
            {visibleItems.map((item) => {
              const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
              const isReadOnly =
                item.moduleId !== "people" && item.moduleId !== "lead_logs" && item.moduleId !== "followups" && level(item.moduleId) === "read";
              const Icon = item.icon;

              const baseClasses = `group relative flex items-center gap-2 rounded-crm py-2.5 text-sm font-medium transition-colors ${
                rail ? "justify-between px-3 md:justify-center md:px-0" : "justify-between px-3"
              }`;

              const content = (
                <>
                  <span className="flex items-center gap-3">
                    <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden />
                    <span className={rail ? "md:sr-only" : ""}>{item.label}</span>
                  </span>
                  {item.moduleId === "followups" && followupsDue > 0 && (
                    <span
                      className={`ml-auto inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-crm-red px-1.5 text-[10px] font-bold tabular-nums text-white ${
                        rail ? "md:absolute md:right-1 md:top-1 md:h-4 md:min-w-4 md:px-1 md:text-[9px]" : ""
                      }`}
                      aria-label={`${followupsDue} due today or overdue`}
                    >
                      {followupsDue > 99 ? "99+" : followupsDue}
                    </span>
                  )}
                  <span className={`flex items-center gap-1.5 ${rail ? "md:hidden" : ""}`}>
                    {isReadOnly && item.built && (
                      <Eye className="h-3.5 w-3.5 text-crm-panel-text/60" aria-label="Read-only" />
                    )}
                    {!item.built && (
                      <span className="rounded-crm bg-white/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-crm-panel-text/60">
                        Soon
                      </span>
                    )}
                  </span>
                </>
              );

              const tooltip = rail ? item.label : isReadOnly ? "Read-only access" : undefined;

              if (!item.built) {
                return (
                  <li key={item.href}>
                    <div
                      className={`${baseClasses} cursor-not-allowed text-crm-panel-text/35`}
                      aria-disabled="true"
                      title={rail ? `${item.label} (coming soon)` : "Coming soon"}
                    >
                      {content}
                    </div>
                  </li>
                );
              }

              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={`${baseClasses} ${
                      active
                        ? "bg-white/10 text-white before:absolute before:inset-y-2 before:left-0 before:w-[3px] before:rounded-full before:bg-crm-red"
                        : "text-crm-panel-text/70 hover:bg-white/5 hover:text-white"
                    }`}
                    title={tooltip}
                    onClick={onCloseMobile}
                  >
                    {content}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className={`shrink-0 border-t border-white/10 px-5 py-4 text-[11px] text-crm-panel-text/40 ${rail ? "md:px-0 md:text-center" : ""}`}>
          <span className={rail ? "md:hidden" : ""}>Bhookr CRM · v0.1</span>
          <span className={`hidden ${rail ? "md:inline" : ""}`}>v0.1</span>
        </div>
      </aside>

      {canAddLead && (
        <AddLeadModal
          open={addLeadOpen}
          role={access?.role ?? null}
          onClose={closeAddLead}
          onCreated={handleLeadAdded}
        />
      )}
    </>
  );
}
