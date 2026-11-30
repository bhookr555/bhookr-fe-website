/**
 * Server-only helpers for the CRM price management API.
 */
import { NextRequest, NextResponse } from "next/server";
import { authorizeCrmStaff } from "@/lib/api-auth";

/** Only admins may change prices. Everyone else with CRM access can view. */
export const PRICE_WRITE_ROLES = new Set(["admin"]);

export type CrmActor = { role: string; email: string | null };

export async function requireCrmPricingAccess(
  req: NextRequest,
  mode: "read" | "write"
): Promise<{ actor: CrmActor } | { response: NextResponse }> {
  const auth = await authorizeCrmStaff(req);
  if (!auth.authorized || !auth.role) {
    return { response: NextResponse.json({ success: false, error: auth.error || "Forbidden" }, { status: 403 }) };
  }
  if (mode === "write" && !PRICE_WRITE_ROLES.has(auth.role)) {
    return {
      response: NextResponse.json(
        { success: false, error: "Only admins can change prices." },
        { status: 403 }
      ),
    };
  }
  return { actor: { role: auth.role, email: auth.email ?? null } };
}

/** PostgREST / Postgres error codes when the migration has not been run yet. */
export function isPricingSetupMissing(err: { code?: string } | null): boolean {
  return Boolean(err && (err.code === "PGRST205" || err.code === "42P01" || err.code === "PGRST202" || err.code === "42883"));
}

export const PRICING_SETUP_RESPONSE = {
  success: false,
  setupRequired: true,
  error:
    "Price management isn't set up yet. Run supabase/migrations/20261128_diet_prices.sql in the Supabase SQL editor.",
};
