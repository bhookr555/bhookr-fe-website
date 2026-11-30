import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/server";
import { rowsToPricingTables } from "@/lib/pricing/diet-pricing";

export const dynamic = "force-dynamic";

/**
 * GET /api/pricing  (public)
 * Live diet prices for the subscribe page, in the same shape as the built-in
 * tables in src/constants/subscription.ts.
 *
 * { source: "db", tables }   prices managed in CRM → Prices
 * { source: "default" }      table missing/empty/unreachable: page keeps built-in prices
 */
export async function GET() {
  const { data, error } = await supabaseAdmin
    .from("diet_prices")
    .select("duration, diet_type, food_preference, breakfast, lunch, dinner, three_meal");

  if (error || !data || data.length === 0) {
    if (error) console.warn("[api/pricing] falling back to built-in prices:", error.message);
    return NextResponse.json(
      { source: "default" },
      { headers: { "Cache-Control": "public, max-age=0, s-maxage=30" } }
    );
  }

  return NextResponse.json(
    { source: "db", tables: rowsToPricingTables(data as Parameters<typeof rowsToPricingTables>[0]) },
    // CDN keeps it ≤60 s, so a CRM price change reaches customers within about a minute.
    { headers: { "Cache-Control": "public, max-age=0, s-maxage=60, stale-while-revalidate=300" } }
  );
}
