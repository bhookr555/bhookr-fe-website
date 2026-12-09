import { collection } from "@/lib/db/docstore";
import logger from "@/lib/logger";
import type { CrmRole } from "@/lib/crm/auth";
import { FULL_ACCESS_ROLE, ROLE_KEY_RE, SUPER_ADMIN_EMAILS } from "@/lib/crm/permissions";

const LEGACY_ROLES = new Set(["admin", "auditor", "manager", "telecaller"]);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isSuperAdmin(email: string): boolean {
  const extra = (process.env.CRM_SUPER_ADMIN_EMAILS || "").split(",").map((s) => s.trim().toLowerCase());
  return SUPER_ADMIN_EMAILS.includes(email) || extra.includes(email);
}

/** True when the role exists in crm_roles (or is a built-in role while that table is missing). */
async function roleExists(role: string): Promise<boolean> {
  if (!ROLE_KEY_RE.test(role)) return false;
  try {
    const { supabaseAdmin } = await import("@/lib/supabase/server");
    const { data, error } = await supabaseAdmin.from("crm_roles").select("key").eq("key", role).maybeSingle();
    if (error && (error.code === "PGRST205" || error.code === "42P01")) return LEGACY_ROLES.has(role);
    return Boolean(data);
  } catch {
    return LEGACY_ROLES.has(role);
  }
}

/**
 * Finds the CRM role for an authenticated Firebase user.
 * Returns null when the account has no CRM access (a website customer, a
 * deactivated staff member, or a role that no longer exists).
 *
 * 1. Super admin emails always get in (role from crm_users, else "admin").
 * 2. Supabase `crm_users`, matched by email (or uid when it is a uuid).
 * 3. The user profile `app_users/{uid}` as a fallback (built-in roles only).
 */
export async function lookupCrmRole(uid: string, email: string): Promise<CrmRole | null> {
  const cleanEmail = email.trim().toLowerCase();

  try {
    const { supabaseAdmin } = await import("@/lib/supabase/server");
    const filters: string[] = [];
    if (cleanEmail) filters.push(`email.eq.${cleanEmail}`);
    if (UUID_RE.test(uid)) filters.push(`id.eq.${uid}`);

    if (filters.length > 0) {
      const { data, error } = await supabaseAdmin
        .from("crm_users")
        .select("role, is_active")
        .or(filters.join(","))
        .limit(1)
        .maybeSingle();
      if (error) logger.warn("crm_users role lookup failed:", new Error(error.message));

      if (cleanEmail && isSuperAdmin(cleanEmail)) {
        const r = String(data?.role || "");
        return r && (await roleExists(r)) ? r : FULL_ACCESS_ROLE;
      }
      if (data) {
        if (data.is_active === false) return null;
        const role = String(data.role || "");
        if (await roleExists(role)) return role;
        return null;
      }
    }
  } catch (err) {
    logger.warn("crm_users role lookup error:", err as Error);
  }

  if (cleanEmail && isSuperAdmin(cleanEmail)) return FULL_ACCESS_ROLE;

  if (uid) {
    try {
      const doc = await collection("app_users").get(uid);
      const role = String(doc?.data?.role || "");
      if (LEGACY_ROLES.has(role)) return role;
    } catch (err) {
      logger.warn("app_users role lookup failed:", err as Error);
    }
  }

  return null;
}
