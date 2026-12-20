/**
 * CRM permissions: shared definitions (client-safe).
 *
 * Roles and their per-module permissions live in Supabase (`crm_roles`) and
 * are managed by the super admin in the CRM "People" module. The browser gets
 * the signed-in user's permissions from GET /api/crm/me (see useCrmAccess);
 * APIs check them server-side (see access-server.ts).
 */

export type PermissionLevel = "none" | "read" | "write";

/** Modules that can be granted. Matches the sidebar (People is super-admin only). */
export type CrmModule = "dashboard" | "meta" | "utm" | "pricing";

export interface ModuleMeta {
  id: CrmModule;
  label: string;
  href: string;
  /** Other routes that belong to this module (e.g. lead details under the dashboard). */
  extraPaths?: string[];
}

export const CRM_MODULES: ModuleMeta[] = [
  { id: "dashboard", label: "Sales Dashboard", href: "/crm/dashboard", extraPaths: ["/crm/leads"] },
  { id: "meta", label: "Meta Leads", href: "/crm/meta-leads" },
  { id: "utm", label: "UTM Sources", href: "/crm/utm" },
  { id: "pricing", label: "Prices", href: "/crm/pricing" },
];

export const CRM_MODULE_IDS = CRM_MODULES.map((m) => m.id);

export type PermissionMap = Record<CrmModule, PermissionLevel>;

export const NO_PERMISSIONS: PermissionMap = { dashboard: "none", meta: "none", utm: "none", pricing: "none" };
export const FULL_PERMISSIONS: PermissionMap = { dashboard: "write", meta: "write", utm: "write", pricing: "write" };

export const PERMISSION_OPTIONS: { value: PermissionLevel; label: string; description: string }[] = [
  { value: "none", label: "No access", description: "Hidden from the sidebar" },
  { value: "read", label: "View", description: "Can see, cannot change" },
  { value: "write", label: "View & update", description: "Can see and change" },
];

/**
 * Super admins: always full access, and the only accounts that can open People
 * (manage staff, roles and permissions). Extend with CRM_SUPER_ADMIN_EMAILS
 * (comma-separated) on the server.
 */
export const SUPER_ADMIN_EMAILS = ["bhookr555@gmail.com"];

/** Role keys: lowercase slug, e.g. "sales_admin". */
export const ROLE_KEY_RE = /^[a-z][a-z0-9_]{1,39}$/;

/** Role key that always keeps full access, so nobody can lock the CRM. */
export const FULL_ACCESS_ROLE = "admin";

export function roleKeyFromLabel(label: string): string {
  return label
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .replace(/^(\d)/, "r_$1")
    .slice(0, 40);
}

/** Fills missing modules with "none" and drops unknown keys / values. */
export function normalizePermissions(value: unknown): PermissionMap {
  const out: PermissionMap = { ...NO_PERMISSIONS };
  if (value && typeof value === "object") {
    for (const id of CRM_MODULE_IDS) {
      const v = (value as Record<string, unknown>)[id];
      if (v === "read" || v === "write" || v === "none") out[id] = v;
    }
  }
  return out;
}

/** The module a CRM path belongs to, or null for pages every staff member can open. */
/** Role that can open Lead logs (the lead audit trail). */
export const SYSTEM_ADMIN_ROLE = "system_admin";

/** Pages outside the per-module permissions: People (super admin), Lead logs (system admin), Followups (anyone who works with leads). */
export type RestrictedPage = "people" | "lead_logs" | "followups";

export function moduleForPath(pathname: string): CrmModule | RestrictedPage | null {
  if (pathname === "/crm/people" || pathname.startsWith("/crm/people/")) return "people";
  if (pathname === "/crm/lead-logs" || pathname.startsWith("/crm/lead-logs/")) return "lead_logs";
  if (pathname === "/crm/followups" || pathname.startsWith("/crm/followups/")) return "followups";
  for (const m of CRM_MODULES) {
    for (const base of [m.href, ...(m.extraPaths ?? [])]) {
      if (pathname === base || pathname.startsWith(`${base}/`)) return m.id;
    }
  }
  return null;
}

export function prettyRoleLabel(key: string): string {
  return key.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

/** What the signed-in staff member can do (from GET /api/crm/me). */
export interface CrmAccess {
  email: string;
  name: string | null;
  role: string;
  roleLabel: string;
  isSuperAdmin: boolean;
  permissions: PermissionMap;
}

export interface CrmRoleRecord {
  key: string;
  label: string;
  description: string | null;
  permissions: PermissionMap;
  is_system: boolean;
  updated_by: string | null;
  updated_at: string;
  user_count?: number;
}

export interface CrmStaffRecord {
  id: string;
  email: string;
  name: string | null;
  role: string;
  is_active: boolean;
  last_login: string | null;
  created_at: string;
  isSuperAdmin?: boolean;
}
