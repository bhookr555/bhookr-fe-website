import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/server";
import { validatePriceInput } from "@/lib/pricing/diet-pricing";
import {
  PRICING_SETUP_RESPONSE,
  isPricingSetupMissing,
  requireCrmPricingAccess,
} from "@/lib/pricing/crm-pricing-server";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Ctx = { params: Promise<{ id: string }> };

/** PATCH /api/crm/pricing/:id — change the prices of one row. Audited per field. */
export async function PATCH(req: NextRequest, ctx: Ctx) {
  const access = await requireCrmPricingAccess(req, "write");
  if ("response" in access) return access.response;

  const { id } = await ctx.params;
  if (!UUID_RE.test(id)) return NextResponse.json({ success: false, error: "Invalid id" }, { status: 400 });

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ success: false, error: "Invalid JSON body" }, { status: 400 });
  }

  // Duration / diet / food identify the row and are not editable; reuse them for validation.
  const { data: current, error: readErr } = await supabaseAdmin
    .from("diet_prices")
    .select("duration, diet_type, food_preference")
    .eq("id", id)
    .maybeSingle();
  if (isPricingSetupMissing(readErr)) return NextResponse.json(PRICING_SETUP_RESPONSE, { status: 503 });
  if (readErr) return NextResponse.json({ success: false, error: readErr.message }, { status: 500 });
  if (!current) return NextResponse.json({ success: false, error: "Price not found" }, { status: 404 });

  const { errors, values } = validatePriceInput({
    duration: current.duration,
    dietType: current.diet_type,
    foodPreference: current.food_preference,
    breakfast: body.breakfast,
    lunch: body.lunch,
    dinner: body.dinner,
    threeMeal: body.threeMeal,
  });
  if (!values) {
    return NextResponse.json({ success: false, error: "Check the highlighted fields", errors }, { status: 400 });
  }

  const { data, error } = await supabaseAdmin.rpc("crm_save_diet_price", {
    p_id: id,
    p_duration: values.duration,
    p_diet_type: values.dietType,
    p_food_preference: values.foodPreference,
    p_breakfast: values.breakfast,
    p_lunch: values.lunch,
    p_dinner: values.dinner,
    p_three_meal: values.threeMeal,
    p_actor_email: access.actor.email,
    p_actor_role: access.actor.role,
  });

  if (isPricingSetupMissing(error)) return NextResponse.json(PRICING_SETUP_RESPONSE, { status: 503 });
  if (error?.code === "P0002") return NextResponse.json({ success: false, error: "Price not found" }, { status: 404 });
  if (error) return NextResponse.json({ success: false, error: error.message }, { status: 500 });

  return NextResponse.json({ success: true, result: data });
}

/** DELETE /api/crm/pricing/:id — stop selling this combination. Audited with the old values. */
export async function DELETE(req: NextRequest, ctx: Ctx) {
  const access = await requireCrmPricingAccess(req, "write");
  if ("response" in access) return access.response;

  const { id } = await ctx.params;
  if (!UUID_RE.test(id)) return NextResponse.json({ success: false, error: "Invalid id" }, { status: 400 });

  const { data, error } = await supabaseAdmin.rpc("crm_delete_diet_price", {
    p_id: id,
    p_actor_email: access.actor.email,
    p_actor_role: access.actor.role,
  });

  if (isPricingSetupMissing(error)) return NextResponse.json(PRICING_SETUP_RESPONSE, { status: 503 });
  if (error?.code === "P0002") return NextResponse.json({ success: false, error: "Price not found" }, { status: 404 });
  if (error) return NextResponse.json({ success: false, error: error.message }, { status: 500 });

  return NextResponse.json({ success: true, result: data });
}
