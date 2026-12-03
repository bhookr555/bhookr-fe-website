import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/server";
import { validatePriceInput, type DietPriceRow } from "@/lib/pricing/diet-pricing";
import {
  PRICING_SETUP_RESPONSE,
  isPricingSetupMissing,
  requireCrmPricingAccess,
} from "@/lib/pricing/crm-pricing-server";

export const dynamic = "force-dynamic";

/** GET /api/crm/pricing — every price row (at most 48: 2 durations × 6 diets × 4 preferences). */
export async function GET(req: NextRequest) {
  const access = await requireCrmPricingAccess(req, "read");
  if ("response" in access) return access.response;

  const { data, error } = await supabaseAdmin
    .from("diet_prices")
    .select("*")
    .order("duration", { ascending: true })
    .order("diet_type", { ascending: true })
    .order("food_preference", { ascending: true });

  if (isPricingSetupMissing(error)) return NextResponse.json(PRICING_SETUP_RESPONSE, { status: 503 });
  if (error) return NextResponse.json({ success: false, error: error.message }, { status: 500 });

  return NextResponse.json({
    success: true,
    rows: (data ?? []) as DietPriceRow[],
    canEdit: access.actor.role === "admin",
  });
}

/** POST /api/crm/pricing — add a price for a duration × diet × food combination. */
export async function POST(req: NextRequest) {
  const access = await requireCrmPricingAccess(req, "write");
  if ("response" in access) return access.response;

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ success: false, error: "Invalid JSON body" }, { status: 400 });
  }

  const { errors, values } = validatePriceInput({
    duration: String(body.duration ?? ""),
    dietType: String(body.dietType ?? ""),
    foodPreference: String(body.foodPreference ?? ""),
    breakfast: body.breakfast,
    lunch: body.lunch,
    dinner: body.dinner,
    threeMeal: body.threeMeal,
  });
  if (!values) {
    return NextResponse.json({ success: false, error: "Check the highlighted fields", errors }, { status: 400 });
  }

  const { data, error } = await supabaseAdmin.rpc("crm_save_diet_price", {
    p_id: null,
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
  if (error?.code === "23505") {
    return NextResponse.json(
      {
        success: false,
        error: "A price for this duration, diet and food preference already exists. Edit that row instead.",
        errors: { foodPreference: "Already has a price" },
      },
      { status: 409 }
    );
  }
  if (error) return NextResponse.json({ success: false, error: error.message }, { status: 500 });

  return NextResponse.json({ success: true, result: data }, { status: 201 });
}
