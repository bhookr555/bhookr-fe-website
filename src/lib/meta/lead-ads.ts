/**
 * Meta (Facebook + Instagram) Lead Ads → BHOOKR leads.
 *
 * Flow:
 *   1. Meta calls our webhook with a `leadgen` change (only IDs, no answers).
 *   2. We store it in `meta_leads` (idempotent on leadgen_id).
 *   3. We fetch the answers + campaign/ad set/ad from the Graph API and fill
 *      in the same row, with clean UTMs (facebook|instagram / paid_social).
 *   4. The CRM shows them in their own "Meta Leads" section. They are never
 *      written to `leads`, so the Sales Dashboard and reports are unaffected.
 *
 * A cron job (syncMetaLeads) retries failures and back-fills anything a
 * webhook missed by reading recent leads straight from each lead form.
 *
 * Server-only: uses the Supabase service role and Meta secrets.
 */
import crypto from "node:crypto";
import { supabaseAdmin } from "@/lib/supabase/server";
import { normalizeEmail, normalizePhone } from "@/lib/crm/leads-aggregator";
import { toUtmSlug } from "@/lib/crm/utm";

// ── Config ────────────────────────────────────────────────────────────────────

const GRAPH_BASE = "https://graph.facebook.com";
const MAX_ATTEMPTS = 5;
/** A row stuck in 'processing' longer than this is assumed crashed and retried. */
const STALE_PROCESSING_MS = 15 * 60 * 1000;

const LEAD_FIELDS = [
  "id",
  "created_time",
  "field_data",
  "ad_id",
  "ad_name",
  "adset_id",
  "adset_name",
  "campaign_id",
  "campaign_name",
  "form_id",
  "platform",
  "is_organic",
].join(",");

export interface MetaConfig {
  appSecret: string;
  verifyToken: string;
  pageAccessToken: string;
  pageId: string;
  graphVersion: string;
}

export function getMetaConfig(): MetaConfig {
  return {
    appSecret: process.env.META_APP_SECRET || "",
    verifyToken: process.env.META_VERIFY_TOKEN || "",
    pageAccessToken: process.env.META_PAGE_ACCESS_TOKEN || "",
    pageId: process.env.META_PAGE_ID || "",
    graphVersion: process.env.META_GRAPH_VERSION || "v23.0",
  };
}

// ── Webhook helpers ───────────────────────────────────────────────────────────

/** Verifies Meta's `X-Hub-Signature-256: sha256=<hex>` header against the raw body. */
export function verifyMetaSignature(rawBody: string, header: string | null, appSecret: string): boolean {
  if (!header || !appSecret || !header.startsWith("sha256=")) return false;
  const expected = crypto.createHmac("sha256", appSecret).update(rawBody, "utf8").digest("hex");
  const received = header.slice("sha256=".length);
  if (received.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(received, "hex"), Buffer.from(expected, "hex"));
}

export interface LeadgenChange {
  leadgen_id: string;
  page_id?: string;
  form_id?: string;
  ad_id?: string;
  adgroup_id?: string;
  created_time?: number;
}

/** Pulls every `leadgen` change out of a webhook payload. */
export function extractLeadgenChanges(payload: unknown): LeadgenChange[] {
  const out: LeadgenChange[] = [];
  const p = payload as { object?: string; entry?: { changes?: { field?: string; value?: Record<string, unknown> }[] }[] };
  if (!p || p.object !== "page" || !Array.isArray(p.entry)) return out;
  for (const entry of p.entry) {
    for (const change of entry.changes ?? []) {
      const v = change.value;
      if (change.field !== "leadgen" || !v || !v.leadgen_id) continue;
      out.push({
        leadgen_id: String(v.leadgen_id),
        page_id: v.page_id ? String(v.page_id) : undefined,
        form_id: v.form_id ? String(v.form_id) : undefined,
        ad_id: v.ad_id ? String(v.ad_id) : undefined,
        adgroup_id: v.adgroup_id ? String(v.adgroup_id) : undefined,
        created_time: typeof v.created_time === "number" ? v.created_time : undefined,
      });
    }
  }
  return out;
}

// ── Graph API ─────────────────────────────────────────────────────────────────

export interface MetaFieldData {
  name: string;
  values: string[];
}

export interface MetaLead {
  id: string;
  created_time?: string;
  field_data?: MetaFieldData[];
  ad_id?: string;
  ad_name?: string;
  adset_id?: string;
  adset_name?: string;
  campaign_id?: string;
  campaign_name?: string;
  form_id?: string;
  platform?: string;
  is_organic?: boolean;
}

export class MetaGraphError extends Error {
  constructor(message: string, readonly code?: number) {
    super(message);
    this.name = "MetaGraphError";
  }
}

async function graphGet<T>(pathOrUrl: string, params: Record<string, string> = {}): Promise<T> {
  const cfg = getMetaConfig();
  if (!cfg.pageAccessToken) throw new MetaGraphError("META_PAGE_ACCESS_TOKEN is not set");

  const url = pathOrUrl.startsWith("https://")
    ? new URL(pathOrUrl) // paging.next links already carry the token
    : new URL(`${GRAPH_BASE}/${cfg.graphVersion}/${pathOrUrl.replace(/^\//, "")}`);
  if (!pathOrUrl.startsWith("https://")) {
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    url.searchParams.set("access_token", cfg.pageAccessToken);
    if (cfg.appSecret) {
      // appsecret_proof: proves the call comes from our server, not a leaked token.
      url.searchParams.set(
        "appsecret_proof",
        crypto.createHmac("sha256", cfg.appSecret).update(cfg.pageAccessToken).digest("hex")
      );
    }
  }

  const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(10_000) });
  const body = (await res.json().catch(() => ({}))) as { error?: { message?: string; code?: number } } & T;
  if (!res.ok || body.error) {
    throw new MetaGraphError(body.error?.message || `Graph API returned ${res.status}`, body.error?.code);
  }
  return body;
}

export function fetchMetaLead(leadgenId: string): Promise<MetaLead> {
  return graphGet<MetaLead>(leadgenId, { fields: LEAD_FIELDS });
}

const formNameCache = new Map<string, string>();
async function fetchFormName(formId: string | undefined): Promise<string | null> {
  if (!formId) return null;
  if (formNameCache.has(formId)) return formNameCache.get(formId) ?? null;
  try {
    const form = await graphGet<{ name?: string }>(formId, { fields: "name" });
    const name = form.name ?? "";
    formNameCache.set(formId, name);
    return name || null;
  } catch {
    return null; // form name is cosmetic; never fail the lead over it
  }
}

// ── Field mapping ─────────────────────────────────────────────────────────────

export interface MappedMetaLead {
  name: string;
  email: string;
  phone: string;
  city: string | null;
  state: string | null;
  pinCode: string | null;
  address: string | null;
  age: number | null;
  gender: string | null;
  goal: string | null;
  diet: string | null;
  foodPreference: string | null;
  plan: string | null;
  subscriptionType: string | null;
}

/**
 * Meta keys standard questions (full_name, phone_number, email, city, …) and
 * turns custom questions into snake_case of the question text, e.g.
 * "What is your fitness goal?" → "what_is_your_fitness_goal?".
 * We match by keyword so the marketing team can word questions freely.
 * Anything unmatched is still kept in meta_lead_events.field_data.
 */
const FIELD_RULES: { target: keyof MappedMetaLead; test: RegExp }[] = [
  { target: "name", test: /^(full_?name|name)$/ },
  { target: "email", test: /e-?mail/ },
  { target: "phone", test: /phone|mobile|whatsapp|contact_?number/ },
  { target: "pinCode", test: /zip|post_?code|pin_?code|pincode/ },
  { target: "city", test: /^city$|which_city|your_city|location/ },
  { target: "state", test: /^state$|province/ },
  { target: "address", test: /address|street/ },
  { target: "age", test: /^age$|your_age|date_of_birth|dob/ },
  { target: "gender", test: /gender|^sex$/ },
  { target: "goal", test: /goal|objective|looking_for/ },
  { target: "foodPreference", test: /veg|food_?pref|preference/ },
  { target: "diet", test: /diet|meal_?type/ },
  { target: "subscriptionType", test: /duration|how_long|subscription/ },
  { target: "plan", test: /plan|meals_per_day|package/ },
];

/** Typed by the person: keep exactly as entered (emails can contain "_"). */
const FREE_TEXT = new Set<keyof MappedMetaLead>(["name", "email", "phone", "address", "pinCode", "city", "state"]);

function ageFrom(value: string): number | null {
  const n = parseInt(value, 10);
  if (!Number.isNaN(n) && n > 0 && n < 120 && !/[-/]/.test(value)) return n;
  const d = new Date(value); // date_of_birth
  if (Number.isNaN(d.getTime())) return null;
  const years = Math.floor((Date.now() - d.getTime()) / (365.25 * 24 * 3600 * 1000));
  return years > 0 && years < 120 ? years : null;
}

export function mapMetaFields(fields: MetaFieldData[] = []): MappedMetaLead {
  const out: MappedMetaLead = {
    name: "", email: "", phone: "", city: null, state: null, pinCode: null, address: null,
    age: null, gender: null, goal: null, diet: null, foodPreference: null, plan: null, subscriptionType: null,
  };
  let firstName = "";
  let lastName = "";

  for (const f of fields) {
    const key = String(f.name || "").toLowerCase();
    const value = (f.values ?? []).map((v) => String(v).trim()).filter(Boolean).join(", ");
    if (!value) continue;
    if (key === "first_name") { firstName = value; continue; }
    if (key === "last_name") { lastName = value; continue; }

    const rule = FIELD_RULES.find((r) => r.test.test(key));
    if (!rule || out[rule.target]) continue; // first match wins
    if (rule.target === "age") out.age = ageFrom(value);
    else if (FREE_TEXT.has(rule.target)) (out as unknown as Record<string, string>)[rule.target] = value;
    // Multiple-choice answers come back as slugs ("weight_loss") → "weight loss".
    else (out as unknown as Record<string, string>)[rule.target] = value.replace(/_/g, " ");
  }

  if (!out.name) out.name = [firstName, lastName].filter(Boolean).join(" ");
  out.email = normalizeEmail(out.email);
  out.phone = normalizePhone(out.phone);
  return out;
}

export function platformOf(raw: string | undefined | null): "facebook" | "instagram" {
  const p = String(raw || "").toLowerCase();
  return p === "ig" || p.includes("insta") ? "instagram" : "facebook";
}

function parseMetaTime(value: string | number | undefined): string | null {
  if (value === undefined || value === null || value === "") return null;
  const d =
    typeof value === "number"
      ? new Date(value * 1000)
      : new Date(String(value).replace(/([+-]\d{2})(\d{2})$/, "$1:$2")); // +0000 → +00:00
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

// ── UTMs ──────────────────────────────────────────────────────────────────────

export interface MetaUtm {
  utm_source: "facebook" | "instagram";
  utm_medium: "paid_social" | "organic";
  utm_campaign: string | null;
  utm_term: string | null;
  utm_content: string | null;
}

/** Clean, lowercase UTM fields for a Meta lead (campaign → ad set → ad). */
export function metaUtmOf(lead: MetaLead, formName: string | null): MetaUtm {
  const slug = (v: string | null | undefined) => (v ? toUtmSlug(v) || null : null);
  return {
    utm_source: platformOf(lead.platform),
    utm_medium: lead.is_organic ? "organic" : "paid_social",
    utm_campaign: slug(lead.campaign_name) ?? slug(formName),
    utm_term: slug(lead.adset_name),
    utm_content: slug(lead.ad_name),
  };
}

// ── Persistence (table: meta_leads, never `leads`) ────────────────────────────

type MetaLeadInsert = {
  leadgen_id: string;
  page_id?: string | null;
  form_id?: string | null;
  ad_id?: string | null;
  adset_id?: string | null;
  meta_created_at?: string | null;
  received_via: "webhook" | "backfill";
};

/** Stores the raw webhook event. Duplicate deliveries are ignored. */
export async function recordMetaLeadEvents(changes: LeadgenChange[], via: "webhook" | "backfill") {
  if (changes.length === 0) return;
  const rows: MetaLeadInsert[] = changes.map((c) => ({
    leadgen_id: c.leadgen_id,
    page_id: c.page_id ?? null,
    form_id: c.form_id ?? null,
    ad_id: c.ad_id ?? null,
    adset_id: c.adgroup_id ?? null,
    meta_created_at: parseMetaTime(c.created_time),
    received_via: via,
  }));
  const { error } = await supabaseAdmin
    .from("meta_leads")
    .upsert(rows, { onConflict: "leadgen_id", ignoreDuplicates: true });
  if (error) throw new Error(`meta_leads insert failed: ${error.message}`);
}

/**
 * Claims the row so a webhook and the cron never process it at the same time.
 * The attempt is counted when claiming, so a crash mid-way still uses up one
 * of the MAX_ATTEMPTS tries instead of retrying forever.
 */
async function claimMetaLead(leadgenId: string): Promise<{ claimed: boolean; error?: string }> {
  const { data: row, error } = await supabaseAdmin
    .from("meta_leads")
    .select("sync_status, sync_attempts, updated_at")
    .eq("leadgen_id", leadgenId)
    .maybeSingle();
  if (error) return { claimed: false, error: error.message };
  if (!row) return { claimed: false, error: "event not recorded" };

  const attempts = Number(row.sync_attempts ?? 0);
  const stale = row.sync_status === "processing" && Date.parse(row.updated_at) < Date.now() - STALE_PROCESSING_MS;
  const claimable = attempts < MAX_ATTEMPTS && (row.sync_status === "received" || row.sync_status === "failed" || stale);
  if (!claimable) return { claimed: false };

  // Optimistic lock: only succeeds if nobody changed the row since we read it.
  const { data: won, error: claimErr } = await supabaseAdmin
    .from("meta_leads")
    .update({ sync_status: "processing", sync_attempts: attempts + 1 })
    .eq("leadgen_id", leadgenId)
    .eq("sync_status", row.sync_status)
    .eq("sync_attempts", attempts)
    .select("id")
    .maybeSingle();
  if (claimErr) return { claimed: false, error: claimErr.message };
  return { claimed: Boolean(won) };
}

/**
 * Fetches the answers from Meta and fills in the meta_leads row. Only touches
 * Meta/sync columns, never the sales team's crm_* columns. Never throws.
 */
export async function processMetaLeadEvent(
  leadgenId: string,
  prefetched?: MetaLead
): Promise<{ leadgenId: string; ok: boolean; skipped?: boolean; error?: string }> {
  const claim = await claimMetaLead(leadgenId);
  if (claim.error) return { leadgenId, ok: false, error: claim.error };
  if (!claim.claimed) return { leadgenId, ok: true, skipped: true }; // done / in progress / gave up

  try {
    const lead = prefetched?.field_data ? prefetched : await fetchMetaLead(leadgenId);
    const formName = await fetchFormName(lead.form_id);
    const m = mapMetaFields(lead.field_data);
    const utm = metaUtmOf(lead, formName);

    const { error } = await supabaseAdmin
      .from("meta_leads")
      .update({
        form_id: lead.form_id ?? null,
        form_name: formName,
        ad_id: lead.ad_id ?? null,
        ad_name: lead.ad_name ?? null,
        adset_id: lead.adset_id ?? null,
        adset_name: lead.adset_name ?? null,
        campaign_id: lead.campaign_id ?? null,
        campaign_name: lead.campaign_name ?? null,
        platform: utm.utm_source,
        is_organic: lead.is_organic ?? null,
        meta_created_at: parseMetaTime(lead.created_time),
        ...utm,
        field_data: lead.field_data ?? null,
        name: m.name || null,
        phone: m.phone || null,
        email: m.email || null,
        city: m.city,
        state: m.state,
        pin_code: m.pinCode,
        address: m.address,
        age: m.age,
        gender: m.gender,
        goal: m.goal,
        diet: m.diet,
        food_preference: m.foodPreference,
        plan: m.plan,
        subscription_type: m.subscriptionType,
        sync_status: "processed",
        sync_error: null,
        processed_at: new Date().toISOString(),
      })
      .eq("leadgen_id", leadgenId);
    if (error) throw new Error(`meta_leads update failed: ${error.message}`);

    return { leadgenId, ok: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await supabaseAdmin
      .from("meta_leads")
      .update({ sync_status: "failed", sync_error: message.slice(0, 1000) })
      .eq("leadgen_id", leadgenId);
    console.error(`[meta-leads] ${leadgenId} failed:`, message);
    return { leadgenId, ok: false, error: message };
  }
}

// ── Cron: retry + back-fill ───────────────────────────────────────────────────

interface Paged<T> {
  data?: T[];
  paging?: { next?: string };
}

/**
 * 1. Re-processes rows that failed or got stuck.
 * 2. Reads leads created in the last `sinceHours` from every lead form on the
 *    page and stores any we never received by webhook.
 */
export async function syncMetaLeads({ sinceHours = 48 }: { sinceHours?: number } = {}) {
  const cfg = getMetaConfig();
  const summary = { retried: 0, backfilled: 0, processed: 0, failed: 0, forms: 0, errors: [] as string[] };

  // 1. Retry
  const { data: pending } = await supabaseAdmin
    .from("meta_leads")
    .select("leadgen_id")
    .in("sync_status", ["received", "failed", "processing"])
    .lt("sync_attempts", MAX_ATTEMPTS)
    .order("created_at", { ascending: true })
    .limit(200);
  for (const row of pending ?? []) {
    summary.retried++;
    const r = await processMetaLeadEvent(String(row.leadgen_id));
    if (r.ok && !r.skipped) summary.processed++;
    else if (!r.ok) summary.failed++;
  }

  // 2. Back-fill
  if (!cfg.pageId || !cfg.pageAccessToken) {
    summary.errors.push("Back-fill skipped: META_PAGE_ID / META_PAGE_ACCESS_TOKEN not set");
    return summary;
  }

  const since = Math.floor((Date.now() - sinceHours * 3600 * 1000) / 1000);
  const forms: { id: string }[] = [];
  let formsPage: Paged<{ id: string }> | null = await graphGet<Paged<{ id: string }>>(`${cfg.pageId}/leadgen_forms`, {
    fields: "id,name,status",
    limit: "100",
  });
  while (formsPage) {
    forms.push(...(formsPage.data ?? []));
    formsPage = formsPage.paging?.next ? await graphGet<Paged<{ id: string }>>(formsPage.paging.next) : null;
  }
  summary.forms = forms.length;

  for (const form of forms) {
    try {
      let page: Paged<MetaLead> | null = await graphGet<Paged<MetaLead>>(`${form.id}/leads`, {
        fields: LEAD_FIELDS,
        limit: "100",
        filtering: JSON.stringify([{ field: "time_created", operator: "GREATER_THAN", value: since }]),
      });
      while (page) {
        const leads = page.data ?? [];
        if (leads.length > 0) {
          const ids = leads.map((l) => l.id);
          const { data: known } = await supabaseAdmin.from("meta_leads").select("leadgen_id").in("leadgen_id", ids);
          const knownIds = new Set((known ?? []).map((k) => String(k.leadgen_id)));
          const missing = leads.filter((l) => !knownIds.has(l.id));

          await recordMetaLeadEvents(
            missing.map((l) => ({
              leadgen_id: l.id,
              page_id: cfg.pageId,
              form_id: l.form_id ?? form.id,
              ad_id: l.ad_id,
              adgroup_id: l.adset_id,
            })),
            "backfill"
          );
          for (const l of missing) {
            summary.backfilled++;
            const r = await processMetaLeadEvent(l.id, { ...l, form_id: l.form_id ?? form.id });
            if (r.ok && !r.skipped) summary.processed++;
            else if (!r.ok) summary.failed++;
          }
        }
        page = page.paging?.next ? await graphGet<Paged<MetaLead>>(page.paging.next) : null;
      }
    } catch (err) {
      summary.errors.push(`form ${form.id}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  return summary;
}
