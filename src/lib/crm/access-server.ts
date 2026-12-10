/**
 * Server-only: resolves what a CRM staff member may do, from Supabase.
 *
 *   crm_users (email → role, is_active)  +  crm_roles (role → permissions)
 *
 * The role cookie only proves who is signed in. The role and permissions are
 * read fresh from the database (cached ~20 s), so changes made in People apply
 * without the person logging out.
 */
import { NextRequest, NextResponse } from "next/server";
import { authorizeCrmStaff } from "@/lib/api-auth";
import { supabaseAdmin } from "@/lib/supabase/server";
import {
  FULL_ACCESS_ROLE,
  FULL_PERMISSIONS,
  NO_PERMISSIONS,
  SYSTEM_ADMIN_ROLE,
  SUPER_ADMIN_EMAILS,
  normalizePermissions,
  prettyRoleLabel,
  type CrmAccess,
  type CrmModule,
  type PermissionMap,
} from "@/lib/crm/permissions";

const CACHE_MS = 20_000;
const roleCache = new Map<string, { at: number; label: string; permissions: PermissionMap } | null>();

export function isSuperAdminEmail(email: string | null | undefined): boolean {
  const e = String(email || "").trim().toLowerCase();
  if (!e) return false;
  const extra = (process.env.CRM_SUPER_ADMIN_EMAILS || "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return SUPER_ADMIN_EMAILS.includes(e) || extra.includes(e);
}

export function clearRoleCache(key?: string) {
  if (key) roleCache.delete(key);
  else roleCache.clear();
}

/** A role's label + permissions, or null if the role doesn't exist. */
export async function getRolePermissions(key: string): Promise<{ label: string; permissions: PermissionMap } | null> {
  const hit = roleCache.get(key);
  if (hit !== undefined && (hit === null || Date.now() - hit.at < CACHE_MS)) return hit;

  const { data, error } = await supabaseAdmin
    .from("crm_roles")
    .select("label, permissions")
    .eq("key", key)
    .maybeSingle();

  // Table not created yet: fall back so the CRM keeps working until the migration runs.
  if (error && (error.code === "PGRST205" || error.code === "42P01")) {
    return key === FULL_ACCESS_ROLE ? { label: "Admin", permissions: FULL_PERMISSIONS } : null;
  }
  const value = data
    ? {
        at: Date.now(),
        label: String(data.label || prettyRoleLabel(key)),
        permissions: key === FULL_ACCESS_ROLE ? FULL_PERMISSIONS : normalizePermissions(data.permissions),
      }
    : null;
  roleCache.set(key, value);
  return value;
}

/** Everything the signed-in staff member can do, or null if not signed in / no access. */
export async function getCrmAccess(req: NextRequest): Promise<CrmAccess | null> {
  const auth = await authorizeCrmStaff(req);
  if (!auth.authorized) return null;

  const email = String(auth.email || "").trim().toLowerCase();

  // Local dev without Firebase: authorizeCrmStaff lets everyone in as admin.
  if (!email) {
    return auth.role === FULL_ACCESS_ROLE
      ? { email: "", name: null, role: FULL_ACCESS_ROLE, roleLabel: "Admin", isSuperAdmin: true, permissions: FULL_PERMISSIONS }
      : null;
  }

  const superAdmin = isSuperAdminEmail(email);
  const { data: user } = await supabaseAdmin
    .from("crm_users")
    .select("name, role, is_active")
    .eq("email", email)
    .maybeSingle();

  if (superAdmin) {
    return {
      email,
      name: user?.name ?? null,
      role: user?.role || FULL_ACCESS_ROLE,
      roleLabel: "Super Admin",
      isSuperAdmin: true,
      permissions: FULL_PERMISSIONS,
    };
  }

  if (!user || user.is_active === false) return null;
  const role = String(user.role || "");
  const rolePerms = await getRolePermissions(role);
  return {
    email,
    name: user.name ?? null,
    role,
    roleLabel: rolePerms?.label ?? prettyRoleLabel(role),
    isSuperAdmin: false,
    permissions: rolePerms?.permissions ?? NO_PERMISSIONS,
  };
}

/**
 * Guard for CRM API routes. Returns the access on success, or a 401/403
 * response to send back:
 *
 *   const access = await requireCrmModule(req, "meta", "write");
 *   if (access instanceof NextResponse) return access;
 */
export async function requireCrmModule(
  req: NextRequest,
  module: CrmModule,
  level: "read" | "write"
): Promise<CrmAccess | NextResponse> {
  const access = await getCrmAccess(req);
  if (!access) {
    return NextResponse.json({ success: false, error: "Not signed in to the CRM" }, { status: 401 });
  }
  const have = access.permissions[module];
  const ok = level === "read" ? have === "read" || have === "write" : have === "write";
  if (!ok) {
    return NextResponse.json(
      {
        success: false,
        error: level === "write" ? "You have view-only access to this module." : "You don't have access to this module.",
      },
      { status: 403 }
    );
  }
  return access;
}

/** Guard for People management: super admin only. */
export async function requireSuperAdmin(req: NextRequest): Promise<CrmAccess | NextResponse> {
  const access = await getCrmAccess(req);
  if (!access) {
    return NextResponse.json({ success: false, error: "Not signed in to the CRM" }, { status: 401 });
  }
  if (!access.isSuperAdmin) {
    return NextResponse.json({ success: false, error: "Only the super admin can manage people." }, { status: 403 });
  }
  return access;
}

/** Guard for Lead logs (the lead audit trail): system_admin role only. */
export async function requireSystemAdmin(req: NextRequest): Promise<CrmAccess | NextResponse> {
  const access = await getCrmAccess(req);
  if (!access) {
    return NextResponse.json({ success: false, error: "Not signed in to the CRM" }, { status: 401 });
  }
  if (access.role !== SYSTEM_ADMIN_ROLE) {
    return NextResponse.json({ success: false, error: "Only a system admin can view lead logs." }, { status: 403 });
  }
  return access;
}
