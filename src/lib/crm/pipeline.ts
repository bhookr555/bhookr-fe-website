/**
 * Lead pipeline state — prototype storage layer.
 *
 * IMPORTANT: This NEVER writes to Google Sheets. All pipeline statuses
 * (follow-up, hot prospect, converted, etc.) live in localStorage of the
 * current browser only. They survive page reloads but not browser-data
 * clear, incognito sessions, or different devices. When we move to a
 * real backend, this whole file gets replaced with server-side writes.
 */

import type { CrmRole } from "@/lib/crm/auth";
import type { FollowupInput } from "@/lib/crm/followups";

export type PipelineStatus =
  | "follow_up"
  | "new"
  | "hot_prospect"
  | "future_prospect"
  | "converted"
  | "sale_rejected"
  | "trial_requested"
  | "negotiation"
  | "ready_to_close"
  | "no_response"
  | "number_not_exist"
  | "no_incoming_calls"
  | "out_of_network"
  | "temporarily_out_of_service"
  | "wrong_lead"
  | "delivery_not_available"
  | "payment_pending"
  /** Legacy: shown and counted as "follow_up". Not offered in the dropdowns. */
  | "pending";

export interface NoteHistoryEntry {
  text: string;
  savedBy: string;
  savedAt: string;
}

export interface StatusHistoryEntry {
  status: PipelineStatus;
  changedBy: string;
  changedAt: string;
}

export interface PipelineEntry {
  email: string;
  leadId?: string;
  status: PipelineStatus;
  updatedAt: string;
  updatedBy: CrmRole;
  notes?: string;
  noteHistory?: NoteHistoryEntry[];
  statusHistory?: StatusHistoryEntry[];
  // Conversion-specific (only set when status === "converted"):
  planType?: string;
  amount?: number;
  paymentMethod?: string;
}

export type PipelineMap = Record<string, PipelineEntry>;

const STORAGE_KEY = "bhookr_crm_pipeline_v1";
const LEGACY_CONVERSIONS_KEY = "bhookr_crm_local_conversions_v1";
export const PIPELINE_CHANGED_EVENT = "bhookr-crm:pipeline-changed";

export interface PipelineStatusMeta {
  value: PipelineStatus;
  label: string;
  shortLabel: string;
  /** Tailwind classes for the status pill (background + text + border). */
  pill: string;
  /** Hex colours for the PDF/HTML report. */
  hex: { fg: string; bg: string };
  description: string;
  group: "open" | "unreachable" | "closed";
}

/**
 * Lead statuses, in the order the team uses them. Shared by the Sales Dashboard
 * and Meta Leads. Keys of the older statuses are kept (follow_up, hot_prospect,
 * converted, sale_rejected …) so saved leads keep their status.
 */
export const PIPELINE_STATUSES: PipelineStatusMeta[] = [
  { value: "follow_up", label: "Followup pending", shortLabel: "Followup", group: "open",
    pill: "border-amber-300 bg-amber-200 text-amber-950", hex: { fg: "#78350f", bg: "#fde68a" },
    description: "Spoke or tried, call again" },
  { value: "new", label: "New lead", shortLabel: "New", group: "open",
    pill: "border-sky-200 bg-sky-100 text-sky-800", hex: { fg: "#075985", bg: "#e0f2fe" },
    description: "Just came in, not contacted yet" },
  { value: "hot_prospect", label: "Hot prospect", shortLabel: "Hot", group: "open",
    pill: "border-orange-300 bg-orange-200 text-orange-900", hex: { fg: "#7c2d12", bg: "#fed7aa" },
    description: "Strong interest, likely to buy" },
  { value: "future_prospect", label: "Future prospect", shortLabel: "Future", group: "open",
    pill: "border-purple-200 bg-purple-100 text-purple-800", hex: { fg: "#6b21a8", bg: "#f3e8ff" },
    description: "Not now, maybe later" },
  { value: "converted", label: "Sale closed", shortLabel: "Closed", group: "closed",
    pill: "border-green-200 bg-green-100 text-green-800", hex: { fg: "#166534", bg: "#dcfce7" },
    description: "Paid, became a customer" },
  { value: "sale_rejected", label: "Disqualified", shortLabel: "Disqualified", group: "closed",
    pill: "border-neutral-800 bg-neutral-800 text-white", hex: { fg: "#ffffff", bg: "#262626" },
    description: "Not a fit or said no" },
  { value: "trial_requested", label: "Trial requested", shortLabel: "Trial", group: "open",
    pill: "border-green-700 bg-green-700 text-white", hex: { fg: "#ffffff", bg: "#15803d" },
    description: "Wants a trial" },
  { value: "negotiation", label: "Negotiation", shortLabel: "Negotiation", group: "open",
    pill: "border-purple-800 bg-purple-800 text-white", hex: { fg: "#ffffff", bg: "#6b21a8" },
    description: "Discussing price or plan" },
  { value: "ready_to_close", label: "Ready to close", shortLabel: "Ready", group: "open",
    pill: "border-green-200 bg-green-100 text-green-800", hex: { fg: "#166534", bg: "#dcfce7" },
    description: "Agreed, about to pay" },
  { value: "no_response", label: "No response", shortLabel: "No response", group: "unreachable",
    pill: "border-red-200 bg-red-100 text-red-800", hex: { fg: "#991b1b", bg: "#fee2e2" },
    description: "Rings but nobody answers" },
  { value: "number_not_exist", label: "Number doesn't exist", shortLabel: "No such number", group: "unreachable",
    pill: "border-red-700 bg-red-700 text-white", hex: { fg: "#ffffff", bg: "#b91c1c" },
    description: "Invalid number" },
  { value: "no_incoming_calls", label: "No incoming calls", shortLabel: "No incoming", group: "unreachable",
    pill: "border-red-700 bg-red-700 text-white", hex: { fg: "#ffffff", bg: "#b91c1c" },
    description: "Number can't receive calls" },
  { value: "out_of_network", label: "Out of network / switched off", shortLabel: "Switched off", group: "unreachable",
    pill: "border-red-700 bg-red-700 text-white", hex: { fg: "#ffffff", bg: "#b91c1c" },
    description: "Out of coverage or phone off" },
  { value: "temporarily_out_of_service", label: "Temporarily out of service", shortLabel: "Out of service", group: "unreachable",
    pill: "border-red-700 bg-red-700 text-white", hex: { fg: "#ffffff", bg: "#b91c1c" },
    description: "Number temporarily out of service" },
  { value: "wrong_lead", label: "Wrong lead", shortLabel: "Wrong lead", group: "closed",
    pill: "border-red-700 bg-red-700 text-white", hex: { fg: "#ffffff", bg: "#b91c1c" },
    description: "Not a real lead / wrong person" },
  { value: "delivery_not_available", label: "Delivery not available", shortLabel: "No delivery", group: "closed",
    pill: "border-blue-700 bg-blue-700 text-white", hex: { fg: "#ffffff", bg: "#1d4ed8" },
    description: "We don't deliver to their area" },
  { value: "payment_pending", label: "Payment pending", shortLabel: "Payment", group: "open",
    pill: "border-green-200 bg-green-100 text-green-800", hex: { fg: "#166534", bg: "#dcfce7" },
    description: "Agreed, waiting for payment" },
];

export const PIPELINE_STATUS_VALUES = PIPELINE_STATUSES.map((s) => s.value) as readonly string[];

/** A count per status, all zero (legacy "pending" included so old rows never crash). */
export function emptyStatusCounts(): Record<PipelineStatus, number> {
  const out = { pending: 0 } as Record<PipelineStatus, number>;
  for (const s of PIPELINE_STATUSES) out[s.value] = 0;
  return out;
}

export const PLAN_TYPE_OPTIONS = [
  { value: "lite", label: "Lite (1 meal/day)" },
  { value: "standard", label: "Standard (2 meals/day)" },
  { value: "elite", label: "Elite (3 meals/day)" },
  { value: "7_days", label: "7-day trial" },
  { value: "monthly", label: "Monthly" },
  { value: "custom", label: "Custom" },
];

export const PAYMENT_METHOD_OPTIONS = [
  { value: "cash", label: "Cash" },
  { value: "bank_transfer", label: "Bank Transfer" },
  { value: "upi", label: "UPI" },
  { value: "card", label: "Card" },
  { value: "other", label: "Other" },
];

function normaliseEmail(email: string): string {
  return String(email ?? "").toLowerCase().trim();
}

function migrateFromLegacy(): PipelineMap {
  if (typeof window === "undefined") return {};
  const oldRaw = localStorage.getItem(LEGACY_CONVERSIONS_KEY);
  if (!oldRaw) return {};
  try {
    const oldData = JSON.parse(oldRaw);
    if (!oldData || typeof oldData !== "object") return {};
    const migrated: PipelineMap = {};
    for (const [rawEmail, value] of Object.entries(oldData)) {
      const c = value as {
        convertedAt?: string;
        convertedBy?: CrmRole;
        planType?: string;
        amount?: number;
        paymentMethod?: string;
        notes?: string;
      };
      const email = normaliseEmail(rawEmail);
      if (!email) continue;
      migrated[email] = {
        email,
        status: "converted",
        updatedAt: c.convertedAt || new Date().toISOString(),
        updatedBy: c.convertedBy || "admin",
        planType: c.planType,
        amount: c.amount,
        paymentMethod: c.paymentMethod,
        notes: c.notes,
      };
    }
    return migrated;
  } catch {
    return {};
  }
}

export function loadPipeline(): PipelineMap {
  if (typeof window === "undefined") return {};

  const raw = localStorage.getItem(STORAGE_KEY);
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") return parsed;
    } catch {
      /* fall through to migration / empty */
    }
  }

  // First time loading — pick up any old conversion marks.
  const migrated = migrateFromLegacy();
  if (Object.keys(migrated).length > 0) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(migrated));
    localStorage.removeItem(LEGACY_CONVERSIONS_KEY);
    return migrated;
  }
  return {};
}

export function getPipelineEntry(email: string): PipelineEntry | null {
  const key = normaliseEmail(email);
  if (!key) return null;
  return loadPipeline()[key] ?? null;
}

export function setPipelineStatus(
  email: string,
  status: PipelineStatus,
  role: CrmRole,
  extras?: {
    notes?: string;
    planType?: string;
    amount?: number;
    paymentMethod?: string;
    phone?: string | number | null;
  }
): void {
  if (typeof window === "undefined") return;
  const key = normaliseEmail(email);
  const pKey = cleanPhoneKey(extras?.phone);
  if (!key && !pKey) return;
  const map = loadPipeline();
  const existing = (key ? map[key] : null) || (pKey ? map[pKey] : null);
  const entry: PipelineEntry = {
    email: key || pKey,
    status,
    updatedAt: new Date().toISOString(),
    updatedBy: role,
    notes: extras?.notes ?? existing?.notes,
    planType:
      status === "converted"
        ? extras?.planType ?? existing?.planType
        : undefined,
    amount:
      status === "converted" ? extras?.amount ?? existing?.amount : undefined,
    paymentMethod:
      status === "converted"
        ? extras?.paymentMethod ?? existing?.paymentMethod
        : undefined,
  };
  if (key) map[key] = { ...map[key], ...entry };
  if (pKey) map[pKey] = { ...map[pKey], ...entry };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  window.dispatchEvent(new CustomEvent(PIPELINE_CHANGED_EVENT));
}

export function removePipelineEntry(email: string): void {
  if (typeof window === "undefined") return;
  const map = loadPipeline();
  const key = normaliseEmail(email);
  if (!map[key]) return;
  delete map[key];
  localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  window.dispatchEvent(new CustomEvent(PIPELINE_CHANGED_EVENT));
}

export function getStatusMeta(status: PipelineStatus): PipelineStatusMeta {
  const key = status === "pending" ? "follow_up" : status;
  return PIPELINE_STATUSES.find((s) => s.value === key) ?? PIPELINE_STATUSES.find((s) => s.value === "new")!;
}

export function cleanPhoneKey(phone?: string | number | null): string {
  if (!phone) return "";
  const digits = String(phone).replace(/\D/g, "");
  if (digits.length >= 10) return `phone_${digits.slice(-10)}`;
  return digits ? `phone_${digits}` : "";
}

export function normalizeSheetStatus(rawStatus?: string | null): PipelineStatus | null {
  if (!rawStatus) return null;
  const s = String(rawStatus).trim().toLowerCase().replace(/[-\s/']+/g, "_");
  if (PIPELINE_STATUS_VALUES.includes(s)) return s as PipelineStatus;
  if (s === "pending" || s === "followup" || s === "follow_up_pending" || s === "followup_pending" || s === "contacted") return "follow_up";
  if (s === "hot" || s === "hotprospect" || s === "interested") return "hot_prospect";
  if (s === "trial" || s === "trial_offered" || s === "trail_requested") return "trial_requested";
  if (s === "future") return "future_prospect";
  if (s === "converted" || s === "paid" || s === "active" || s === "sale_closed") return "converted";
  if (s === "rejected" || s === "lost" || s === "disqualified" || s === "not_interested") return "sale_rejected";
  if (s === "invalid" || s === "wrong") return "wrong_lead";
  if (s === "number_doesn_t_exist" || s === "number_doesnt_exist") return "number_not_exist";
  if (s === "out_of_network_switchoff" || s === "switched_off" || s === "switchoff") return "out_of_network";
  if (s === "new" || s === "lead" || s === "new_lead") return "new";
  return null;
}

/**
 * Determine the effective pipeline status for a lead.
 * A verified online payment (in Subscriptions sheet) always wins —
 * those leads show as "converted" regardless of local state.
 * Checks by email key first, then falls back to phone_XXXXXXXXXX key,
 * raw phone digits, name, and finally status written in Google Sheets.
 */
export function getPipelineEntryForLead(
  pipeline: PipelineMap,
  leadId?: string,
  email?: string,
  phone?: string | number | null
): PipelineEntry | undefined {
  if (leadId && pipeline[leadId]) {
    return pipeline[leadId];
  }
  const emailKey = normaliseEmail(email ?? "");
  if (emailKey && pipeline[emailKey]) {
    return pipeline[emailKey];
  }
  const pKey = cleanPhoneKey(phone);
  if (pKey && pipeline[pKey]) {
    return pipeline[pKey];
  }
  const rawDigits = String(phone ?? "").replace(/\D/g, "");
  if (rawDigits) {
    if (pipeline[rawDigits]) return pipeline[rawDigits];
    if (rawDigits.length >= 10 && pipeline[rawDigits.slice(-10)]) return pipeline[rawDigits.slice(-10)];
  }
  return undefined;
}

/**
 * Determine the effective pipeline status for a lead.
 * Priority:
 * 1. Verified online payment (in Subscriptions) -> "converted" (source: "online")
 * 2. Exact lead row ID in pipeline -> local / database record
 * 3. Email match in pipeline
 * 4. Phone match in pipeline
 * 5. Sheet status fallback
 * 6. Default to "new"
 */
export function effectiveStatus(
  email: string,
  pipeline: PipelineMap,
  verifiedEmails: Set<string>,
  phone?: string | number | null,
  sheetStatus?: string,
  name?: string,
  leadId?: string
): { status: PipelineStatus; source: "online" | "local" | "sheet" | "default"; entry?: PipelineEntry } {
  const emailKey = normaliseEmail(email);
  if (emailKey && verifiedEmails.has(emailKey)) {
    return { status: "converted", source: "online" };
  }

  // 1. Direct lead unique ID match (exact row)
  if (leadId && pipeline[leadId]?.status) {
    return { status: pipeline[leadId].status, source: "local", entry: pipeline[leadId] };
  }

  // 2. Email key match
  const entryByEmail = emailKey ? pipeline[emailKey] : undefined;
  if (entryByEmail?.status) {
    return { status: entryByEmail.status, source: "local", entry: entryByEmail };
  }

  const strippedEmail = emailKey.replace(/\s+/g, "");
  const entryByStripped = strippedEmail ? pipeline[strippedEmail] : undefined;
  if (entryByStripped?.status) {
    return { status: entryByStripped.status, source: "local", entry: entryByStripped };
  }

  // 3. Phone key match
  const pKey = cleanPhoneKey(phone);
  const entryByPKey = pKey ? pipeline[pKey] : undefined;
  if (entryByPKey?.status) {
    return { status: entryByPKey.status, source: "local", entry: entryByPKey };
  }

  const rawDigits = String(phone ?? "").replace(/\D/g, "");
  if (rawDigits) {
    const pKey10 = `phone_${rawDigits.slice(-10)}`;
    const e10 = pipeline[pKey10];
    if (e10?.status) return { status: e10.status, source: "local", entry: e10 };

    const eRaw = pipeline[rawDigits];
    if (eRaw?.status) return { status: eRaw.status, source: "local", entry: eRaw };

    if (rawDigits.length >= 10) {
      const eSlice = pipeline[rawDigits.slice(-10)];
      if (eSlice?.status) return { status: eSlice.status, source: "local", entry: eSlice };
    }
  }

  if (name) {
    const nameKey = normaliseEmail(name);
    const eName = nameKey ? pipeline[nameKey] : undefined;
    if (eName?.status) return { status: eName.status, source: "local", entry: eName };
  }

  const fromSheet = normalizeSheetStatus(sheetStatus);
  if (fromSheet) {
    return { status: fromSheet, source: "sheet" };
  }

  return { status: "new", source: "default" };
}

export async function fetchPipelineApi(): Promise<PipelineMap> {
  try {
    const res = await fetch("/api/crm/pipeline", { cache: "no-store" });
    if (!res.ok) throw new Error(`Status ${res.status}`);
    const data = await res.json();
    return data.success && data.pipeline ? data.pipeline : {};
  } catch (err) {
    console.error("Failed to fetch pipeline from API:", err);
    return {};
  }
}

export async function setPipelineStatusApi(
  email: string,
  status: PipelineStatus,
  role: CrmRole,
  extras?: {
    leadId?: string;
    /** Lead name, used for the reminder when the lead has no row id. */
    name?: string;
    /** Required when status is "follow_up". */
    followup?: FollowupInput;
    notes?: string;
    planType?: string;
    amount?: number;
    paymentMethod?: string;
    phone?: string | number | null;
  }
): Promise<{ success: boolean; error?: string }> {
  try {
    const primaryKey = extras?.leadId || normaliseEmail(email) || cleanPhoneKey(extras?.phone);
    if (!primaryKey) return { success: false, error: "Missing lead identifier" };

    const res = await fetch("/api/crm/pipeline", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: primaryKey,
        leadId: extras?.leadId,
        status,
        role,
        extras,
      }),
    });

    const data = await res.json().catch(() => ({}));
    if (res.ok && data.success) {
      window.dispatchEvent(new CustomEvent(PIPELINE_CHANGED_EVENT));
      return { success: true };
    }
    return { success: false, error: data.error || `Server responded with ${res.status}` };
  } catch (err: any) {
    console.error("Failed to set pipeline status via API:", err);
    return { success: false, error: err.message || "Network error. Please try again." };
  }
}

export async function removePipelineEntryApi(email: string, leadId?: string): Promise<boolean> {
  try {
    const target = leadId || email;
    const res = await fetch("/api/crm/pipeline", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "delete", email: target, leadId }),
    });
    if (!res.ok) throw new Error(`Status ${res.status}`);
    const data = await res.json();
    if (data.success) {
      window.dispatchEvent(new CustomEvent(PIPELINE_CHANGED_EVENT));
      return true;
    }
    return false;
  } catch (err) {
    console.error("Failed to delete pipeline entry via API:", err);
    return false;
  }
}

export async function saveLeadNoteApi(
  email: string,
  notes: string,
  role: CrmRole,
  currentStatus: PipelineStatus = "new",
  extras?: { leadId?: string; phone?: string | number | null }
): Promise<{ success: boolean; error?: string }> {
  try {
    const primaryKey = extras?.leadId || normaliseEmail(email) || cleanPhoneKey(extras?.phone);
    if (!primaryKey) return { success: false, error: "Missing lead identifier" };

    const res = await fetch("/api/crm/pipeline", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "saveNote",
        email: primaryKey,
        leadId: extras?.leadId,
        status: currentStatus,
        role,
        extras: { notes, appendNote: true, ...extras },
      }),
    });

    const data = await res.json().catch(() => ({}));
    if (res.ok && data.success) {
      window.dispatchEvent(new CustomEvent(PIPELINE_CHANGED_EVENT));
      return { success: true };
    }
    return { success: false, error: data.error || `Server responded with ${res.status}` };
  } catch (err: any) {
    console.error("Failed to save note via API:", err);
    return { success: false, error: err.message || "Network error. Please try again." };
  }
}

