/** Server-only: reads and writes of followup reminders (crm_followups). */
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/server";
import { getCrmAccess } from "@/lib/crm/access-server";
import type { CrmAccess } from "@/lib/crm/permissions";
import {
  canEditFollowups,
  canOpenFollowups,
  canSeeAllFollowups,
  followupDateError,
  type FollowupInput,
  type FollowupRow,
} from "@/lib/crm/followups";

export const FOLLOWUP_COLUMNS =
  "id, lead_key, lead_id, lead_code, lead_name, lead_email, lead_phone, lead_source, due_date, due_time, note, status, created_by_email, created_by_name, created_by_role, created_at, closed_at";

export const FOLLOWUP_SETUP_ERROR = "Followups aren't set up yet. Run supabase/migrations/20261220_crm_followups.sql, then try again.";

export function isMissingTable(err: { code?: string } | null | undefined): boolean {
  return err?.code === "PGRST205" || err?.code === "42P01";
}

const text = (v: unknown, max = 1000) => String(v ?? "").trim().slice(0, max) || null;

export function phone10(phone: unknown): string | null {
  const digits = String(phone ?? "").replace(/\D/g, "");
  return digits.length >= 10 ? digits.slice(-10) : null;
}

/** Guard for the followup APIs. Returns the access, or a 401/403 to send back. */
export async function requireFollowups(req: NextRequest, level: "read" | "write"): Promise<CrmAccess | NextResponse> {
  const access = await getCrmAccess(req);
  if (!access) return NextResponse.json({ success: false, error: "Not signed in to the CRM" }, { status: 401 });
  if (level === "read" ? !canOpenFollowups(access) : !canEditFollowups(access)) {
    return NextResponse.json(
      { success: false, error: level === "write" ? "You have view-only access." : "You don't have access to followups." },
      { status: 403 }
    );
  }
  return access;
}

/** One followup, only if this person may see it. */
export async function getScopedFollowup(access: CrmAccess, id: string) {
  let q = supabaseAdmin.from("crm_followups").select(FOLLOWUP_COLUMNS).eq("id", id);
  if (!canSeeAllFollowups(access)) q = q.eq("created_by_email", access.email);
  const { data, error } = await q.maybeSingle();
  return { row: data as FollowupRow | null, error };
}

/** Checks the date picked with a reminder status (Followup pending, Hot / Future prospect). */
export function parseFollowup(raw: unknown): { input: FollowupInput } | { error: string } {
  const f = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const error = followupDateError(f.dueDate, f.dueTime);
  if (error) return { error };
  return { input: { dueDate: String(f.dueDate), dueTime: text(f.dueTime, 5), note: text(f.note) } };
}

export interface FollowupLead {
  key: string;
  leadId?: string | null;
  code?: string | null;
  name?: string | null;
  email?: string | null;
  phone?: unknown;
  source?: "website" | "meta" | "unknown";
}

/**
 * Creates this person's reminder for a lead, or moves the one they already have open.
 * Returns an error message, or null on success.
 */
export async function saveFollowup(
  access: CrmAccess,
  lead: FollowupLead,
  input: FollowupInput
): Promise<{ error: string; status: number } | null> {
  const nowIso = new Date().toISOString();
  const leadKey = lead.leadId || lead.key;
  const due = { due_date: input.dueDate, due_time: input.dueTime || null };
  const actor = { updated_by_email: access.email, updated_by_role: access.role, updated_at: nowIso, change_reason: null };

  const moveOpen = () =>
    supabaseAdmin
      .from("crm_followups")
      // An empty note keeps the one already saved.
      .update({ ...due, ...actor, ...(input.note ? { note: input.note } : {}) })
      .eq("lead_key", leadKey)
      .eq("created_by_email", access.email)
      .eq("status", "open")
      .select("id");

  let { data, error } = await moveOpen();
  if (!error && !data?.length) {
    const inserted = await supabaseAdmin.from("crm_followups").insert({
      lead_key: leadKey,
      lead_id: lead.leadId || null,
      lead_code: lead.code || null,
      lead_name: text(lead.name, 200),
      lead_email: text(lead.email, 200),
      lead_phone: phone10(lead.phone),
      lead_source: lead.source ?? "unknown",
      ...due,
      ...actor,
      note: input.note || null,
      created_by_email: access.email,
      created_by_name: access.name,
      created_by_role: access.role,
      created_at: nowIso,
    });
    error = inserted.error;
    // Saved twice at the same moment: the other one created it, so update that.
    if (error?.code === "23505") ({ data, error } = await moveOpen());
  }
  if (!error) return null;
  if (isMissingTable(error)) return { error: FOLLOWUP_SETUP_ERROR, status: 503 };
  console.error("[followups] save failed:", error.message);
  return { error: "Could not save the followup. Please try again.", status: 500 };
}

/**
 * The lead moved to a status without reminders: close every open reminder for it
 * (also ones saved under another entry of the same phone number). Never fails the status change.
 */
export async function closeFollowupsForLead(
  access: CrmAccess,
  lead: FollowupLead,
  to: "done" | "cancelled",
  reason: string
): Promise<void> {
  const nowIso = new Date().toISOString();
  const patch = {
    status: to,
    closed_at: nowIso,
    updated_at: nowIso,
    updated_by_email: access.email,
    updated_by_role: access.role,
    change_reason: reason,
  };
  const keys = [...new Set([lead.leadId, lead.key].filter((k): k is string => Boolean(k)))];
  const phone = phone10(lead.phone);
  const results = [await supabaseAdmin.from("crm_followups").update(patch).eq("status", "open").in("lead_key", keys)];
  if (phone) {
    results.push(await supabaseAdmin.from("crm_followups").update(patch).eq("status", "open").eq("lead_phone", phone));
  }
  for (const { error } of results) {
    if (error && !isMissingTable(error)) console.error("[followups] close failed:", error.message);
  }
}
