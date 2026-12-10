import { NextRequest, NextResponse } from "next/server";
import { CRM_DEMO_PASSWORD } from "@/lib/crm/auth";
import logger from "@/lib/logger";
import { lookupCrmRole } from "@/lib/crm/role-lookup";
import { clearAuthCookies, createSession } from "@/lib/crm/session-server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * POST /api/crm/auth/login   { email, password }
 * Server-side sign-in (used when the browser can't reach Firebase directly).
 * Checks the password with Firebase Auth, checks CRM access, then starts a
 * session: httpOnly access cookie (15 min) + refresh cookie (7 days, rotating).
 */
export async function POST(req: NextRequest) {
  try {
    const { email, password } = await req.json();
    if (!email || !password) {
      return NextResponse.json({ success: false, error: "Email and password are required" }, { status: 400 });
    }

    const trimmedEmail = String(email).trim().toLowerCase();
    const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
    let uid: string | null = null;

    if (apiKey) {
      const fbRes = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${apiKey}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: trimmedEmail, password, returnSecureToken: true }),
      }).catch(() => null);
      const fbData = fbRes ? await fbRes.json().catch(() => ({})) : {};
      if (fbRes?.ok && fbData.localId) uid = fbData.localId;
    }

    let role: string | null = null;
    if (uid) {
      role = await lookupCrmRole(uid, trimmedEmail);
      if (!role) {
        return NextResponse.json(
          { success: false, error: "No CRM access assigned to this account. Contact an administrator." },
          { status: 403 }
        );
      }
    } else if (!apiKey && process.env.NODE_ENV !== "production" && password === CRM_DEMO_PASSWORD) {
      role = "admin"; // local development only: Firebase not configured at all
    } else {
      return NextResponse.json({ success: false, error: "Invalid email or password. Please try again." }, { status: 401 });
    }

    const res = NextResponse.json({ success: true, role });
    clearAuthCookies(res);
    await createSession(req, res, { email: trimmedEmail, role });
    logger.info(`CRM login (server) for ${trimmedEmail} (${role})`);
    return res;
  } catch (error) {
    logger.error("CRM server-side login failed", error as Error);
    return NextResponse.json({ success: false, error: "Sign-in failed. Please try again." }, { status: 500 });
  }
}
