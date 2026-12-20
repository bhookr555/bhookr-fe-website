import { collection } from "@/lib/db/docstore";
import { supabaseAdmin } from "@/lib/supabase/server";
import type { PipelineStatus } from "@/lib/crm/pipeline";

/**
 * Server-side writes to crm_pipeline, the record every CRM screen reads a lead's status from.
 *
 * A lead can have more than one crm_pipeline entry: one keyed by its lead id and older
 * ones keyed by email or `phone_XXXXXXXXXX`. Screens look up the lead id first, so a
 * status saved only under the email (or only under the id) leaves the others stale.
 * `writePipelineStatus` saves under the main key and brings every existing alias in step.
 */

const crmPipeline = collection("crm_pipeline");

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type History = Array<{ status: string; changedBy: string; changedAt: string }>;
type Notes = Array<{ text: string; savedBy: string; savedAt: string }>;

export interface StatusWrite {
  /** Main crm_pipeline key: lead id, email or phone_XXXXXXXXXX. */
  key: string;
  leadId?: string | null;
  email?: string | null;
  phone?: string | number | null;
  status: PipelineStatus;
  by: string;
  planType?: string;
  amount?: number;
  paymentMethod?: string;
  /** Saved as a note (e.g. conversion details). */
  note?: string;
}

function phoneKey(phone?: string | number | null): string {
  const digits = String(phone ?? "").replace(/\D/g, "");
  return digits.length >= 10 ? `phone_${digits.slice(-10)}` : "";
}

function emailKey(email?: string | null): string {
  const e = String(email ?? "").toLowerCase().trim();
  return e.includes("@") && !e.endsWith("@bhookr.lead") ? e : "";
}

/** Email and phone of a lead id, from the website leads table or meta_leads. */
export async function lookupLeadContact(
  leadId: string
): Promise<{ name: string | null; email: string | null; phone: string | null; code: string | null; source: "leads" | "meta" } | null> {
  if (!UUID_RE.test(leadId)) return null;
  const { data: lead } = await supabaseAdmin
    .from("leads")
    .select("name, email, phone_number, lead_code")
    .eq("id", leadId)
    .maybeSingle();
  if (lead) return { name: lead.name ?? null, email: lead.email ?? null, phone: lead.phone_number ?? null, code: lead.lead_code ?? null, source: "leads" };
  const { data: meta } = await supabaseAdmin
    .from("meta_leads")
    .select("name, email, phone, lead_code")
    .eq("id", leadId)
    .maybeSingle();
  if (meta) return { name: meta.name ?? null, email: meta.email ?? null, phone: meta.phone ?? null, code: meta.lead_code ?? null, source: "meta" };
  return null;
}

/** Returns the entry as it was before the write (null if there was none). */
async function applyStatus(
  id: string,
  w: StatusWrite,
  nowIso: string,
  createIfMissing: boolean
): Promise<Record<string, unknown> | null> {
  const existing = await crmPipeline.get(id);
  if (!existing && !createIfMissing) return null;
  const prev = (existing?.data ?? {}) as Record<string, unknown>;

  const history: History = Array.isArray(prev.statusHistory) ? [...(prev.statusHistory as History)] : [];
  if (history.length === 0 && typeof prev.status === "string") {
    history.push({
      status: prev.status,
      changedBy: String(prev.updatedBy ?? "caller"),
      changedAt: String(prev.updatedAt ?? nowIso),
    });
  }
  history.push({ status: w.status, changedBy: w.by, changedAt: nowIso });

  const payload: Record<string, unknown> = {
    leadId: w.leadId || (prev.leadId as string | undefined) || undefined,
    email: (prev.email as string | undefined) || emailKey(w.email) || undefined,
    status: w.status,
    updatedAt: nowIso,
    updatedBy: w.by,
    statusHistory: history,
  };
  if (w.planType !== undefined) payload.planType = w.planType;
  if (w.amount !== undefined) payload.amount = w.amount;
  if (w.paymentMethod !== undefined) payload.paymentMethod = w.paymentMethod;

  const note = w.note?.trim();
  if (note) {
    const notes: Notes = Array.isArray(prev.noteHistory) ? [...(prev.noteHistory as Notes)] : [];
    if (notes.length === 0 && typeof prev.notes === "string" && prev.notes) {
      notes.push({ text: prev.notes, savedBy: String(prev.updatedBy ?? "caller"), savedAt: String(prev.updatedAt ?? nowIso) });
    }
    notes.push({ text: note, savedBy: w.by, savedAt: nowIso });
    payload.notes = note;
    payload.noteHistory = notes;
  }

  await crmPipeline.set(id, payload, { merge: true });
  return existing ? prev : null;
}

/** Values the lead had before this write, for the audit log. */
export interface PreviousValues {
  status?: string;
  planType?: string;
  amount?: number | string;
  paymentMethod?: string;
}

/**
 * Save a status under `key` (throws if that write fails), then update any existing
 * entries for the same lead under its email / phone. Alias failures are only logged.
 */
export async function writePipelineStatus(w: StatusWrite): Promise<PreviousValues> {
  const nowIso = new Date().toISOString();
  const mainPrev = await applyStatus(w.key, w, nowIso, true);

  const aliases = new Set<string>([emailKey(w.email), phoneKey(w.phone)]);
  if (w.leadId) aliases.add(w.leadId);
  aliases.delete("");
  aliases.delete(w.key);

  const aliasPrev = await Promise.all(
    [...aliases].map((id) =>
      applyStatus(id, w, nowIso, false).catch((err) => {
        console.warn(`[pipeline] alias ${id} not updated:`, err);
        return null;
      })
    )
  );

  // The screens read the lead-id entry first, then email / phone — same order here.
  const prev = mainPrev ?? aliasPrev.find((p) => p !== null) ?? {};
  return {
    status: typeof prev.status === "string" ? prev.status : undefined,
    planType: prev.planType as string | undefined,
    amount: prev.amount as number | string | undefined,
    paymentMethod: prev.paymentMethod as string | undefined,
  };
}
