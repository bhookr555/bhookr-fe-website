/** Shared types/labels for Lead logs (crm_lead_audit). Safe for client and server. */

export const LEAD_LOG_FIELDS = [
  "status",
  "plan_type",
  "amount",
  "payment_method",
  "note",
  "meta_notes",
  "lead_created",
] as const;

export type LeadLogField = (typeof LEAD_LOG_FIELDS)[number];

export const LEAD_LOG_FIELD_LABELS: Record<LeadLogField, string> = {
  status: "Status",
  plan_type: "Plan type",
  amount: "Amount paid",
  payment_method: "Payment method",
  note: "Note",
  meta_notes: "Meta lead notes",
  lead_created: "Lead added",
};

export interface LeadLogRow {
  id: number;
  created_at: string;
  lead_key: string;
  lead_id: string | null;
  lead_source: "website" | "meta" | "unknown" | null;
  lead_name: string | null;
  lead_email: string | null;
  lead_phone: string | null;
  action: "update" | "note_added" | "reset" | "created";
  field: LeadLogField;
  old_value: string | null;
  new_value: string | null;
  changed_by_email: string | null;
  changed_by_role: string | null;
  page: string | null;
}

export interface LeadLogsResponse {
  success: boolean;
  rows?: LeadLogRow[];
  total?: number;
  changers?: string[];
  error?: string;
  setupRequired?: boolean;
}
