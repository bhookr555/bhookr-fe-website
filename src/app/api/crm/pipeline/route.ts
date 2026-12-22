import { requireCrmModule } from "@/lib/crm/access-server";
import { NextRequest, NextResponse } from "next/server";
import { collection } from "@/lib/db/docstore";
import { supabaseAdmin } from "@/lib/supabase/server";
import { PIPELINE_STATUS_VALUES, getStatusMeta, normalizeSheetStatus, type PipelineEntry, type PipelineStatus } from "@/lib/crm/pipeline";
import type { CrmRole } from "@/lib/crm/auth";
import { lookupLeadContact, writePipelineStatus } from "@/lib/crm/pipeline-server";
import { recordLeadAudit, type LeadAuditTarget } from "@/lib/crm/lead-audit";
import { needsReminder } from "@/lib/crm/followups";
import { closeFollowupsForLead, parseFollowup, saveFollowup, type FollowupLead } from "@/lib/crm/followups-server";

export const dynamic = "force-dynamic";

const crmPipeline = collection("crm_pipeline");

function normaliseEmail(email: string): string {
  return String(email ?? "").toLowerCase().trim();
}

/**
 * GET /api/crm/pipeline
 * Fetch all status mappings from crm_pipeline + the Supabase leads table (includes noteHistory)
 */
export async function GET(req: NextRequest) {
  const access = await requireCrmModule(req, "dashboard", "read");
  if (access instanceof NextResponse) return access;
  const authStatus = { authorized: true, role: access.role, email: access.email };

  const pipeline: Record<string, PipelineEntry> = {};

  // 1. Fetch notes / history / payment details from crm_pipeline
  {
    try {
      const docs = await crmPipeline.all();
      docs.forEach((doc) => {
        const data = doc.data;
        pipeline[doc.id] = {
          email: doc.id,
          leadId: data.leadId,
          // Older statuses (e.g. "pending") are shown under their current name.
          status: normalizeSheetStatus(data.status) || (data.status as PipelineStatus),
          updatedAt: data.updatedAt,
          updatedBy: data.updatedBy as CrmRole,
          notes: data.notes,
          noteHistory: data.noteHistory ?? [],
          statusHistory: data.statusHistory ?? [],
          planType: data.planType,
          amount: data.amount,
          paymentMethod: data.paymentMethod,
        };
      });
    } catch (pipelineErr) {
      console.warn("[pipeline API] crm_pipeline read warning:", pipelineErr);
    }
  }

  // 2. Fetch persistent lead statuses directly from Supabase PostgreSQL storage
  try {
    const { data: sbLeads, error: sbErr } = await supabaseAdmin
      .from("leads")
      .select("id, email, phone_number, status, updated_at")
      .not("status", "is", null);

    if (!sbErr && sbLeads) {
      sbLeads.forEach((row: any) => {
        const norm = normalizeSheetStatus(row.status) || (row.status as PipelineStatus);
        if (!norm) return;

        const entryFromSb: PipelineEntry = {
          email: row.email || (row.id ? `lead_${row.id}` : ""),
          leadId: row.id,
          status: norm,
          updatedAt: row.updated_at || new Date().toISOString(),
          updatedBy: "caller" as CrmRole,
        };

        // Index by lead ID
        if (row.id) {
          const cur = pipeline[row.id];
          if (!cur) {
            pipeline[row.id] = entryFromSb;
          } else if (norm !== "new" && (!cur.status || cur.status === "new")) {
            cur.status = norm;
          }
        }

        // Index by normalized email
        if (row.email && !row.email.endsWith("@bhookr.lead")) {
          const eKey = row.email.toLowerCase().trim();
          const cur = pipeline[eKey];
          if (!cur) {
            pipeline[eKey] = entryFromSb;
          } else if (norm !== "new" && (!cur.status || cur.status === "new")) {
            cur.status = norm;
          }
        }

        // Index by 10-digit phone
        if (row.phone_number) {
          const digits = String(row.phone_number).replace(/\D/g, "");
          if (digits.length >= 10) {
            const pKey = `phone_${digits.slice(-10)}`;
            const cur = pipeline[pKey];
            if (!cur) {
              pipeline[pKey] = entryFromSb;
            } else if (norm !== "new" && (!cur.status || cur.status === "new")) {
              cur.status = norm;
            }
          }
        }
      });
    }
  } catch (sbErr) {
    console.warn("[pipeline API] Supabase leads status read warning:", sbErr);
  }

  return NextResponse.json(
    { success: true, pipeline },
    { headers: { "Cache-Control": "private, no-cache, no-store, must-revalidate" } }
  );
}

/**
 * POST /api/crm/pipeline
 * Upsert or delete a status mapping (leads table + crm_pipeline).
 */
export async function POST(req: NextRequest) {
  const access = await requireCrmModule(req, "dashboard", "write");
  if (access instanceof NextResponse) return access;
  const authStatus = { authorized: true, role: access.role, email: access.email };
  // "View & update" on Sales Dashboard is required (checked above, from People).
  const staffRole = (authStatus.role || "").toLowerCase();

  try {
    const body = await req.json();
    const { action, email, leadId, status, role, extras } = body;

    // Recorded in status history. Taken from the session, never from the request body.
    void role;
    const callerRole = (staffRole || "telecaller") as CrmRole;

    // Determine primary document key (UUID / lead row ID preferred, then email, then phone)
    const rawLeadId = String(leadId || extras?.leadId || "").trim();
    const rawInput = String(email ?? "").trim();
    let key = "";

    if (rawLeadId) {
      key = rawLeadId;
    } else if (rawInput.startsWith("phone_")) {
      key = rawInput.toLowerCase();
    } else if (rawInput.includes("@")) {
      key = rawInput.toLowerCase();
    } else {
      const digits = rawInput.replace(/\D/g, "");
      if (digits.length >= 10) {
        key = `phone_${digits.slice(-10)}`;
      } else if (rawInput) {
        key = rawInput.toLowerCase();
      }
    }

    if (!key && !rawLeadId) {
      return NextResponse.json(
        { success: false, error: "Missing or invalid lead identifier (leadId, email, or phone)" },
        { status: 400 }
      );
    }

    const nowIso = new Date().toISOString();

    // Who this lead is (so entries under its email / phone are kept in step, and for the audit log).
    const contact = rawLeadId ? await lookupLeadContact(rawLeadId) : null;
    const leadEmail = contact?.email || (key.includes("@") ? key : extras?.email) || null;
    const leadPhone =
      extras?.phone || contact?.phone || (key.startsWith("phone_") ? key.replace("phone_", "") : "") || null;
    const auditActor = { email: authStatus.email, role: callerRole };
    const auditLead: LeadAuditTarget = {
      key,
      leadId: rawLeadId || null,
      source: contact?.source === "meta" ? "meta" : contact?.source === "leads" ? "website" : "unknown",
      name: contact?.name ?? null,
      email: leadEmail,
      phone: leadPhone ? String(leadPhone) : null,
    };
    const followupLead: FollowupLead = {
      ...auditLead,
      code: contact?.code,
      name: contact?.name ?? extras?.name,
    };

    // ── 1. DELETE ACTION ─────────────────────────────────────────────────────
    if (action === "delete") {
      const before = key ? await crmPipeline.get(key) : null;
      if (rawLeadId) {
        await supabaseAdmin
          .from("leads")
          .update({ status: "new", updated_at: nowIso })
          .eq("id", rawLeadId);
      }
      if (key) {
        await crmPipeline.delete(key);
      }
      await recordLeadAudit(req, auditActor, auditLead, [
        { field: "status", action: "reset", oldValue: before?.data?.status ?? null, newValue: "new" },
      ]);
      await closeFollowupsForLead(access, followupLead, "cancelled", "Lead status was reset");
      return NextResponse.json({ success: true, savedTo: "supabase" });
    }

    // ── 2. SAVE NOTE ACTION (append-only) ────────────────────────────────────
    if (action === "saveNote" || extras?.appendNote === true) {
      const newNoteText: string = (extras?.notes ?? "").trim();
      if (!newNoteText) {
        return NextResponse.json(
          { success: false, error: "Note text cannot be empty" },
          { status: 400 }
        );
      }

      if (key) {
        const existing = await crmPipeline.get(key);
        const existingData: Record<string, any> = existing ? existing.data : {};
        const existingHistory: Array<{ text: string; savedBy: string; savedAt: string }> =
          existingData.noteHistory ?? [];

        if (existingHistory.length === 0 && existingData.notes) {
          existingHistory.push({
            text: existingData.notes,
            savedBy: existingData.updatedBy ?? "caller",
            savedAt: existingData.updatedAt ?? nowIso,
          });
        }

        existingHistory.push({
          text: newNoteText,
          savedBy: callerRole,
          savedAt: nowIso,
        });

        await crmPipeline.set(
          key,
          {
            leadId: rawLeadId || existingData.leadId || null,
            email: existingData.email || (rawInput.includes("@") ? rawInput.toLowerCase() : null),
            notes: newNoteText,
            noteHistory: existingHistory,
            ...(existingData.status ? {} : { status: "new", updatedBy: callerRole, updatedAt: nowIso }),
          },
          { merge: true }
        );
        await recordLeadAudit(req, auditActor, auditLead, [
          { field: "note", action: "note_added", oldValue: existingData.notes ?? null, newValue: newNoteText },
        ]);
      }

      return NextResponse.json({ success: true, savedTo: "supabase" });
    }

    // ── 3. STATUS UPDATE ACTION ──────────────────────────────────────────────
    if (!status) {
      return NextResponse.json(
        { success: false, error: "Missing status" },
        { status: 400 }
      );
    }
    if (!PIPELINE_STATUS_VALUES.includes(String(status))) {
      return NextResponse.json({ success: false, error: `Unknown status "${status}"` }, { status: 400 });
    }

    // Followup pending, Hot prospect and Future prospect need a reminder day. The reminder is saved first: if that fails, the
    // status stays as it was, so no lead is left pending without a reminder.
    if (needsReminder(status)) {
      const parsed = parseFollowup(extras?.followup);
      if ("error" in parsed) return NextResponse.json({ success: false, error: parsed.error }, { status: 400 });
      const failed = await saveFollowup(access, followupLead, parsed.input);
      if (failed) return NextResponse.json({ success: false, error: failed.error }, { status: failed.status });
    }

    // 3A. crm_pipeline: the record every CRM screen reads the status from. Must succeed.
    let previous: Awaited<ReturnType<typeof writePipelineStatus>>;
    const conversionNote =
      status === "converted" && typeof extras?.notes === "string" ? extras.notes.trim() : "";
    try {
      previous = await writePipelineStatus({
        key,
        leadId: rawLeadId || null,
        email: leadEmail,
        phone: leadPhone,
        status: status as PipelineStatus,
        by: callerRole,
        planType: extras?.planType,
        amount: typeof extras?.amount === "number" ? extras.amount : undefined,
        paymentMethod: extras?.paymentMethod,
        note: conversionNote || undefined,
      });
    } catch (pipelineErr) {
      console.error("[pipeline API] crm_pipeline write failed:", pipelineErr);
      return NextResponse.json(
        { success: false, error: "Could not save the status. Please try again." },
        { status: 500 }
      );
    }

    // Audit: one row per field that changed (old value -> new value).
    if (!previous.status && contact?.source === "meta") {
      // No CRM entry yet: the Meta Leads page status was what the lead showed.
      const { data: m } = await supabaseAdmin.from("meta_leads").select("crm_status").eq("id", rawLeadId).maybeSingle();
      previous.status = m?.crm_status ?? undefined;
    }
    const auditChanges: Parameters<typeof recordLeadAudit>[3] = [
      { field: "status", oldValue: previous.status ?? "new", newValue: status },
    ];
    if (status === "converted") {
      if (extras?.planType !== undefined) auditChanges.push({ field: "plan_type", oldValue: previous.planType, newValue: extras.planType });
      if (extras?.amount !== undefined) auditChanges.push({ field: "amount", oldValue: previous.amount, newValue: extras.amount });
      if (extras?.paymentMethod !== undefined) auditChanges.push({ field: "payment_method", oldValue: previous.paymentMethod, newValue: extras.paymentMethod });
      if (conversionNote) auditChanges.push({ field: "note", action: "note_added", newValue: conversionNote });
    }
    await recordLeadAudit(req, auditActor, auditLead, auditChanges);
    if (!needsReminder(status)) {
      await closeFollowupsForLead(access, followupLead, "done", `Lead moved to ${getStatusMeta(status).label}`);
    }

    // 3B. Mirror the status on the lead's own row (website leads table or meta_leads).
    try {
      const updatePayload = { status: String(status), updated_at: nowIso };
      if (contact?.source === "meta") {
        const { error } = await supabaseAdmin
          .from("meta_leads")
          .update({ crm_status: status, crm_updated_by: authStatus.email || callerRole, crm_updated_at: nowIso })
          .eq("id", rawLeadId);
        if (error) console.warn("[pipeline API] meta_leads status update failed:", error.message);
      } else if (contact?.source === "leads") {
        const { error } = await supabaseAdmin.from("leads").update(updatePayload).eq("id", rawLeadId);
        if (error) console.warn("[pipeline API] leads status update failed:", error.message);
      } else if (!rawLeadId) {
        const targetEmail = key.includes("@") ? key : extras?.email;
        if (targetEmail && !String(targetEmail).endsWith("@bhookr.lead")) {
          const { error } = await supabaseAdmin.from("leads").update(updatePayload).ilike("email", targetEmail);
          if (error) console.warn("[pipeline API] leads status update failed:", error.message);
        } else if (leadPhone) {
          const digits = String(leadPhone).replace(/\D/g, "").slice(-10);
          if (digits.length === 10) {
            const { error } = await supabaseAdmin
              .from("leads")
              .update(updatePayload)
              .ilike("phone_number", `%${digits}%`);
            if (error) console.warn("[pipeline API] leads status update failed:", error.message);
          }
        }
      }
    } catch (sbErr) {
      console.warn("[pipeline API] lead row status update warning:", sbErr);
    }

    // 3C. Forward status update to Google Sheets Apps Script (async fire-and-forget)
    const leadsUrl = process.env.NEXT_PUBLIC_LEADS_SHEET_URL;
    if (leadsUrl && status) {
      const sheetPayload = {
        email: leadEmail || "",
        phoneNumber: leadPhone || "",
        status: status,
      };
      fetch(leadsUrl, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(sheetPayload),
        redirect: "follow",
      }).catch((err) => console.warn("[pipeline API] Google Sheet status sync warning:", err));
    }

    return NextResponse.json({
      success: true,
      savedTo: "supabase",
      status,
      leadId: rawLeadId || null,
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Failed to update pipeline";
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}
