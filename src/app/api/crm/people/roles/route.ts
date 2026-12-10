import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/server";
import logger from "@/lib/logger";
import { clearRoleCache, requireSuperAdmin } from "@/lib/crm/access-server";
import { FULL_ACCESS_ROLE, ROLE_KEY_RE, SYSTEM_ADMIN_ROLE, normalizePermissions, roleKeyFromLabel } from "@/lib/crm/permissions";

export const dynamic = "force-dynamic";

/**
 * POST /api/crm/people/roles     { label, description?, permissions }  create a role
 * PATCH /api/crm/people/roles    { key, label?, description?, permissions? }
 * DELETE /api/crm/people/roles?key=sales_admin   (only custom roles with nobody on them)
 * Super admin only.
 */
export async function POST(req: NextRequest) {
  const access = await requireSuperAdmin(req);
  if (access instanceof NextResponse) return access;

  const body = await req.json().catch(() => ({}));
  const label = String(body.label || "").trim();
  const key = String(body.key || roleKeyFromLabel(label));
  if (label.length < 2 || label.length > 60) return NextResponse.json({ success: false, error: "Enter a role name" }, { status: 400 });
  if (!ROLE_KEY_RE.test(key)) return NextResponse.json({ success: false, error: "Role name must start with a letter" }, { status: 400 });

  const { error } = await supabaseAdmin.from("crm_roles").insert({
    key,
    label,
    description: String(body.description || "").trim() || null,
    permissions: normalizePermissions(body.permissions),
    is_system: false,
    created_by: access.email,
    updated_by: access.email,
  });
  if (error?.code === "23505") return NextResponse.json({ success: false, error: `A role "${key}" already exists` }, { status: 409 });
  if (error) return NextResponse.json({ success: false, error: error.message }, { status: 500 });

  logger.info(`CRM roles: ${access.email} created role ${key}`);
  return NextResponse.json({ success: true, key });
}

export async function PATCH(req: NextRequest) {
  const access = await requireSuperAdmin(req);
  if (access instanceof NextResponse) return access;

  const body = await req.json().catch(() => ({}));
  const key = String(body.key || "");
  if (!ROLE_KEY_RE.test(key) || key === SYSTEM_ADMIN_ROLE) {
    return NextResponse.json({ success: false, error: "Unknown role" }, { status: 400 });
  }

  const update: Record<string, unknown> = { updated_by: access.email };
  if (body.label !== undefined) {
    const label = String(body.label).trim();
    if (label.length < 2 || label.length > 60) return NextResponse.json({ success: false, error: "Enter a role name" }, { status: 400 });
    update.label = label;
  }
  if (body.description !== undefined) update.description = String(body.description || "").trim() || null;
  if (body.permissions !== undefined) {
    if (key === FULL_ACCESS_ROLE) {
      return NextResponse.json({ success: false, error: "Admin always has full access" }, { status: 400 });
    }
    update.permissions = normalizePermissions(body.permissions);
  }

  const { data, error } = await supabaseAdmin.from("crm_roles").update(update).eq("key", key).select("key").maybeSingle();
  if (error) return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  if (!data) return NextResponse.json({ success: false, error: "Role not found" }, { status: 404 });

  clearRoleCache(key);
  logger.info(`CRM roles: ${access.email} updated role ${key}`);
  return NextResponse.json({ success: true });
}

export async function DELETE(req: NextRequest) {
  const access = await requireSuperAdmin(req);
  if (access instanceof NextResponse) return access;

  const key = req.nextUrl.searchParams.get("key") || "";
  const { data: role } = await supabaseAdmin.from("crm_roles").select("key, is_system").eq("key", key).maybeSingle();
  if (!role) return NextResponse.json({ success: false, error: "Role not found" }, { status: 404 });
  if (role.is_system) return NextResponse.json({ success: false, error: "Built-in roles can't be deleted" }, { status: 400 });

  const { count } = await supabaseAdmin.from("crm_users").select("id", { count: "exact", head: true }).eq("role", key);
  if (count) {
    return NextResponse.json(
      { success: false, error: `${count} ${count === 1 ? "person has" : "people have"} this role. Move them to another role first.` },
      { status: 400 }
    );
  }

  const { error } = await supabaseAdmin.from("crm_roles").delete().eq("key", key);
  if (error) return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  clearRoleCache(key);
  logger.info(`CRM roles: ${access.email} deleted role ${key}`);
  return NextResponse.json({ success: true });
}
