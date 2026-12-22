import { requireCrmModule } from "@/lib/crm/access-server";
import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/server";
import { META_LEAD_STATUS_VALUES } from "@/lib/crm/meta-leads";
import { writePipelineStatus } from "@/lib/crm/pipeline-server";
import { recordLeadAudit, type LeadAuditChange } from "@/lib/crm/lead-audit";
import { getStatusMeta, type PipelineStatus } from "@/lib/crm/pipeline";
import { needsReminder } from "@/lib/crm/followups";
import { closeFollowupsForLead, parseFollowup, saveFollowup, type FollowupLead } from "@/lib/crm/followups-server";

export const dynamic = "force-dynamic";

/**
 * PATCH /api/crm/meta-leads/:id   { crmStatus?, crmNotes?, followup? }
 * The sales team's status and notes for one Meta lead. Needs "View & update" on Meta Leads.
 */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const access = await requireCrmModule(req, "meta", "write");
  if (access instanceof NextResponse) return access;
  const auth = { authorized: true, role: access.role, email: access.email };

  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    return NextResponse.json({ success: false, error: "Invalid id" }, { status: 400 });
  }

  let body: { crmStatus?: unknown; crmNotes?: unknown; followup?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ success: false, error: "Invalid JSON" }, { status: 400 });
  }

  const update: Record<string, unknown> = {};
  if (body.crmStatus !== undefined) {
    if (typeof body.crmStatus !== "string" || !META_LEAD_STATUS_VALUES.includes(body.crmStatus)) {
      return NextResponse.json({ success: false, error: "Unknown status" }, { status: 400 });
    }
    update.crm_status = body.crmStatus;
  }
  if (body.crmNotes !== undefined) {
    if (body.crmNotes !== null && typeof body.crmNotes !== "string") {
      return NextResponse.json({ success: false, error: "Notes must be text" }, { status: 400 });
    }
    update.crm_notes = body.crmNotes ? String(body.crmNotes).slice(0, 4000) : null;
  }
  if (Object.keys(update).length === 0) {
    return NextResponse.json({ success: false, error: "Nothing to update" }, { status: 400 });
  }
  update.crm_updated_by = auth.email || auth.role || "staff";
  update.crm_updated_at = new Date().toISOString();

  // Values before the change, for the audit log.
  const { data: before } = await supabaseAdmin
    .from("meta_leads")
    .select("crm_status, crm_notes, name, email, phone, lead_code")
    .eq("id", id)
    .maybeSingle();
  if (!before) return NextResponse.json({ success: false, error: "Lead not found" }, { status: 404 });

  // Followup pending, Hot prospect and Future prospect need a reminder day. Saved first, so no lead is left pending without a reminder.
  const followupLead: FollowupLead = {
    key: id, leadId: id, code: before.lead_code, name: before.name, email: before.email, phone: before.phone, source: "meta",
  };
  if (needsReminder(update.crm_status)) {
    const parsed = parseFollowup(body.followup);
    if ("error" in parsed) return NextResponse.json({ success: false, error: parsed.error }, { status: 400 });
    const failed = await saveFollowup(access, followupLead, parsed.input);
    if (failed) return NextResponse.json({ success: false, error: failed.error }, { status: failed.status });
  }

  const { data, error } = await supabaseAdmin
    .from("meta_leads")
    .update(update)
    .eq("id", id)
    .select("id, name, email, phone, crm_status, crm_notes, crm_updated_by, crm_updated_at")
    .maybeSingle();

  if (error) return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  if (!data) return NextResponse.json({ success: false, error: "Lead not found" }, { status: 404 });

  // The Sales Dashboard reads statuses from crm_pipeline — keep it the same as this page.
  if (update.crm_status) {
    try {
      await writePipelineStatus({
        key: id,
        leadId: id,
        email: data.email,
        phone: data.phone,
        status: update.crm_status as PipelineStatus,
        by: auth.role || "staff",
      });
    } catch (err) {
      console.warn("[meta-leads] crm_pipeline sync failed:", err);
    }
  }
  if (update.crm_status && !needsReminder(update.crm_status)) {
    const label = getStatusMeta(update.crm_status as PipelineStatus).label;
    await closeFollowupsForLead(access, followupLead, "done", `Lead moved to ${label}`);
  }
  const changes: LeadAuditChange[] = [];
  if (update.crm_status !== undefined) changes.push({ field: "status", oldValue: before?.crm_status ?? "new", newValue: update.crm_status });
  if (update.crm_notes !== undefined) changes.push({ field: "meta_notes", oldValue: before?.crm_notes, newValue: update.crm_notes });
  await recordLeadAudit(
    req,
    { email: auth.email, role: auth.role },
    { key: id, leadId: id, source: "meta", name: data.name, email: data.email, phone: data.phone },
    changes
  );

  const { name: _name, email: _email, phone: _phone, ...lead } = data;
  void _name;
  void _email;
  void _phone;
  return NextResponse.json({ success: true, lead });
}
