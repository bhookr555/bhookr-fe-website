import { requireCrmModule } from "@/lib/crm/access-server";
import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/server";
import type { LeadRow } from "@/lib/crm/leads";
import type { SubscriptionRow } from "@/lib/crm/subscriptions";
import type { OrderRow } from "@/lib/crm/orders";
import type { MetaLeadRow } from "@/lib/crm/meta-leads";

export const dynamic = "force-dynamic";

function mapSupabaseLead(row: Record<string, any>, source: "website" | "client_form"): LeadRow {
  return {
    id: row.id,
    leadCode: row.lead_code || undefined,
    sessionId: row.session_id,
    timestamp: row.created_at,
    name: row.name || "Lead",
    email: row.email || "",
    phoneNumber: row.phone_number || "",
    age: row.age ?? "",
    gender: row.gender || "",
    height: row.height ?? "",
    weight: row.weight ?? "",
    goal: row.goal || "",
    diet: row.diet || "",
    foodPreference: row.food_preference || "",
    physicalState: row.physical_state || "",
    subscriptionType: row.subscription_type || "",
    plan: row.plan || "",
    subscriptionStartDate: row.subscription_start_date || "",
    status: row.status || "lead",
    lastStepCompleted: row.last_step_completed ?? 0,
    totalSteps: row.total_steps ?? 9,
    formStatus: row.form_status || (row.last_step_completed >= 8 || row.checkout_visited ? "completed" : "partial"),
    isRepeat: Boolean(row.is_repeat),
    firstLeadId: row.first_lead_id || null,
    address: row.address || "",
    city: row.city || "",
    state: row.state || "",
    pinCode: row.pin_code || "",
    checkoutVisited: Boolean(row.checkout_visited),
    utmSource: row.utm_source || "",
    utmSubSource: row.utm_sub_source || "",
    foodLove: row.food_love || "",
    manualChannel: row.lead_source === "manual" ? row.manual_channel || "other" : undefined,
    addedBy: row.added_by || undefined,
    leadSource: source,
  };
}

/** A row of meta_leads (Facebook / Instagram instant form) as a pipeline lead. */
function mapMetaLead(row: MetaLeadRow): LeadRow {
  const platform: "facebook" | "instagram" = row.platform === "instagram" ? "instagram" : "facebook";
  return {
    id: row.id,
    leadCode: row.lead_code || undefined,
    timestamp: row.meta_created_at || row.created_at,
    name: row.name || "Meta lead",
    email: row.email || "",
    phoneNumber: row.phone || "",
    age: row.age ?? "",
    gender: row.gender || "",
    height: "",
    weight: "",
    goal: row.goal || "",
    diet: row.diet || "",
    foodPreference: row.food_preference || "",
    physicalState: "",
    subscriptionType: row.subscription_type || "",
    plan: row.plan || "",
    subscriptionStartDate: "",
    // Status set on the Meta Leads page (used when crm_pipeline has no entry yet).
    status: row.crm_status || "new",
    // An instant form is submitted in one go.
    lastStepCompleted: 9,
    totalSteps: 9,
    formStatus: "completed",
    isRepeat: false,
    firstLeadId: null,
    address: row.address || "",
    city: row.city || "",
    state: row.state || "",
    pinCode: row.pin_code || "",
    checkoutVisited: false,
    utmSource: row.utm_source || platform,
    utmSubSource: row.utm_campaign || "",
    foodLove: "",
    leadSource: "meta",
    metaPlatform: platform,
  };
}

function mapSupabaseSubscription(row: Record<string, any>): SubscriptionRow {
  return {
    timestamp: row.created_at,
    name: row.name || "",
    email: row.email || "",
    phoneNumber: row.phone_number || "",
    age: row.age ?? "",
    gender: row.gender || "",
    height: row.height ?? "",
    weight: row.weight ?? "",
    goal: row.goal || "",
    diet: row.diet || "",
    foodPreference: row.food_preference || "",
    physicalState: row.physical_state || "",
    subscriptionType: row.subscription_type || "",
    plan: row.plan || "",
    subscriptionStartDate: row.subscription_start_date || "",
    subscriptionEndDate: row.subscription_end_date || "",
    deliveryFullName: row.delivery_full_name || "",
    deliveryPhone: row.delivery_phone || "",
    deliveryAddress: row.delivery_address || "",
    deliveryCity: row.delivery_city || "",
    deliveryState: row.delivery_state || "",
    deliveryPinCode: row.delivery_pin_code || "",
    paymentStatus: row.payment_status || "success",
    transactionId: row.transaction_id || "",
    orderId: row.order_id || "",
    amountPaid: row.amount_paid ?? 0,
    paymentMethod: row.payment_method || "",
    paymentTimestamp: row.payment_timestamp || row.created_at,
    status: row.status || "active",
  };
}

function mapSupabaseOrder(row: Record<string, any>): OrderRow {
  let itemsStr = "";
  if (typeof row.items === "string") {
    itemsStr = row.items;
  } else if (Array.isArray(row.items)) {
    itemsStr = row.items.map((it: any) => `${it.name || "Item"} x${it.quantity || 1}`).join(", ");
  }

  return {
    timestamp: row.created_at,
    orderId: row.order_id,
    customerName: row.customer_name || "",
    customerEmail: row.customer_email || "",
    customerPhone: row.customer_phone || "",
    deliveryFullName: row.delivery_full_name || "",
    deliveryPhone: row.delivery_phone || "",
    deliveryAddress: row.delivery_address || "",
    deliveryCity: row.delivery_city || "",
    deliveryState: row.delivery_state || "",
    deliveryPinCode: row.delivery_pin_code || "",
    items: itemsStr,
    itemCount: row.item_count ?? 0,
    subtotal: row.subtotal ?? 0,
    itemGST: row.item_gst ?? 0,
    deliveryBase: row.delivery_base ?? 0,
    deliveryGST: row.delivery_gst ?? 0,
    grandTotal: row.grand_total ?? 0,
    paymentStatus: row.payment_status || "success",
    paymentId: row.payment_id || "",
    paymentMethod: row.payment_method || "",
    paymentTimestamp: row.payment_timestamp || row.created_at,
  };
}

const SERVER_PAGE_SIZE = 1000;
const MAX_SERVER_PAGES = 50; // safety cap: 50k rows per table

/**
 * Server-side pagination: reads a table in fixed-size pages using .range()
 * and concatenates them, newest first.
 */
async function fetchAllRows(
  table: "leads" | "subscriptions" | "orders" | "meta_leads"
): Promise<{ data: Record<string, unknown>[]; error: { message: string } | null }> {
  const all: Record<string, unknown>[] = [];
  for (let page = 0; page < MAX_SERVER_PAGES; page++) {
    const from = page * SERVER_PAGE_SIZE;
    const to = from + SERVER_PAGE_SIZE - 1;
    const { data, error } = await supabaseAdmin
      .from(table)
      .select("*")
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(from, to);
    if (error) return { data: all, error };
    const rows = data || [];
    all.push(...rows);
    if (rows.length < SERVER_PAGE_SIZE) break;
  }
  return { data: all, error: null };
}

export async function GET(req: NextRequest) {
  const access = await requireCrmModule(req, "dashboard", "read");
  if (access instanceof NextResponse) return access;
  const authStatus = { authorized: true, role: access.role, email: access.email };

  try {
    // Execute queries in parallel in Supabase PostgreSQL.
    // Each table is read page by page so results are never cut off at the
    // PostgREST max-rows limit (1000 by default).
    const [leadsRes, subsRes, ordersRes, metaRes] = await Promise.all([
      fetchAllRows("leads"),
      fetchAllRows("subscriptions"),
      fetchAllRows("orders"),
      fetchAllRows("meta_leads"),
    ]);

    const allLeads = leadsRes.data || [];
    const websiteRows: LeadRow[] = allLeads
      .filter((r) => r.lead_source !== "client_form")
      .map((r) => mapSupabaseLead(r, "website"));
    const clientRows: LeadRow[] = allLeads
      .filter((r) => r.lead_source === "client_form")
      .map((r) => mapSupabaseLead(r, "client_form"));
    // Only leads whose answers were fetched from Meta (sync_status = processed).
    const metaRows: LeadRow[] = (metaRes.data || [])
      .filter((r) => r.sync_status === "processed")
      .map((r) => mapMetaLead(r as unknown as MetaLeadRow));
    const subRows: SubscriptionRow[] = (subsRes.data || []).map(mapSupabaseSubscription);
    const ordRows: OrderRow[] = (ordersRes.data || []).map(mapSupabaseOrder);

    return NextResponse.json(
      {
        success: true,
        leads: {
          success: !leadsRes.error,
          rows: websiteRows,
          total: websiteRows.length,
        },
        clientForm: {
          success: !leadsRes.error,
          rows: clientRows,
          total: clientRows.length,
        },
        metaAds: {
          success: !metaRes.error,
          rows: metaRows,
          total: metaRows.length,
        },
        subscriptions: {
          success: !subsRes.error,
          rows: subRows,
          total: subRows.length,
        },
        orders: {
          success: !ordersRes.error,
          rows: ordRows,
          total: ordRows.length,
        },
        meta: {
          cachedAt: new Date().toISOString(),
          source: "supabase",
        },
      },
      {
        headers: {
          "X-Database": "Supabase",
          "Cache-Control": "private, max-age=0, must-revalidate",
        },
      }
    );
  } catch (error: any) {
    console.error("[dashboard API] Supabase error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to load dashboard data" },
      { status: 500 }
    );
  }
}
