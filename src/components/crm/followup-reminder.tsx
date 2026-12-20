"use client";

import Link from "next/link";
import { ArrowRight, BellRing } from "lucide-react";
import { useFollowupCounts } from "@/hooks/crm/use-followups";

/** "You have 3 followups today, 1 overdue" strip. Hidden when there is nothing due. */
export function FollowupReminder() {
  const counts = useFollowupCounts();
  if (!counts || counts.today + counts.overdue === 0) return null;
  const parts = [
    counts.today > 0 && `${counts.today} followup${counts.today === 1 ? "" : "s"} today`,
    counts.overdue > 0 && `${counts.overdue} overdue`,
  ].filter(Boolean);
  return (
    <Link
      href={counts.today > 0 ? "/crm/followups" : "/crm/followups?view=overdue"}
      className="mb-4 flex items-center gap-3 rounded-crm border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-900 transition-colors hover:bg-amber-100"
    >
      <BellRing className="h-4 w-4 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1">{parts.join(" · ")}</span>
      <span className="inline-flex items-center gap-1 text-xs">
        View <ArrowRight className="h-3.5 w-3.5" aria-hidden />
      </span>
    </Link>
  );
}
