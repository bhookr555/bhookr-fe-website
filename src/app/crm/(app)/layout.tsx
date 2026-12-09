"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CrmSidebar } from "@/components/crm/sidebar";
import { CrmTopbar } from "@/components/crm/topbar";
import { ModuleGuard } from "@/components/crm/module-guard";
import { getCurrentRole, type CrmRole } from "@/lib/crm/auth";

const SIDEBAR_COLLAPSED_KEY = "bhookr_crm_sidebar_collapsed";

/**
 * CRM app shell — exactly one screen tall.
 * - The sidebar never grows past the viewport (its nav scrolls on its own).
 * - Only the main content area on the right scrolls.
 * - The topbar toggle collapses the sidebar on desktop and opens it as a
 *   drawer on mobile.
 *
 * Role and the collapsed setting live in the browser (cookie / localStorage), so
 * they are read after mount. The server and the first client render both output
 * nothing, which keeps hydration consistent; the shell appears right after.
 */
export default function CrmAppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();

  // undefined = not read yet (server render and first client render)
  const [role, setRole] = useState<CrmRole | null | undefined>(undefined);
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    const currentRole = getCurrentRole();
    try {
      setCollapsed(localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "1");
    } catch {
      // ignore
    }
    setRole(currentRole);
    if (!currentRole) router.replace("/crm");
  }, [router]);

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

  if (!role) return null;

  return (
    <div className="flex h-screen overflow-hidden bg-crm-cream">
      <CrmSidebar
        role={role}
        collapsed={collapsed}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
      />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <CrmTopbar
          role={role}
          sidebarCollapsed={collapsed}
          mobileOpen={mobileOpen}
          onToggleSidebar={toggleSidebar}
        />
        {/* Full width on every screen with the same side padding as the topbar */}
        <main className="crm-scroll min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-4 py-5 sm:px-6 sm:py-6">
          <div className="w-full min-w-0">
            <ModuleGuard>{children}</ModuleGuard>
          </div>
        </main>
      </div>
    </div>
  );
}
