import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/server";
import { followupDateError, type FollowupAuditRow } from "@/lib/crm/followups";
import { FOLLOWUP_COLUMNS, getScopedFollowup, requireFollowups } from "@/lib/crm/followups-server";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const notFound = () => NextResponse.json({ success: false, error: "Followup not found" }, { status: 404 });

/** GET /api/crm/followups/:id — its full history, oldest first. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const access = await requireFollowups(req, "read");
  if (access instanceof NextResponse) return access;
  const { id } = await params;
  if (!UUID_RE.test(id)) return notFound();

  const { row, error: rowError } = await getScopedFollowup(access, id);
  if (rowError) return NextResponse.json({ success: false, error: "Could not load the history." }, { status: 500 });
  if (!row) return notFound();

  const { data, error } = await supabaseAdmin
    .from("crm_followup_audit")
    .select("id, created_at, action, old_due_date, old_due_time, new_due_date, new_due_time, note, reason, changed_by_email, changed_by_role")
    .eq("followup_id", id)
    .order("id", { ascending: true });
  if (error) return NextResponse.json({ success: false, error: "Could not load the history." }, { status: 500 });
  return NextResponse.json(
    { success: true, history: (data ?? []) as FollowupAuditRow[] },
    { headers: { "Cache-Control": "private, no-store" } }
  );
}

/**
 * PATCH /api/crm/followups/:id
 *   { action: "reschedule", dueDate, dueTime?, reason? }
 *   { action: "complete" }
 * The database writes the history row for each change.
 */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const access = await requireFollowups(req, "write");
  if (access instanceof NextResponse) return access;
  const { id } = await params;
  if (!UUID_RE.test(id)) return notFound();

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const nowIso = new Date().toISOString();
  const change: Record<string, unknown> = {
    updated_at: nowIso,
    updated_by_email: access.email,
    updated_by_role: access.role,
    change_reason: String(body?.reason ?? "").trim().slice(0, 1000) || null,
  };

  if (body?.action === "reschedule") {
    const invalid = followupDateError(body.dueDate, body.dueTime);
    if (invalid) return NextResponse.json({ success: false, error: invalid }, { status: 400 });
    change.due_date = body.dueDate;
    change.due_time = body.dueTime || null;
  } else if (body?.action === "complete") {
    change.status = "done";
    change.closed_at = nowIso;
  } else {
    return NextResponse.json({ success: false, error: "Unknown action" }, { status: 400 });
  }

  const { row, error: rowError } = await getScopedFollowup(access, id);
  if (rowError) return NextResponse.json({ success: false, error: "Could not save. Please try again." }, { status: 500 });
  if (!row) return notFound();

  const { data, error } = await supabaseAdmin
    .from("crm_followups")
    .update(change)
    .eq("id", id)
    .eq("status", "open")
    .select(FOLLOWUP_COLUMNS)
    .maybeSingle();
  if (error) {
    console.error("[followups] update failed:", error.message);
    return NextResponse.json({ success: false, error: "Could not save. Please try again." }, { status: 500 });
  }
  if (!data) return NextResponse.json({ success: false, error: "This followup is already closed. Refresh the list." }, { status: 409 });
  return NextResponse.json({ success: true, followup: data });
}
