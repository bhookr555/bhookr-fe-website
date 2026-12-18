/**
 * Meta (Facebook / Instagram) Lead Ads — shared types for the CRM's separate
 * "Meta Leads" section. Client-safe (no secrets, no server imports).
 * Rows live in the `meta_leads` table, never in `leads`.
 */
import {
  PIPELINE_STATUSES,
  PIPELINE_STATUS_VALUES,
  normalizeSheetStatus,
  type PipelineStatus,
} from "@/lib/crm/pipeline";

/**
 * Same statuses as the Sales Dashboard (see PIPELINE_STATUSES), so a lead reads
 * the same on both pages.
 */
export const META_LEAD_STATUSES = PIPELINE_STATUSES.map((s) => ({ value: s.value, label: s.label, tone: s.pill }));

export type MetaLeadStatus = PipelineStatus;

export const META_LEAD_STATUS_VALUES = PIPELINE_STATUS_VALUES;

export function metaStatusMeta(value: string | null | undefined) {
  const key = normalizeSheetStatus(value) ?? "new";
  return META_LEAD_STATUSES.find((s) => s.value === key) ?? META_LEAD_STATUSES.find((s) => s.value === "new")!;
}

export type MetaPlatform = "facebook" | "instagram";

export interface MetaLeadRow {
  id: string;
  /** Readable id, e.g. BHK-M-261218-00123. */
  lead_code: string | null;
  leadgen_id: string;
  form_id: string | null;
  form_name: string | null;
  ad_id: string | null;
  ad_name: string | null;
  adset_id: string | null;
  adset_name: string | null;
  campaign_id: string | null;
  campaign_name: string | null;
  platform: MetaPlatform | null;
  is_organic: boolean | null;
  meta_created_at: string | null;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  utm_term: string | null;
  utm_content: string | null;
  field_data: { name: string; values: string[] }[] | null;
  name: string | null;
  phone: string | null;
  email: string | null;
  city: string | null;
  state: string | null;
  pin_code: string | null;
  address: string | null;
  age: number | null;
  gender: string | null;
  goal: string | null;
  diet: string | null;
  food_preference: string | null;
  plan: string | null;
  subscription_type: string | null;
  crm_status: MetaLeadStatus;
  crm_notes: string | null;
  crm_updated_by: string | null;
  crm_updated_at: string | null;
  received_via: "webhook" | "backfill";
  created_at: string;
}

export interface MetaLeadsSummary {
  total: number;
  today: number;
  last7Days: number;
  facebook: number;
  instagram: number;
  byStatus: Record<string, number>;
  forms: { id: string; name: string; count: number }[];
  campaigns: { name: string; count: number }[];
  /** Leads Meta sent that we couldn't fetch yet (token/permission problems). */
  failed: number;
  lastReceivedAt: string | null;
}

export interface MetaLeadsListResponse {
  success: boolean;
  rows?: MetaLeadRow[];
  total?: number;
  summary?: MetaLeadsSummary;
  error?: string;
  setupRequired?: boolean;
}

/** Full UTM-tagged link equivalent, for display and copying. */
export function metaUtmString(row: Pick<MetaLeadRow, "utm_source" | "utm_medium" | "utm_campaign" | "utm_term" | "utm_content">): string {
  return [
    ["utm_source", row.utm_source],
    ["utm_medium", row.utm_medium],
    ["utm_campaign", row.utm_campaign],
    ["utm_term", row.utm_term],
    ["utm_content", row.utm_content],
  ]
    .filter(([, v]) => v)
    .map(([k, v]) => `${k}=${v}`)
    .join("&");
}

/** "what_is_your_fitness_goal?" → "What is your fitness goal?" */
export function questionLabel(key: string): string {
  const k = key.replace(/_/g, " ").trim();
  return k.charAt(0).toUpperCase() + k.slice(1);
}
