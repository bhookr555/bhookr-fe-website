import { NextRequest, NextResponse } from "next/server";
import { adminAuth } from "@/lib/firebase/admin";
import logger from "@/lib/logger";
import { lookupCrmRole } from "@/lib/crm/role-lookup";
import { clearAuthCookies, createSession } from "@/lib/crm/session-server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * POST /api/crm/auth/session   { token }   (Firebase ID token from the browser)
 * Main CRM sign-in: the browser signs in with Firebase, sends the ID token,
 * and we start a CRM session (httpOnly access + rotating refresh cookies).
 * The Firebase token itself is not kept: the CRM runs on its own tokens.
 */
export async function POST(req: NextRequest) {
  try {
    const { token } = await req.json();
    if (!token) {
      return NextResponse.json({ success: false, error: "Missing authentication token" }, { status: 400 });
    }
    if (!adminAuth) {
      return NextResponse.json(
        { success: false, error: "Firebase Admin is not configured. Local Dev Bypass must be used." },
        { status: 503 }
      );
    }

    const decoded = await adminAuth.verifyIdToken(token, true);
    const email = String(decoded.email ?? "").toLowerCase().trim();
    const role = await lookupCrmRole(decoded.uid, email);
    if (!email || !role) {
      return NextResponse.json(
        { success: false, error: "No CRM access assigned to this account. Contact an administrator." },
        { status: 403 }
      );
    }

    const res = NextResponse.json({ success: true, role });
    clearAuthCookies(res);
    await createSession(req, res, { email, role });
    logger.info(`CRM login for ${email} (${role})`);
    return res;
  } catch (error) {
    logger.error("Failed to establish CRM staff session", error as Error);
    return NextResponse.json({ success: false, error: "Sign-in failed. Please try again." }, { status: 401 });
  }
}
