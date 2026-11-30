import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/server";
import type { DietPriceAuditRow } from "@/lib/pricing/diet-pricing";
import {
  PRICING_SETUP_RESPONSE,
  isPricingSetupMissing,
  requireCrmPricingAccess,
} from "@/lib/pricing/crm-pricing-server";

export const dynamic = "force-dynamic";

const MAX_PAGE_SIZE = 100;

/**
 * GET /api/crm/pricing/audit?page=1&pageSize=10&action=update&dietType=salads&foodPreference=veg
 * Server-paginated price change history, newest first.
 */
export async function GET(req: NextRequest) {
  const access = await requireCrmPricingAccess(req, "read");
  if ("response" in access) return access.response;

  const params = req.nextUrl.searchParams;
  const page = Math.max(1, parseInt(params.get("page") || "1", 10) || 1);
  const pageSize = Math.min(MAX_PAGE_SIZE, Math.max(1, parseInt(params.get("pageSize") || "10", 10) || 10));
  const from = (page - 1) * pageSize;
  const priceId = params.get("priceId");
  const action = params.get("action");
  const duration = params.get("duration");

  let query = supabaseAdmin
    .from("diet_price_audit")
    .select("*", { count: "exact" })
    .order("created_at", { ascending: false })
    .range(from, from + pageSize - 1);

  if (priceId && /^[0-9a-f-]{36}$/i.test(priceId)) query = query.eq("price_id", priceId);
  if (action && ["create", "update", "delete"].includes(action)) query = query.eq("action", action);
  if (duration && ["monthly", "7_days"].includes(duration)) query = query.eq("duration", duration);
  const diet = params.get("dietType");
  const food = params.get("foodPreference");
  if (diet && /^[a-z_]{1,40}$/.test(diet)) query = query.eq("diet_type", diet);
  if (food && /^[a-z_]{1,40}$/.test(food)) query = query.eq("food_preference", food);

  const { data, error, count } = await query;
  if (isPricingSetupMissing(error)) return NextResponse.json(PRICING_SETUP_RESPONSE, { status: 503 });
  if (error) return NextResponse.json({ success: false, error: error.message }, { status: 500 });

  return NextResponse.json({
    success: true,
    rows: (data ?? []) as DietPriceAuditRow[],
    total: count ?? 0,
    page,
    pageSize,
  });
}
