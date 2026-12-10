import { revokeSessionsFor } from "@/lib/crm/session-server";
import { NextRequest, NextResponse } from "next/server";
import { adminAuth } from "@/lib/firebase/admin";
import { collection } from "@/lib/db/docstore";

const appUsers = collection("app_users");
import { authorizeCrmStaff } from "@/lib/api-auth";
import { isSuperAdminEmail } from "@/lib/crm/access-server";
import logger from "@/lib/logger";

export const dynamic = "force-dynamic";

/**
 * GET /api/crm/auth/users
 * Lists all staff members
 */
export async function GET(req: NextRequest) {
  const authStatus = await authorizeCrmStaff(req);
  if (!authStatus.authorized) {
    return NextResponse.json({ success: false, error: authStatus.error || "Forbidden" }, { status: 403 });
  }

  // Query Supabase crm_users table directly
  try {
    const { supabaseAdmin } = await import("@/lib/supabase/server");
    const { data: supaUsers, error: supaErr } = await supabaseAdmin
      .from("crm_users")
      .select("*")
      .order("created_at", { ascending: false });

    if (!supaErr && Array.isArray(supaUsers) && supaUsers.length > 0) {
      const users = supaUsers
        .filter((u) => ["admin", "auditor", "manager", "telecaller"].includes(u.role))
        .map((u) => ({
          id: u.id,
          email: u.email,
          name: u.name || "",
          role: u.role,
          createdAt: u.created_at,
          lastLogin: u.last_login,
        }));
      return NextResponse.json({ success: true, users, source: "supabase" });
    }
  } catch (sbErr) {
    logger.warn("Supabase crm_users fetch failed, trying app_users fallback:", sbErr as Error);
  }

  // Fallback: staff profiles in app_users (formerly Firestore users)
  if (!adminAuth) {
    return NextResponse.json({
      success: true,
      users: [
        { id: "mock-admin", email: "admin@mock.com", role: "admin", name: "Mock Admin" },
        { id: "mock-manager", email: "manager@mock.com", role: "manager", name: "Mock Manager" },
        { id: "mock-telecaller", email: "telecaller@mock.com", role: "telecaller", name: "Mock Telecaller" },
      ],
      isMock: true,
    });
  }

  try {
    const docs = await appUsers.all();
    const users = docs
      .map((doc) => {
        const data = doc.data;
        return {
          id: doc.id,
          email: data.email || "",
          name: data.name || "",
          role: data.role || "user",
          createdAt: data.createdAt,
          lastLogin: data.lastLogin,
        };
      })
      .filter((u) => ["admin", "auditor", "manager", "telecaller"].includes(u.role));

    return NextResponse.json({ success: true, users });
  } catch (error) {
    logger.error("Failed to list staff users", error as Error);
    return NextResponse.json({ success: false, error: "Failed to list users" }, { status: 500 });
  }
}

/**
 * POST /api/crm/auth/users
 * Handles user mutations (create, reset-password, delete, change-self-password)
 */
export async function POST(req: NextRequest) {
  const authStatus = await authorizeCrmStaff(req);
  if (!authStatus.authorized) {
    return NextResponse.json({ success: false, error: authStatus.error || "Forbidden" }, { status: 403 });
  }

  // If Firebase Auth is not initialized, mock success for local dev
  if (!adminAuth) {
    return NextResponse.json({ success: true, message: "Action simulated (Firebase not configured)" });
  }

  try {
    const body = await req.json();
    const { action, email, password, role, name, userId, newPassword } = body;

    // Creating, resetting and deleting staff is People management: super admin only.
    const isCallerAdmin = isSuperAdminEmail(authStatus.email);

    // 1. CREATE USER (Admin only)
    if (action === "create") {
      if (!isCallerAdmin) {
        return NextResponse.json({ success: false, error: "Only admins can create staff" }, { status: 403 });
      }

      if (!email || !password || !role) {
        return NextResponse.json({ success: false, error: "Missing required fields" }, { status: 400 });
      }

      // Create in Firebase Auth
      const userRecord = await adminAuth.createUser({
        email,
        password,
        displayName: name || undefined,
      });

      // Create the staff profile (app_users, keyed by Firebase uid)
      await appUsers.set(userRecord.uid, {
        email,
        name: name || "",
        role,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

      logger.info(`CRM User created: ${email} with role: ${role}`);
      return NextResponse.json({ success: true, userId: userRecord.uid });
    }

    // 2. RESET PASSWORD (Admin only)
    if (action === "reset-password") {
      if (!isCallerAdmin) {
        return NextResponse.json({ success: false, error: "Only admins can reset passwords" }, { status: 403 });
      }

      if (!userId || !newPassword) {
        return NextResponse.json({ success: false, error: "Missing userId or newPassword" }, { status: 400 });
      }

      await adminAuth.updateUser(userId, { password: newPassword });

      logger.info(`CRM User password reset for UID: ${userId}`);
      return NextResponse.json({ success: true });
    }

    // 3. DELETE USER (Admin only)
    if (action === "delete") {
      if (!isCallerAdmin) {
        return NextResponse.json({ success: false, error: "Only admins can delete staff" }, { status: 403 });
      }

      if (!userId) {
        return NextResponse.json({ success: false, error: "Missing userId" }, { status: 400 });
      }

      // Delete from Firebase Auth
      await adminAuth.deleteUser(userId);

      // Delete the staff profile
      await appUsers.delete(userId);

      logger.info(`CRM User deleted: ${userId}`);
      return NextResponse.json({ success: true });
    }

    // 4. CHANGE SELF PASSWORD (Any authorized caller)
    if (action === "change-self-password") {
      // The caller is identified by their CRM access token (not a Firebase cookie).
      if (!authStatus.email) {
        return NextResponse.json({ success: false, error: "Not signed in" }, { status: 401 });
      }
      if (!newPassword || String(newPassword).length < 8) {
        return NextResponse.json({ success: false, error: "Password must be at least 8 characters" }, { status: 400 });
      }

      const callerUid = (await adminAuth.getUserByEmail(authStatus.email)).uid;
      await adminAuth.updateUser(callerUid, { password: newPassword });
      // Sign out every other device; this one stays signed in.
      await revokeSessionsFor(authStatus.email, "password_changed", authStatus.sid);

      logger.info(`CRM User changed self password for UID: ${callerUid}`);
      return NextResponse.json({ success: true });
    }

    return NextResponse.json({ success: false, error: "Unknown action" }, { status: 400 });
  } catch (error: any) {
    logger.error("Failed to perform user mutation", error as Error);
    return NextResponse.json({ success: false, error: error.message || "Failed to edit user" }, { status: 500 });
  }
}
