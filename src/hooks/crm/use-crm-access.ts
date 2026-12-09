"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { CrmAccess, CrmModule, PermissionLevel } from "@/lib/crm/permissions";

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
      if (!res.ok) return null;
      const body = await res.json();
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
    isSuperAdmin: Boolean(access?.isSuperAdmin),
    level,
    canView: (module: CrmModule) => level(module) !== "none",
    canEdit: (module: CrmModule) => level(module) === "write",
  };
}

export function useInvalidateCrmAccess() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: CRM_ACCESS_QUERY_KEY });
}
