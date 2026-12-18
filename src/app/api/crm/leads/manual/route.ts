import { NextRequest, NextResponse } from "next/server";
import { requireCrmModule } from "@/lib/crm/access-server";
import { supabaseAdmin } from "@/lib/supabase/server";
import { recordLeadAudit } from "@/lib/crm/lead-audit";
import {
  cleanIndianPhone,
  validateManualLead,
  type ManualLeadDuplicate,
  type ManualLeadInput,
} from "@/lib/crm/manual-lead";

export const dynamic = "force-dynamic";

function text(v: unknown, max = 300): string | null {
  const s = String(v ?? "").trim();
  return s ? s.slice(0, max) : null;
}

/**
 * POST /api/crm/leads/manual — add a lead by hand from the CRM.
 *
 * 400 with field errors when the input is invalid.
 * 409 with `duplicates` when a lead with the same phone or email already exists,
 *     unless `force: true` is sent (the person confirmed it is a new enquiry).
 * 200 with the new lead's id and lead code.
 */
export async function POST(req: NextRequest) {
  const access = await requireCrmModule(req, "dashboard", "write");
  if (access instanceof NextResponse) return access;

  const body = (await req.json().catch(() => null)) as Partial<ManualLeadInput> | null;
  if (!body) return NextResponse.json({ success: false, error: "Invalid request" }, { status: 400 });

  const errors = validateManualLead(body);
  if (Object.keys(errors).length > 0) {
    return NextResponse.json({ success: false, error: "Please fix the highlighted fields", errors }, { status: 400 });
  }

  const phone = cleanIndianPhone(body.phone);
  const email = text(body.email, 200)?.toLowerCase() ?? null;

  if (!body.force) {
    const duplicates: ManualLeadDuplicate[] = [];
    const [byPhone, metaByPhone] = await Promise.all([
      supabaseAdmin
        .from("leads")
        .select("lead_code, name, phone_number, email, created_at")
        .ilike("phone_number", `%${phone}`)
        .order("created_at", { ascending: false })
        .limit(5),
      supabaseAdmin
        .from("meta_leads")
        .select("lead_code, name, phone, email, created_at")
        .ilike("phone", `%${phone}`)
        .order("created_at", { ascending: false })
        .limit(5),
    ]);
    for (const r of byPhone.data ?? []) {
      duplicates.push({ leadCode: r.lead_code, name: r.name, phone: r.phone_number, email: r.email, createdAt: r.created_at });
    }
    for (const r of metaByPhone.data ?? []) {
      duplicates.push({ leadCode: r.lead_code, name: r.name, phone: r.phone, email: r.email, createdAt: r.created_at });
    }
    if (email && duplicates.length === 0) {
      const [byEmail, metaByEmail] = await Promise.all([
        supabaseAdmin.from("leads").select("lead_code, name, phone_number, email, created_at").ilike("email", email).limit(5),
        supabaseAdmin.from("meta_leads").select("lead_code, name, phone, email, created_at").ilike("email", email).limit(5),
      ]);
      for (const r of byEmail.data ?? []) {
        duplicates.push({ leadCode: r.lead_code, name: r.name, phone: r.phone_number, email: r.email, createdAt: r.created_at });
      }
      for (const r of metaByEmail.data ?? []) {
        duplicates.push({ leadCode: r.lead_code, name: r.name, phone: r.phone, email: r.email, createdAt: r.created_at });
      }
    }
    if (duplicates.length > 0) {
      return NextResponse.json(
        { success: false, error: "A lead with this phone or email already exists", duplicates },
        { status: 409 }
      );
    }
  }

  const meals = Array.isArray(body.meals) ? body.meals.map((m) => String(m).trim()).filter(Boolean) : [];
  const now = new Date().toISOString();

  const { data, error } = await supabaseAdmin
    .from("leads")
    .insert({
      name: text(body.name, 100),
      phone_number: phone,
      email,
      city: text(body.city, 100),
      address: text(body.address, 500),
      pin_code: text(body.pinCode, 6),
      goal: text(body.goal, 50),
      diet: text(body.diet, 50),
      food_preference: text(body.foodPreference, 50),
      plan: meals.length ? meals.join(", ") : null,
      subscription_type: text(body.subscriptionType, 50),
      status: "lead",
      // A hand-added lead is a complete enquiry, not a half-filled form.
      form_status: "completed",
      last_step_completed: 9,
      total_steps: 9,
      lead_source: "manual",
      manual_channel: body.channel,
      added_by: access.email,
      created_at: now,
      updated_at: now,
    })
    .select("id, lead_code")
    .single();

  if (error || !data) {
    console.error("[manual lead] insert failed:", error?.message);
    return NextResponse.json({ success: false, error: "Could not save the lead. Please try again." }, { status: 500 });
  }

  await recordLeadAudit(
    req,
    { email: access.email, role: access.role },
    { key: data.id, leadId: data.id, source: "website", name: text(body.name, 100), email, phone },
    [{ field: "lead_created", action: "created", newValue: `${data.lead_code} · ${body.channel}` }]
  );

  return NextResponse.json({ success: true, id: data.id, leadCode: data.lead_code });
}
