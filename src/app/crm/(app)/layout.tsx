"use client";

import { useCallback, useEffect, useState } from "react";
import { CrmSidebar } from "@/components/crm/sidebar";
import { CrmTopbar } from "@/components/crm/topbar";
import { ModuleGuard } from "@/components/crm/module-guard";
import { BlockingLoaderHost } from "@/components/crm/blocking-loader";
import { FollowupDialogHost } from "@/components/crm/followup-dialog";
import { installSilentRefresh } from "@/lib/crm/auth-client";
import { useCrmAccess } from "@/hooks/crm/use-crm-access";

const SIDEBAR_COLLAPSED_KEY = "bhookr_crm_sidebar_collapsed";

/**
 * CRM app shell, exactly one screen tall.
 * - The sidebar never grows past the viewport (its nav scrolls on its own).
 * - Only the main content area on the right scrolls.
 * - The topbar toggle collapses the sidebar on desktop and opens it as a
 *   drawer on mobile.
 *
 * Auth: the middleware only lets this render with a valid access cookie.
 * installSilentRefresh keeps the session alive (refresh before expiry, retry
 * on 401) and runs before any child fetches. Who the user is comes from
 * /api/crm/me, not from browser storage.
 */
export default function CrmAppLayout({ children }: { children: React.ReactNode }) {
  // Installed during the first client render, before children start fetching.
  useState(() => (typeof window !== "undefined" ? installSilentRefresh() : null));

  const { access } = useCrmAccess();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    try {
      setCollapsed(localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "1");
    } catch {
      // ignore
    }
    setMounted(true);
  }, []);

  const toggleSidebar = useCallback(() => {
    if (window.matchMedia("(min-width: 768px)").matches) {
      setCollapsed((prev) => {
        const next = !prev;
        try {
          localStorage.setItem(SIDEBAR_COLLAPSED_KEY, next ? "1" : "0");
        } catch {
          // ignore
        }
        return next;
      });
    } else {
      setMobileOpen((prev) => !prev);
    }
  }, []);

  // Server render and first client render output nothing (keeps hydration consistent).
  if (!mounted) return null;

  const role = access?.role ?? "";

  return (
    <div className="flex h-screen overflow-hidden bg-crm-cream">
      <CrmSidebar role={role} collapsed={collapsed} mobileOpen={mobileOpen} onCloseMobile={() => setMobileOpen(false)} />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <CrmTopbar role={role} sidebarCollapsed={collapsed} mobileOpen={mobileOpen} onToggleSidebar={toggleSidebar} />
        {/* Full width on every screen with the same side padding as the topbar */}
        <main className="crm-scroll min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-4 py-5 sm:px-6 sm:py-6">
          <div className="w-full min-w-0">
            <ModuleGuard>{children}</ModuleGuard>
          </div>
        </main>
      </div>
      {/* Full-screen blurred overlay + centred spinner while a lead status is saving */}
      <BlockingLoaderHost />
      {/* Asks for the day when a lead is marked Followup pending, Hot prospect or Future prospect */}
      <FollowupDialogHost />
    </div>
  );
}
