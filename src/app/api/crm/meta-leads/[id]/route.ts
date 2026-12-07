import { NextRequest, NextResponse } from "next/server";
import { authorizeCrmStaff } from "@/lib/api-auth";
import { supabaseAdmin } from "@/lib/supabase/server";
import { META_LEAD_STATUS_VALUES } from "@/lib/crm/meta-leads";

export const dynamic = "force-dynamic";

/**
 * PATCH /api/crm/meta-leads/:id   { crmStatus?, crmNotes? }
 * The sales team's status and notes for one Meta lead. Auditors are read-only.
 */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authorizeCrmStaff(req);
  if (!auth.authorized) {
    return NextResponse.json({ success: false, error: auth.error || "Forbidden" }, { status: 403 });
  }
  if (auth.role === "auditor") {
    return NextResponse.json({ success: false, error: "Auditors have read-only access" }, { status: 403 });
  }

  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    return NextResponse.json({ success: false, error: "Invalid id" }, { status: 400 });
  }

  let body: { crmStatus?: unknown; crmNotes?: unknown };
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

  const { data, error } = await supabaseAdmin
    .from("meta_leads")
    .update(update)
    .eq("id", id)
    .select("id, crm_status, crm_notes, crm_updated_by, crm_updated_at")
    .maybeSingle();

  if (error) return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  if (!data) return NextResponse.json({ success: false, error: "Lead not found" }, { status: 404 });
  return NextResponse.json({ success: true, lead: data });
}
