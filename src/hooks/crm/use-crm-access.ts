"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { SYSTEM_ADMIN_ROLE, type CrmAccess, type CrmModule, type PermissionLevel } from "@/lib/crm/permissions";
import { setAccessExpiry } from "@/lib/crm/auth-client";

export const CRM_ACCESS_QUERY_KEY = ["crm", "me"] as const;

/**
 * The signed-in staff member's role and per-module permissions, from
 * GET /api/crm/me. Refreshed every minute, so changes made in People apply
 * without logging out.
 */
export function useCrmAccess() {
  const query = useQuery<CrmAccess | null>({
    queryKey: CRM_ACCESS_QUERY_KEY,
    queryFn: async () => {
      const res = await fetch("/api/crm/me", { credentials: "include", cache: "no-store" });
      // 401 = no session (already retried after a silent refresh). Anything else is a
      // temporary problem: throw so React Query keeps the last known access and retries.
      if (res.status === 401) return null;
      if (!res.ok) throw new Error(`GET /api/crm/me failed (${res.status})`);
      const body = await res.json();
      if (body.success) setAccessExpiry(body.accessExpiresAt);
      return body.success ? (body.access as CrmAccess) : null;
    },
    staleTime: 30_000,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });

  const access = query.data ?? null;
  const level = (module: CrmModule): PermissionLevel => access?.permissions[module] ?? "none";

  return {
    access,
    isLoading: query.isLoading,
    /** True only when the server said there is no session (not on network errors). */
    signedOut: query.isSuccess && query.data === null,
    isSuperAdmin: Boolean(access?.isSuperAdmin),
    /** Can open Lead logs. */
    isSystemAdmin: access?.role === SYSTEM_ADMIN_ROLE,
    level,
    canView: (module: CrmModule) => level(module) !== "none",
    canEdit: (module: CrmModule) => level(module) === "write",
  };
}

export function useInvalidateCrmAccess() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: CRM_ACCESS_QUERY_KEY });
}
