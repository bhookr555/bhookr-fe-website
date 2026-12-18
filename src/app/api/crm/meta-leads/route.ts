import { requireCrmModule } from "@/lib/crm/access-server";
import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/server";
import { META_LEAD_STATUS_VALUES, type MetaLeadsSummary } from "@/lib/crm/meta-leads";

export const dynamic = "force-dynamic";

const MAX_PAGE_SIZE = 100;

function isMissingTable(err: { code?: string } | null): boolean {
  return Boolean(err && (err.code === "PGRST205" || err.code === "42P01"));
}

const SETUP_RESPONSE = {
  success: false,
  setupRequired: true,
  error: "The meta_leads table doesn't exist yet. Run supabase/migrations/20261120_meta_lead_ads.sql in the Supabase SQL editor.",
};

/** Midnight today in India, as ISO. */
function istMidnightIso(): string {
  const now = new Date();
  const ist = new Date(now.getTime() + 5.5 * 3600 * 1000);
  ist.setUTCHours(0, 0, 0, 0);
  return new Date(ist.getTime() - 5.5 * 3600 * 1000).toISOString();
}

/**
 * GET /api/crm/meta-leads?page=1&pageSize=25&search=&platform=instagram&form=<id>&status=new&campaign=<slug>&from=&to=
 * Facebook / Instagram Lead Ads leads (table meta_leads) with summary stats.
 */
export async function GET(req: NextRequest) {
  const access = await requireCrmModule(req, "meta", "read");
  if (access instanceof NextResponse) return access;
  const auth = { authorized: true, role: access.role, email: access.email };

  const p = new URL(req.url).searchParams;
  const page = Math.max(1, parseInt(p.get("page") || "1", 10) || 1);
  const pageSize = Math.min(MAX_PAGE_SIZE, Math.max(1, parseInt(p.get("pageSize") || "25", 10) || 25));
  const search = (p.get("search") || "").replace(/[%,()*\\]/g, " ").trim();
  const platform = p.get("platform");
  const form = p.get("form");
  const status = p.get("status");
  const campaign = p.get("campaign");
  const from = p.get("from");
  const to = p.get("to");
  const offset = (page - 1) * pageSize;

  let query = supabaseAdmin
    .from("meta_leads")
    .select("*", { count: "exact" })
    .eq("sync_status", "processed")
    .order("meta_created_at", { ascending: false, nullsFirst: false })
    .range(offset, offset + pageSize - 1);

  if (search) {
    const digits = search.replace(/\D/g, "");
    const ors = [`name.ilike.%${search}%`, `email.ilike.%${search}%`, `city.ilike.%${search}%`, `campaign_name.ilike.%${search}%`, `lead_code.ilike.%${search}%`];
    if (digits.length >= 3) ors.push(`phone.ilike.%${digits}%`);
    query = query.or(ors.join(","));
  }
  if (platform === "facebook" || platform === "instagram") query = query.eq("platform", platform);
  if (form) query = query.eq("form_id", form);
  if (status && META_LEAD_STATUS_VALUES.includes(status)) query = query.eq("crm_status", status);
  if (campaign) query = query.eq("utm_campaign", campaign);
  if (from && !Number.isNaN(Date.parse(from))) query = query.gte("meta_created_at", new Date(from).toISOString());
  if (to && !Number.isNaN(Date.parse(to))) query = query.lte("meta_created_at", new Date(to).toISOString());

  const [list, all, failed] = await Promise.all([
    query,
    // Light columns only, for the summary cards and filter options.
    supabaseAdmin
      .from("meta_leads")
      .select("platform, crm_status, form_id, form_name, campaign_name, utm_campaign, meta_created_at")
      .eq("sync_status", "processed")
      .limit(20000),
    supabaseAdmin
      .from("meta_leads")
      .select("id", { count: "exact", head: true })
      .eq("sync_status", "failed"),
  ]);

  if (isMissingTable(list.error)) return NextResponse.json(SETUP_RESPONSE, { status: 503 });
  if (list.error || all.error) {
    return NextResponse.json({ success: false, error: (list.error || all.error)?.message }, { status: 500 });
  }

  const todayIso = istMidnightIso();
  const weekIso = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString();
  const summary: MetaLeadsSummary = {
    total: 0, today: 0, last7Days: 0, facebook: 0, instagram: 0,
    byStatus: {}, forms: [], campaigns: [], failed: failed.count ?? 0, lastReceivedAt: null,
  };
  const forms = new Map<string, { id: string; name: string; count: number }>();
  const campaigns = new Map<string, { name: string; count: number }>();

  for (const r of all.data ?? []) {
    summary.total++;
    const at = r.meta_created_at as string | null;
    if (at) {
      if (at >= todayIso) summary.today++;
      if (at >= weekIso) summary.last7Days++;
      if (!summary.lastReceivedAt || at > summary.lastReceivedAt) summary.lastReceivedAt = at;
    }
    if (r.platform === "instagram") summary.instagram++;
    else summary.facebook++;
    summary.byStatus[r.crm_status] = (summary.byStatus[r.crm_status] ?? 0) + 1;
    if (r.form_id) {
      const f = forms.get(r.form_id) ?? { id: r.form_id, name: r.form_name || r.form_id, count: 0 };
      f.count++;
      forms.set(r.form_id, f);
    }
    if (r.utm_campaign) {
      const c = campaigns.get(r.utm_campaign) ?? { name: r.utm_campaign, count: 0 };
      c.count++;
      campaigns.set(r.utm_campaign, c);
    }
  }
  summary.forms = [...forms.values()].sort((a, b) => b.count - a.count);
  summary.campaigns = [...campaigns.values()].sort((a, b) => b.count - a.count);

  return NextResponse.json({ success: true, rows: list.data ?? [], total: list.count ?? 0, summary });
}
