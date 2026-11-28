import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { CRM_DEMO_PASSWORD, type CrmRole } from "@/lib/crm/auth";
import logger from "@/lib/logger";

import { signCrmRoleToken } from "@/lib/jwt-auth";
import { lookupCrmRole } from "@/lib/crm/role-lookup";

export async function POST(req: NextRequest) {
  try {
    const { email, password } = await req.json();

    if (!email || !password) {
      return NextResponse.json(
        { success: false, error: "Email and password are required" },
        { status: 400 }
      );
    }

    const trimmedEmail = String(email).trim().toLowerCase();
    const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;

    let idToken: string | null = null;
    let uid: string | null = null;

    // 1. Try server-side Firebase Auth REST API
    if (apiKey) {
      try {
        const fbRes = await fetch(
          `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${apiKey}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              email: trimmedEmail,
              password,
              returnSecureToken: true,
            }),
          }
        );

        const fbData = await fbRes.json();

        if (fbRes.ok && fbData.idToken) {
          idToken = fbData.idToken;
          uid = fbData.localId;
        } else if (fbData.error?.message) {
          const errCode = fbData.error.message;
          if (
            errCode === "INVALID_PASSWORD" ||
            errCode === "EMAIL_NOT_FOUND" ||
            errCode === "INVALID_LOGIN_CREDENTIALS"
          ) {
            return NextResponse.json(
              { success: false, error: "Invalid email or password. Please try again." },
              { status: 401 }
            );
          }
        }
      } catch (fbErr) {
        logger.warn("Server-side Firebase REST auth failed:", fbErr as Error);
      }
    }

    // 2. Determine Role & Validate Access
    let userRole: CrmRole | null = null;

    if (idToken && uid) {
      userRole = await lookupCrmRole(uid, trimmedEmail);
      if (!userRole) {
        return NextResponse.json(
          { success: false, error: "No CRM access assigned to this account. Contact an administrator." },
          { status: 403 }
        );
      }
    } else if (!apiKey && process.env.NODE_ENV !== "production" && password === CRM_DEMO_PASSWORD) {
      // Local development only: Firebase not configured at all.
      userRole = "admin";
    } else {
      // Firebase rejected or could not verify the credentials: never fall back to a shared password.
      return NextResponse.json(
        { success: false, error: "Invalid email or password. Please try again." },
        { status: 401 }
      );
    }

    // 3. Set Session Cookies
    const cookieStore = await cookies();

    if (idToken) {
      cookieStore.set("firebase-id-token", idToken, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "strict",
        maxAge: 3600,
        path: "/",
      });
    }

    const roleToken = await signCrmRoleToken({
      role: userRole,
      uid: uid || undefined,
      email: trimmedEmail,
    });

    cookieStore.set("bhookr_crm_role", roleToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 3600,
      path: "/",
    });

    logger.info(`CRM Staff login (server relay) successful for ${trimmedEmail} (${userRole})`);

    return NextResponse.json({ success: true, role: userRole });
  } catch (error) {
    logger.error("Failed server-side CRM login", error as Error);
    const msg = error instanceof Error ? error.message : String(error);
    return NextResponse.json(
      { success: false, error: `Login error: ${msg}` },
      { status: 500 }
    );
  }
}
