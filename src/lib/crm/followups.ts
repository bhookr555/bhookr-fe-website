/** Followup reminders: shared types, dates and labels. Safe for client and server. */

/**
 * Roles that see everyone's followups. The super admin always does. Every other
 * role (tele-caller, auditor, custom roles) sees only its own.
 */
export const FOLLOWUP_SEE_ALL_ROLES: readonly string[] = ["system_admin", "admin", "sales_admin", "marketing_admin", "manager"];

export function canSeeAllFollowups(access: { role: string; isSuperAdmin: boolean }): boolean {
  return access.isSuperAdmin || FOLLOWUP_SEE_ALL_ROLES.includes(access.role);
}

type ModuleLevels = { permissions: { dashboard: string; meta: string } };

/** Anyone who works with leads (Sales Dashboard or Meta Leads) can open Followups. */
export function canOpenFollowups({ permissions: p }: ModuleLevels): boolean {
  return p.dashboard !== "none" || p.meta !== "none";
}

/** Rescheduling or closing needs "View & update" on one of those modules. */
export function canEditFollowups({ permissions: p }: ModuleLevels): boolean {
  return p.dashboard === "write" || p.meta === "write";
}

/** Statuses that ask for a reminder date. Moving a lead to any other status closes its reminders. */
export const REMINDER_STATUSES: readonly string[] = ["follow_up", "hot_prospect", "future_prospect"];

export function needsReminder(status: unknown): boolean {
  return typeof status === "string" && REMINDER_STATUSES.includes(status);
}

/** What the person picks when marking a lead with one of REMINDER_STATUSES. */
export interface FollowupInput {
  /** YYYY-MM-DD, India time. */
  dueDate: string;
  /** HH:MM, optional. */
  dueTime?: string | null;
  note?: string | null;
}

export interface FollowupRow {
  id: string;
  lead_key: string;
  lead_id: string | null;
  lead_code: string | null;
  lead_name: string | null;
  lead_email: string | null;
  lead_phone: string | null;
  lead_source: "website" | "meta" | "unknown" | null;
  due_date: string;
  due_time: string | null;
  note: string | null;
  status: "open" | "done" | "cancelled";
  created_by_email: string;
  created_by_name: string | null;
  created_by_role: string | null;
  created_at: string;
  closed_at: string | null;
}

export interface FollowupCounts {
  overdue: number;
  today: number;
  upcoming: number;
}

export interface FollowupsResponse {
  success: boolean;
  rows?: FollowupRow[];
  total?: number;
  counts?: FollowupCounts;
  /** True when the person sees everyone's followups. */
  seesAll?: boolean;
  /** People with followups, for the "Created by" filter (only when seesAll). */
  creators?: { email: string; name: string | null }[];
  error?: string;
  setupRequired?: boolean;
}

export interface FollowupAuditRow {
  id: number;
  created_at: string;
  action: "created" | "rescheduled" | "note_changed" | "completed" | "cancelled" | "reopened";
  old_due_date: string | null;
  old_due_time: string | null;
  new_due_date: string | null;
  new_due_time: string | null;
  note: string | null;
  reason: string | null;
  changed_by_email: string | null;
  changed_by_role: string | null;
}

export const FOLLOWUP_ACTION_LABELS: Record<FollowupAuditRow["action"], string> = {
  created: "Created",
  rescheduled: "Rescheduled",
  note_changed: "Note changed",
  completed: "Completed",
  cancelled: "Cancelled",
  reopened: "Reopened",
};

export const FOLLOWUPS_QUERY_KEY = ["crm", "followups"] as const;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Today in India as YYYY-MM-DD. */
export function istToday(): string {
  return new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
}

export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function isDay(v: unknown): v is string {
  if (typeof v !== "string" || !DATE_RE.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/** An error to show, or null when the date and time are fine. */
export function followupDateError(dueDate: unknown, dueTime?: unknown): string | null {
  if (!isDay(dueDate)) return "Choose a followup date";
  const today = istToday();
  if (dueDate < today) return "The followup date can't be in the past";
  if (dueDate > addDays(today, 366)) return "The followup date must be within a year";
  if (dueTime && (typeof dueTime !== "string" || !TIME_RE.test(dueTime))) return "Enter a valid time";
  return null;
}

/** "Mon, 22 Dec 2026", or Today / Tomorrow / Yesterday. */
export function formatDay(day: string, relative = true): string {
  if (relative) {
    const today = istToday();
    if (day === today) return "Today";
    if (day === addDays(today, 1)) return "Tomorrow";
    if (day === addDays(today, -1)) return "Yesterday";
  }
  return new Date(`${day}T00:00:00Z`).toLocaleDateString("en-IN", {
    timeZone: "UTC", weekday: "short", day: "numeric", month: "short", year: "numeric",
  });
}

/** "15:30[:00]" -> "3:30 pm" */
export function formatTime(time: string | null | undefined): string {
  if (!time) return "";
  const [h = 0, m = 0] = time.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
}
