import { NextRequest, NextResponse } from "next/server";
import { clearAuthCookies, rotateSession, withCookies } from "@/lib/crm/session-server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * POST /api/crm/auth/refresh
 * Silent refresh from the browser. Uses the httpOnly refresh cookie (sent only
 * to /api/crm/auth/*), rotates it, and sets a new access cookie.
 * 200 { success, accessExpiresAt } | 401 { success: false, reason }
 */
export async function POST(req: NextRequest) {
  const carrier = new NextResponse();
  const result = await rotateSession(req, carrier);
  if (!result.ok) {
    const res = NextResponse.json({ success: false, reason: result.reason }, { status: 401 });
    clearAuthCookies(res);
    return res;
  }
  return withCookies(
    carrier,
    NextResponse.json(
      { success: true, role: result.session.role, accessExpiresAt: result.session.accessExpiresAt },
      { headers: { "Cache-Control": "no-store" } }
    )
  );
}

/**
 * GET /api/crm/auth/refresh?next=/crm/dashboard
 * Used by the middleware when a CRM page is opened with an expired access
 * token: refreshes, then sends the browser back to the page. On failure it
 * goes to the login page.
 */
export async function GET(req: NextRequest) {
  const nextParam = req.nextUrl.searchParams.get("next") || "/crm/dashboard";
  // Only same-site CRM paths (no open redirect).
  const next = /^\/crm(\/[A-Za-z0-9\-._~%/@]*)?(\?[^#]*)?$/.test(nextParam) && !nextParam.startsWith("//") ? nextParam : "/crm/dashboard";

  const carrier = new NextResponse();
  const result = await rotateSession(req, carrier);
  if (!result.ok) {
    const res = NextResponse.redirect(new URL(`/crm?expired=1&next=${encodeURIComponent(next)}`, req.url));
    clearAuthCookies(res);
    return res;
  }
  return withCookies(carrier, NextResponse.redirect(new URL(next, req.url)));
}
