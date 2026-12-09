/**
 * Server-only helpers for the CRM price management API.
 */
import { NextRequest, NextResponse } from "next/server";
import { requireCrmModule } from "@/lib/crm/access-server";

export type CrmActor = { role: string; email: string | null; canEdit: boolean };

/** Prices module: "View" to read, "View & update" to change (set per role in People). */
export async function requireCrmPricingAccess(
  req: NextRequest,
  mode: "read" | "write"
): Promise<{ actor: CrmActor } | { response: NextResponse }> {
  const access = await requireCrmModule(req, "pricing", mode);
  if (access instanceof NextResponse) return { response: access };
  return {
    actor: { role: access.role, email: access.email || null, canEdit: access.permissions.pricing === "write" },
  };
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
