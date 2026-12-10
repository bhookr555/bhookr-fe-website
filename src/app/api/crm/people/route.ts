import { revokeSessionsFor } from "@/lib/crm/session-server";
import { NextRequest, NextResponse } from "next/server";
import { adminAuth } from "@/lib/firebase/admin";
import { supabaseAdmin } from "@/lib/supabase/server";
import logger from "@/lib/logger";
import { isSuperAdminEmail, requireSuperAdmin } from "@/lib/crm/access-server";
import {
  SYSTEM_ADMIN_ROLE,
  normalizePermissions,
  type CrmRoleRecord,
  type CrmStaffRecord,
} from "@/lib/crm/permissions";

export const dynamic = "force-dynamic";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isMissingTable(err: { code?: string } | null): boolean {
  return Boolean(err && (err.code === "PGRST205" || err.code === "42P01"));
}

/**
 * System admins (role system_admin) are hidden from People: they aren't listed, the role
 * can't be assigned here, and they can't be edited, reset or removed from this screen.
 */
async function isSystemAdminUser(email: string): Promise<boolean> {
  const { data } = await supabaseAdmin.from("crm_users").select("role").eq("email", email).maybeSingle();
  return data?.role === SYSTEM_ADMIN_ROLE;
}

async function roleExists(key: string): Promise<boolean> {
  if (key === SYSTEM_ADMIN_ROLE) return false; // not assignable from People
  const { data } = await supabaseAdmin.from("crm_roles").select("key").eq("key", key).maybeSingle();
  return Boolean(data);
}

/**
 * GET /api/crm/people
 * Staff (crm_users with a CRM role) and roles with their permissions.
 * Super admin only.
 */
export async function GET(req: NextRequest) {
  const access = await requireSuperAdmin(req);
  if (access instanceof NextResponse) return access;

  const rolesRes = await supabaseAdmin.from("crm_roles").select("*").order("is_system", { ascending: false }).order("label");
  if (isMissingTable(rolesRes.error)) {
    return NextResponse.json(
      {
        success: false,
        setupRequired: true,
        error: "Run supabase/migrations/20261209_crm_roles.sql in the Supabase SQL editor, then refresh.",
      },
      { status: 503 }
    );
  }
  if (rolesRes.error) return NextResponse.json({ success: false, error: rolesRes.error.message }, { status: 500 });

  const visibleRoles = (rolesRes.data ?? []).filter((r) => r.key !== SYSTEM_ADMIN_ROLE);
  const roleKeys = visibleRoles.map((r) => r.key as string);
  const usersRes = await supabaseAdmin
    .from("crm_users")
    .select("id, email, name, role, is_active, last_login, created_at")
    .in("role", roleKeys.length ? roleKeys : ["__none__"])
    .order("created_at", { ascending: true });
  if (usersRes.error) return NextResponse.json({ success: false, error: usersRes.error.message }, { status: 500 });

  const users: CrmStaffRecord[] = (usersRes.data ?? []).map((u) => ({ ...u, isSuperAdmin: isSuperAdminEmail(u.email) }));
  const counts = new Map<string, number>();
  for (const u of users) counts.set(u.role, (counts.get(u.role) ?? 0) + 1);

  const roles: CrmRoleRecord[] = visibleRoles.map((r) => ({
    key: r.key,
    label: r.label,
    description: r.description,
    permissions: normalizePermissions(r.permissions),
    is_system: Boolean(r.is_system),
    updated_by: r.updated_by,
    updated_at: r.updated_at,
    user_count: counts.get(r.key) ?? 0,
  }));

  return NextResponse.json({ success: true, users, roles, me: access.email });
}

/**
 * POST /api/crm/people   { action, ... }
 *   create         { email, name?, role, password? }  add a staff member (Firebase account created if needed)
 *   update         { email, name?, role?, isActive? }  change role / name / activate-deactivate
 *   reset-password { email, password }
 *   remove         { email }                            remove CRM access (Firebase account is kept)
 * Super admin only.
 */
export async function POST(req: NextRequest) {
  const access = await requireSuperAdmin(req);
  if (access instanceof NextResponse) return access;

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ success: false, error: "Invalid JSON" }, { status: 400 });
  }

  const action = String(body.action || "");
  const email = String(body.email || "").trim().toLowerCase();
  if (!EMAIL_RE.test(email)) return NextResponse.json({ success: false, error: "Enter a valid email" }, { status: 400 });

  const touchingSuperAdmin = isSuperAdminEmail(email);

  // Hidden from People: act as if the person doesn't exist here.
  if (action !== "create" && (await isSystemAdminUser(email))) {
    return NextResponse.json({ success: false, error: "Person not found" }, { status: 404 });
  }

  try {
    if (action === "create") {
      const role = String(body.role || "");
      const name = String(body.name || "").trim() || null;
      const password = String(body.password || "");
      if (!(await roleExists(role))) return NextResponse.json({ success: false, error: "Pick a role" }, { status: 400 });

      const { data: existing } = await supabaseAdmin.from("crm_users").select("role").eq("email", email).maybeSingle();
      if (existing && (existing.role === SYSTEM_ADMIN_ROLE || (await roleExists(String(existing.role))))) {
        return NextResponse.json({ success: false, error: "This person already has CRM access" }, { status: 409 });
      }

      // Firebase login account: reuse if the email already has one, else create it.
      if (adminAuth) {
        let uid: string | null = null;
        try {
          uid = (await adminAuth.getUserByEmail(email)).uid;
        } catch {
          uid = null;
        }
        if (uid) {
          if (password) {
            if (password.length < 8) return NextResponse.json({ success: false, error: "Password must be at least 8 characters" }, { status: 400 });
            await adminAuth.updateUser(uid, { password });
          }
        } else {
          if (password.length < 8) {
            return NextResponse.json({ success: false, error: "Set a password (at least 8 characters) for this new account" }, { status: 400 });
          }
          await adminAuth.createUser({ email, password, displayName: name || undefined });
        }
      } else if (process.env.NODE_ENV === "production") {
        return NextResponse.json({ success: false, error: "Firebase Admin is not configured" }, { status: 500 });
      }

      const { error } = await supabaseAdmin
        .from("crm_users")
        .upsert({ email, name, role, is_active: true }, { onConflict: "email" });
      if (error) throw new Error(error.message);
      logger.info(`CRM people: ${access.email} added ${email} as ${role}`);
      return NextResponse.json({ success: true });
    }

    if (action === "update") {
      const update: Record<string, unknown> = {};
      if (body.role !== undefined) {
        const role = String(body.role);
        if (!(await roleExists(role))) return NextResponse.json({ success: false, error: "Unknown role" }, { status: 400 });
        update.role = role;
      }
      if (body.name !== undefined) update.name = String(body.name || "").trim() || null;
      if (body.isActive !== undefined) {
        if (touchingSuperAdmin && body.isActive === false) {
          return NextResponse.json({ success: false, error: "The super admin can't be deactivated" }, { status: 400 });
        }
        update.is_active = Boolean(body.isActive);
      }
      if (Object.keys(update).length === 0) return NextResponse.json({ success: false, error: "Nothing to update" }, { status: 400 });

      const { data, error } = await supabaseAdmin.from("crm_users").update(update).eq("email", email).select("id").maybeSingle();
      if (error) throw new Error(error.message);
      if (!data) return NextResponse.json({ success: false, error: "Person not found" }, { status: 404 });
      if (update.is_active === false) await revokeSessionsFor(email, "deactivated");
      logger.info(`CRM people: ${access.email} updated ${email} ${JSON.stringify(update)}`);
      return NextResponse.json({ success: true });
    }

    if (action === "reset-password") {
      const password = String(body.password || "");
      if (password.length < 8) return NextResponse.json({ success: false, error: "Password must be at least 8 characters" }, { status: 400 });
      if (!adminAuth) return NextResponse.json({ success: false, error: "Firebase Admin is not configured" }, { status: 500 });
      const user = await adminAuth.getUserByEmail(email);
      await adminAuth.updateUser(user.uid, { password });
      await revokeSessionsFor(email, "password_reset");
      logger.info(`CRM people: ${access.email} reset password for ${email}`);
      return NextResponse.json({ success: true });
    }

    if (action === "remove") {
      if (touchingSuperAdmin) return NextResponse.json({ success: false, error: "The super admin can't be removed" }, { status: 400 });
      // Only CRM access is removed. The Firebase login is shared with the website, so it stays.
      const { error } = await supabaseAdmin.from("crm_users").delete().eq("email", email);
      if (error) throw new Error(error.message);
      await revokeSessionsFor(email, "removed");
      logger.info(`CRM people: ${access.email} removed CRM access for ${email}`);
      return NextResponse.json({ success: true });
    }

    return NextResponse.json({ success: false, error: "Unknown action" }, { status: 400 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Request failed";
    logger.error("CRM people action failed", err as Error);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
