/**
 * Meta (Facebook / Instagram) Lead Ads — shared types for the CRM's separate
 * "Meta Leads" section. Client-safe (no secrets, no server imports).
 * Rows live in the `meta_leads` table, never in `leads`.
 */

export const META_LEAD_STATUSES = [
  { value: "new", label: "New", tone: "bg-sky-50 text-sky-800 border-sky-200" },
  { value: "contacted", label: "Contacted", tone: "bg-amber-50 text-amber-800 border-amber-200" },
  { value: "follow_up", label: "Follow-up", tone: "bg-violet-50 text-violet-800 border-violet-200" },
  { value: "interested", label: "Interested", tone: "bg-emerald-50 text-emerald-800 border-emerald-200" },
  { value: "converted", label: "Converted", tone: "bg-emerald-600 text-white border-emerald-600" },
  { value: "not_interested", label: "Not interested", tone: "bg-stone-100 text-stone-700 border-stone-200" },
  { value: "invalid", label: "Invalid / wrong no.", tone: "bg-rose-50 text-rose-800 border-rose-200" },
] as const;

export type MetaLeadStatus = (typeof META_LEAD_STATUSES)[number]["value"];

export const META_LEAD_STATUS_VALUES = META_LEAD_STATUSES.map((s) => s.value) as readonly string[];

export function metaStatusMeta(value: string | null | undefined) {
  return META_LEAD_STATUSES.find((s) => s.value === value) ?? META_LEAD_STATUSES[0];
}

export type MetaPlatform = "facebook" | "instagram";

export interface MetaLeadRow {
  id: string;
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
