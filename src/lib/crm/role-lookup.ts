import { collection } from "@/lib/db/docstore";
import logger from "@/lib/logger";
import type { CrmRole } from "@/lib/crm/auth";

const VALID_CRM_ROLES = new Set<CrmRole>(["admin", "auditor", "manager", "telecaller"]);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function asCrmRole(value: unknown): CrmRole | null {
  return typeof value === "string" && VALID_CRM_ROLES.has(value as CrmRole) ? (value as CrmRole) : null;
}

/**
 * Finds the CRM role for an authenticated Firebase user.
 * Returns null when the account has no CRM access (e.g. a website customer).
 *
 * 1. Supabase `crm_users`, matched by email. `crm_users.id` is a uuid, so the
 *    Firebase uid is only compared when it is itself a uuid; mixing a non-uuid
 *    into the filter makes Postgres reject the whole query.
 * 2. The user profile `app_users/{uid}` (formerly Firestore `users/{uid}`) as a fallback.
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
        .select("role")
        .or(filters.join(","))
        .limit(1)
        .maybeSingle();
      if (error) logger.warn("crm_users role lookup failed:", new Error(error.message));
      const role = asCrmRole(data?.role);
      if (role) return role;
    }
  } catch (err) {
    logger.warn("crm_users role lookup error:", err as Error);
  }

  if (uid) {
    try {
      const doc = await collection("app_users").get(uid);
      const role = asCrmRole(doc?.data?.role);
      if (role) return role;
    } catch (err) {
      logger.warn("app_users role lookup failed:", err as Error);
    }
  }

  return null;
}
