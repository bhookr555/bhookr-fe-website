import type { NextRequest } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/server";

/**
 * Lead audit log (table crm_lead_audit, append-only).
 * One row per changed field: who changed what, old value -> new value, when, from which page.
 * Recording never blocks or fails the user's change; errors are only logged.
 */

export type LeadAuditField =
  | "status"
  | "plan_type"
  | "amount"
  | "payment_method"
  | "note"
  | "meta_notes"
  | "lead_created";

export interface LeadAuditChange {
  field: LeadAuditField;
  oldValue?: unknown;
  newValue?: unknown;
  action?: "update" | "note_added" | "reset" | "created";
}

export interface LeadAuditTarget {
  key: string;
  leadId?: string | null;
  source?: "website" | "meta" | "unknown";
  name?: string | null;
  email?: string | null;
  phone?: string | null;
}

export interface LeadAuditActor {
  email?: string | null;
  role?: string | null;
}

function str(v: unknown): string | null {
  if (v === undefined || v === null || v === "") return null;
  return String(v).slice(0, 4000);
}

function pageOf(req: NextRequest): string | null {
  const ref = req.headers.get("referer");
  if (!ref) return null;
  try {
    return new URL(ref).pathname.slice(0, 300);
  } catch {
    return null;
  }
}

export async function recordLeadAudit(
  req: NextRequest,
  actor: LeadAuditActor,
  lead: LeadAuditTarget,
  changes: LeadAuditChange[]
): Promise<void> {
  // Notes are always recorded; other fields only when the value really changed.
  const rows = changes
    .filter((c) => c.action === "note_added" || c.action === "created" || str(c.oldValue) !== str(c.newValue))
    .map((c) => ({
      lead_key: lead.key,
      lead_id: lead.leadId || null,
      lead_source: lead.source || "unknown",
      lead_name: str(lead.name),
      lead_email: str(lead.email),
      lead_phone: str(lead.phone),
      action: c.action || "update",
      field: c.field,
      old_value: str(c.oldValue),
      new_value: str(c.newValue),
      changed_by_email: actor.email || null,
      changed_by_role: actor.role || null,
      page: pageOf(req),
      ip: (req.headers.get("x-forwarded-for") || "").split(",")[0]?.trim() || null,
      user_agent: (req.headers.get("user-agent") || "").slice(0, 300) || null,
    }));
  if (rows.length === 0) return;

  const { error } = await supabaseAdmin.from("crm_lead_audit").insert(rows);
  if (error) console.error("[lead-audit] could not record:", error.message, rows);
}
