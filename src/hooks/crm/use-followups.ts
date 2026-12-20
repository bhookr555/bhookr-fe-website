"use client";

import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCrmAccess } from "@/hooks/crm/use-crm-access";
import { FOLLOWUPS_QUERY_KEY, canOpenFollowups, type FollowupsResponse } from "@/lib/crm/followups";
import { PIPELINE_CHANGED_EVENT } from "@/lib/crm/pipeline";

/**
 * Overdue / today / upcoming counts for the signed-in person (sidebar badge and
 * dashboard reminder). Rechecked every 5 minutes and after any status change.
 */
export function useFollowupCounts() {
  const { access } = useCrmAccess();
  const queryClient = useQueryClient();

  useEffect(() => {
    const refresh = () => void queryClient.invalidateQueries({ queryKey: FOLLOWUPS_QUERY_KEY });
    window.addEventListener(PIPELINE_CHANGED_EVENT, refresh);
    return () => window.removeEventListener(PIPELINE_CHANGED_EVENT, refresh);
  }, [queryClient]);

  const { data } = useQuery<FollowupsResponse>({
    queryKey: [...FOLLOWUPS_QUERY_KEY, "summary"],
    queryFn: async () => {
      const res = await fetch("/api/crm/followups?summary=1", { credentials: "include", cache: "no-store" });
      return res.json();
    },
    enabled: Boolean(access && canOpenFollowups(access)),
    staleTime: 30_000,
    refetchInterval: 5 * 60_000,
  });
  return data?.success ? (data.counts ?? null) : null;
}
