"use client";

import { useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ShieldOff } from "lucide-react";
import { useCrmAccess } from "@/hooks/crm/use-crm-access";
import { CRM_MODULES, moduleForPath } from "@/lib/crm/permissions";
import { canOpenFollowups } from "@/lib/crm/followups";
import { ListPageSkeleton } from "@/components/crm/skeletons";
import { logoutCrm } from "@/lib/crm/auth";

/**
 * Shows a CRM page only if the signed-in staff member may open its module
 * (permissions from People / crm_roles). Opening a page without access sends
 * them to the first module they do have. The APIs check the same rules.
 */
export function ModuleGuard({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { access, isLoading, signedOut, isSuperAdmin, isSystemAdmin, canView } = useCrmAccess();

  const pageModule = moduleForPath(pathname);
  const allowed =
    !!access &&
    (pageModule === null
      ? true
      : pageModule === "people"
        ? isSuperAdmin
        : pageModule === "lead_logs"
          ? isSystemAdmin
          : pageModule === "followups"
            ? canOpenFollowups(access)
            : canView(pageModule));
  const firstAllowed = access ? CRM_MODULES.find((m) => canView(m.id)) : undefined;

  useEffect(() => {
    if (isLoading) return;
    if (signedOut) {
      // No CRM access any more (deactivated / removed / session ended).
      void logoutCrm().finally(() => router.replace("/crm"));
      return;
    }
    if (!access) return;
    if (!allowed && firstAllowed && firstAllowed.href !== pathname) router.replace(firstAllowed.href);
  }, [isLoading, signedOut, access, allowed, firstAllowed, pathname, router]);

  if (isLoading || !access) return <ListPageSkeleton rows={8} />;
  if (allowed) return <>{children}</>;
  if (firstAllowed) return <ListPageSkeleton rows={8} />; // redirecting

  return (
    <div className="flex min-h-[320px] flex-col items-center justify-center rounded-crm border border-crm-line bg-crm-surface p-8 text-center">
      <span className="flex h-12 w-12 items-center justify-center rounded-crm bg-crm-cream-deep text-crm-ink-soft">
        <ShieldOff className="h-5 w-5" aria-hidden />
      </span>
      <p className="crm-display mt-4 text-lg text-crm-ink">No modules assigned yet</p>
      <p className="mt-1 max-w-sm text-sm text-crm-muted">
        Your account ({access.roleLabel}) doesn&apos;t have access to any CRM module. Ask the super admin to give your
        role access in People.
      </p>
      <Link href="/crm" className="mt-5 text-xs font-semibold text-crm-red hover:underline">
        Back to login
      </Link>
    </div>
  );
}
