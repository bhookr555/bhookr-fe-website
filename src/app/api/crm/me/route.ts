import { ACCESS_COOKIE, verifyAccessToken } from "@/lib/crm/tokens";
import { NextRequest, NextResponse } from "next/server";
import { getCrmAccess } from "@/lib/crm/access-server";

export const dynamic = "force-dynamic";

/**
 * GET /api/crm/me
 * The signed-in staff member's role and per-module permissions (from Supabase).
 * The sidebar, page guards and buttons use this.
 */
export async function GET(req: NextRequest) {
  const access = await getCrmAccess(req);
  if (!access) {
    return NextResponse.json({ success: false, error: "No CRM access" }, { status: 401 });
  }
  // When the access cookie expires, so the browser can refresh just before.
  const claims = await verifyAccessToken(req.cookies.get(ACCESS_COOKIE)?.value);
  return NextResponse.json(
    { success: true, access, accessExpiresAt: claims?.exp ?? null },
    { headers: { "Cache-Control": "private, no-store" } }
  );
}
