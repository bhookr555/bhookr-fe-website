import { NextResponse, type NextRequest } from "next/server";
import { ACCESS_COOKIE, verifyAccessToken } from "@/lib/crm/tokens";

/**
 * CRM pages need a valid access token (httpOnly cookie, 15 min).
 * If it is missing or expired, the browser is sent through the refresh
 * endpoint, which rotates the refresh token and comes straight back to the
 * page, or to the login page when there is no valid session. The refresh
 * cookie is only sent to /api/crm/auth/*, so it never reaches pages.
 */
export async function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;

  if (pathname.startsWith("/crm") && pathname !== "/crm") {
    const claims = await verifyAccessToken(req.cookies.get(ACCESS_COOKIE)?.value);
    if (!claims) {
      const url = req.nextUrl.clone();
      url.pathname = "/api/crm/auth/refresh";
      url.search = `?next=${encodeURIComponent(pathname + search)}`;
      return NextResponse.redirect(url);
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/crm/:path*"],
};
