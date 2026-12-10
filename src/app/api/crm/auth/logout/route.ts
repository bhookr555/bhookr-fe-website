import { NextRequest, NextResponse } from "next/server";
import { clearAuthCookies, revokeSession, sessionIdFromRequest } from "@/lib/crm/session-server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * POST /api/crm/auth/logout
 * Revokes this device's session (the refresh token stops working immediately)
 * and clears both cookies.
 */
export async function POST(req: NextRequest) {
  const sid = await sessionIdFromRequest(req);
  if (sid) await revokeSession(sid, "logout");
  const res = NextResponse.json({ success: true });
  clearAuthCookies(res);
  return res;
}
