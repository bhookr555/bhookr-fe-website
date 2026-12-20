"use client";

import { FollowupReminder } from "@/components/crm/followup-reminder";
import { MasterPipeline } from "@/components/crm/master-pipeline";

export default function CrmSalesDashboardPage() {
  return (
    <>
      <FollowupReminder />
      <MasterPipeline />
    </>
  );
}
