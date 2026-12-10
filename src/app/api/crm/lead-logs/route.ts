import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/server";
import { requireSystemAdmin } from "@/lib/crm/access-server";
import { LEAD_LOG_FIELDS, type LeadLogRow, type LeadLogsResponse } from "@/lib/crm/lead-logs";

export const dynamic = "force-dynamic";

const COLUMNS =
  "id, created_at, lead_key, lead_id, lead_source, lead_name, lead_email, lead_phone, action, field, old_value, new_value, changed_by_email, changed_by_role, page";

/** Characters that would break a PostgREST or() filter or act as LIKE wildcards. */
function cleanSearch(v: string): string {
  return v.replace(/[%_,()*\\:"']/g, " ").trim().slice(0, 100);
}

function isoDay(v: string | null, endOfDay: boolean): string | null {
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  // Dates are picked in India time.
  return `${v}T${endOfDay ? "23:59:59.999" : "00:00:00.000"}+05:30`;
}

/**
 * GET /api/crm/lead-logs?search=&field=&by=&source=&leadId=&from=&to=&page=&pageSize=
 * The lead audit trail (crm_lead_audit), newest first. System admin only.
 */
export async function GET(req: NextRequest) {
  const access = await requireSystemAdmin(req);
  if (access instanceof NextResponse) return access;

  const sp = req.nextUrl.searchParams;
  const page = Math.max(1, Number(sp.get("page")) || 1);
  const pageSize = Math.min(100, Math.max(10, Number(sp.get("pageSize")) || 25));
  const search = cleanSearch(sp.get("search") || "");
  const field = sp.get("field") || "";
  const by = (sp.get("by") || "").trim().toLowerCase();
  const source = sp.get("source") || "";
  const leadId = (sp.get("leadId") || "").trim();
  const from = isoDay(sp.get("from"), false);
  const to = isoDay(sp.get("to"), true);

  let q = supabaseAdmin.from("crm_lead_audit").select(COLUMNS, { count: "exact" });
  if (search) {
    const s = `%${search}%`;
    q = q.or(`lead_name.ilike.${s},lead_email.ilike.${s},lead_phone.ilike.${s},lead_key.ilike.${s}`);
  }
  if (field && (LEAD_LOG_FIELDS as readonly string[]).includes(field)) q = q.eq("field", field);
  if (by) q = q.eq("changed_by_email", by);
  if (source === "website" || source === "meta") q = q.eq("lead_source", source);
  if (leadId) q = q.or(`lead_id.eq.${cleanSearch(leadId)},lead_key.eq.${cleanSearch(leadId)}`);
  if (from) q = q.gte("created_at", from);
  if (to) q = q.lte("created_at", to);

  const offset = (page - 1) * pageSize;
  const { data, count, error } = await q
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(offset, offset + pageSize - 1);

  if (error) {
    const setupRequired = error.code === "PGRST205" || error.code === "42P01";
    return NextResponse.json(
      {
        success: false,
        setupRequired,
        error: setupRequired ? "Run supabase/migrations/20261210b_crm_lead_audit.sql, then refresh." : error.message,
      },
      { status: setupRequired ? 503 : 500 }
    );
  }

  // People who have made changes, for the "Changed by" filter.
  const { data: people } = await supabaseAdmin
    .from("crm_lead_audit")
    .select("changed_by_email")
    .not("changed_by_email", "is", null)
    .order("created_at", { ascending: false })
    .limit(2000);
  const changers = [...new Set((people ?? []).map((p) => String(p.changed_by_email)))].sort();

  const body: LeadLogsResponse = {
    success: true,
    rows: (data ?? []) as LeadLogRow[],
    total: count ?? 0,
    changers,
  };
  return NextResponse.json(body, { headers: { "Cache-Control": "private, no-store" } });
}
